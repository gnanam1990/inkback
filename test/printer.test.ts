import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import type { Bitmap } from "../src/bitmap";
import { STANDUP_PROGRAM } from "../src/demo";
import { emulate } from "../src/emulator";
import { PAPER_58, PAPER_80 } from "../src/paper";
import { createReceiptPrinter, printProgram, type Receipt } from "../src/printer";

const PROGRAM = [
  `root = Stack([title, a, b])`,
  `title = Text("Standup", "heading")`,
  `a = Card("Yesterday", [t1, t2])`,
  `t1 = Text("Shipped the parser")`,
  `t2 = Text("Fixed the build")`,
  `b = Card("Today", [ok])`,
  `ok = Button("Approve", Action([@ToAssistant("approve")]))`,
].join("\n");

/** Split text into chunks of pseudo-random sizes (seeded, so failures reproduce). */
function chunks(text: string, seed: number): string[] {
  let s = seed;
  const out: string[] = [];
  for (let i = 0; i < text.length; ) {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    const n = 1 + (s % 17);
    out.push(text.slice(i, i + n));
    i += n;
  }
  return out;
}

function stream(text: string, parts: string[]): { receipt: Receipt; printedAfter: string[][] } {
  const printer = createReceiptPrinter({});
  const printedAfter = parts.map((p) => printer.push(p).map((b) => b.id));
  return { receipt: printer.end(), printedAfter };
}

function decodeQr(bitmap: Bitmap): string | null {
  const rgba = new Uint8ClampedArray(bitmap.width * bitmap.height * 4);
  bitmap.bits.forEach((b, i) => {
    const v = b ? 0 : 255;
    rgba.set([v, v, v, 255], i * 4);
  });
  return jsQR(rgba, bitmap.width, bitmap.height)?.data ?? null;
}

describe("streaming printer", () => {
  it("prints a Card only once its whole subtree has arrived", () => {
    const lines = PROGRAM.split("\n").map((l) => l + "\n");
    const printer = createReceiptPrinter({});
    const seen = lines.map((line) => printer.push(line).map((b) => b.id));
    // title prints once the next statement starts; a waits for t1 and t2.
    const at = (id: string) => seen.findIndex((ids) => ids.includes(id));
    expect(at("title")).toBe(2); // pushed with line 3, when "a = ..." begins
    expect(at("a")).toBe(5); // after t2 is complete, i.e. when "b = ..." begins
    expect(at("b")).toBe(-1); // b depends on ok, the last statement: printed only at the end
    const receipt = printer.end();
    expect(receipt.blocks.map((b) => b.id)).toEqual(["title", "a", "b"]);
    expect(receipt.blocks.map((b) => b.when)).toEqual(["stream", "stream", "end"]);
  });

  it("never prints a later block before an earlier one", () => {
    const program = `root = Stack([a, b])\nb = Text("b ready")\nx = Text("x")\na = Text("a last")\nz = Text("z")`;
    const printer = createReceiptPrinter({});
    const first = printer.push(program.slice(0, program.indexOf("a = ")));
    expect(first.map((b) => b.id)).toEqual([]); // b is ready, but a has not printed yet
    printer.push(program.slice(program.indexOf("a = ")));
    expect(printer.end().blocks.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("prints the same bytes streamed in any chunking as in one batch", () => {
    for (const program of [PROGRAM, STANDUP_PROGRAM]) {
      const batch = printProgram(program, {});
      for (const seed of [1, 7, 42, 99, 2026]) {
        const { receipt } = stream(program, chunks(program, seed));
        expect(Buffer.from(receipt.bytes).equals(Buffer.from(batch.bytes))).toBe(true);
        expect(receipt.amended).toEqual([]);
      }
    }
  });

  it("hands each chunk to the sink as it prints, and the chunks make the receipt", () => {
    const parts: Uint8Array[] = [];
    const printer = createReceiptPrinter({ onBytes: (b) => parts.push(b) });
    for (const c of chunks(PROGRAM, 3)) printer.push(c);
    const receipt = printer.end();
    expect(parts.length).toBeGreaterThan(3);
    expect(Buffer.concat(parts).equals(Buffer.from(receipt.bytes))).toBe(true);
  });

  it("prints an amendment when a printed statement is redefined later", () => {
    const program = `root = Stack([a, b])\na = Text("first")\nb = Text("b")\na = Text("second")\nz = Text("z")`;
    const { receipt } = stream(program, program.split("\n").map((l) => l + "\n"));
    expect(receipt.amended).toEqual(["a"]);
    const text = Buffer.from(receipt.bytes).toString("latin1");
    expect(text).toContain("first");
    expect(text).toContain("AMENDED a");
    expect(text.indexOf("second")).toBeGreaterThan(text.indexOf("AMENDED a"));
  });

  it("drops references that never arrive once the stream ends", () => {
    const receipt = printProgram(`root = Stack([a, ghost])\na = Text("hello")`, {});
    expect(receipt.blocks.map((b) => b.id)).toEqual(["a"]);
  });
});

describe("receipt output", () => {
  it("emulates cleanly, with corner marks and fields where the manifest says", () => {
    const receipt = printProgram(PROGRAM, {});
    const { bitmap, unknown, cuts } = emulate(receipt.bytes, { paper: PAPER_80 });
    expect(unknown).toEqual([]);
    expect(cuts).toBe(1);
    const m = receipt.manifest;
    expect(m.format).toBe("inkback/1");
    expect(m.widthDots).toBe(576);
    expect(m.heightDots).toBe(bitmap.height);
    for (const mark of [m.marks.tl, m.marks.tr, m.marks.bl, m.marks.br])
      expect(bitmap.inkRatio({ x: mark.x - 8, y: mark.y - 8, w: 16, h: 16 })).toBe(1);
    const [ok] = m.fields;
    expect(ok).toMatchObject({ id: "ok", kind: "button" });
    expect(bitmap.inkRatio(ok.box)).toBeCloseTo(ok.box.ink, 5);
    expect(ok.box.ink).toBeGreaterThan(0.2); // the printed square outline
  });

  it("ends with a QR code that names the program digest", () => {
    const receipt = printProgram(PROGRAM, {});
    const { bitmap } = emulate(receipt.bytes, { paper: PAPER_80 });
    expect(receipt.manifest.digest).toMatch(/^[0-9a-f]{12}$/);
    expect(decodeQr(bitmap)).toBe(`inkback:1:${receipt.manifest.digest}`);
    expect(receipt.manifest.program).toBe(PROGRAM);
  });

  it("prints the demo on 58 mm paper too", () => {
    const receipt = printProgram(STANDUP_PROGRAM, { paper: PAPER_58 });
    const { bitmap, unknown } = emulate(receipt.bytes, { paper: PAPER_58 });
    expect(unknown).toEqual([]);
    expect(bitmap.width).toBe(384);
    expect(decodeQr(bitmap)).toBe(`inkback:1:${receipt.manifest.digest}`);
  });
});
