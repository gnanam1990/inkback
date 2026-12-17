import { describe, expect, it } from "vitest";
import { Bitmap } from "../src/bitmap";
import { emulate } from "../src/emulator";
import { encodeOps } from "../src/escpos";
import { LINE_PITCH, measureOps, type Op } from "../src/ops";
import { PAPER_58, PAPER_80 } from "../src/paper";

const W = PAPER_80.widthDots;

function sample(): Op[] {
  const img = new Bitmap(W, 40);
  img.fillRect(100, 10, 20, 20);
  return [
    { kind: "text", text: "HELLO", style: { align: "center", bold: true, size: 2 } },
    { kind: "text", text: "abc" },
    { kind: "image", bitmap: img },
    { kind: "rule" },
  ];
}

describe("encodeOps + emulate", () => {
  it("emits ESC/POS the emulator fully understands", () => {
    const bytes = encodeOps(sample(), { paper: PAPER_80, init: true, cut: true });
    expect(bytes[0]).toBe(0x1b); // ESC @ first
    expect(bytes[1]).toBe(0x40);
    const out = emulate(bytes, { paper: PAPER_80 });
    expect(out.unknown).toEqual([]);
    expect(out.cuts).toBe(1);
  });

  it("places every op where measureOps says it is", () => {
    const ops = sample();
    const tops = measureOps(ops, 0).map((m) => m.y);
    expect(tops).toEqual([0, 48, 48 + LINE_PITCH, 48 + LINE_PITCH + 40 + LINE_PITCH]);

    const { bitmap } = emulate(encodeOps(ops, { paper: PAPER_80, init: true }), {
      paper: PAPER_80,
    });
    // Centered double-size HELLO: 5 chars x 24 dots, starting at (576 - 120) / 2.
    expect(bitmap.inkRatio({ x: 228, y: 0, w: 120, h: 48 })).toBeGreaterThan(0.1);
    expect(bitmap.inkRatio({ x: 0, y: 0, w: 220, h: 48 })).toBe(0);
    // "abc" on the next line, at the left.
    expect(bitmap.inkRatio({ x: 0, y: 48, w: 36, h: 24 })).toBeGreaterThan(0.05);
    // The image's square lands at its measured top.
    const imgTop = tops[2];
    expect(bitmap.inkRatio({ x: 100, y: imgTop + 10, w: 20, h: 20 })).toBe(1);
    expect(bitmap.inkRatio({ x: 130, y: imgTop + 10, w: 20, h: 20 })).toBe(0);
  });

  it("encodes chunks that concatenate into one valid stream", () => {
    const ops = sample();
    const a = encodeOps(ops.slice(0, 2), { paper: PAPER_80, init: true });
    const b = encodeOps(ops.slice(2), { paper: PAPER_80, cut: true });
    const out = emulate(new Uint8Array([...a, ...b]), { paper: PAPER_80 });
    expect(out.unknown).toEqual([]);
    const tops = measureOps(ops, 0).map((m) => m.y);
    expect(out.bitmap.inkRatio({ x: 100, y: tops[2] + 10, w: 20, h: 20 })).toBe(1);
  });

  it("reports commands it does not model instead of hiding them", () => {
    const out = emulate(new Uint8Array([0x1b, 0x40, 0x1b, 0x70, 0, 25, 250]), { paper: PAPER_80 });
    expect(out.unknown.length).toBeGreaterThan(0);
  });

  it("supports 58 mm paper with 32 columns", () => {
    expect(PAPER_58.columns).toBe(32);
    expect(PAPER_58.widthDots).toBe(384);
    const bytes = encodeOps([{ kind: "text", text: "x".repeat(32) }], { paper: PAPER_58, init: true });
    const out = emulate(bytes, { paper: PAPER_58 });
    expect(out.bitmap.width).toBe(384);
    expect(out.bitmap.inkRatio({ x: 372, y: 0, w: 12, h: 24 })).toBeGreaterThan(0);
  });
});
