import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STREAM_CHUNK } from "../src/commands";
import { STANDUP_PROGRAM } from "../src/demo";
import { emulate } from "../src/emulator";
import { COMPONENTS } from "../src/library";
import { PAPER_80 } from "../src/paper";
import { printProgram } from "../src/printer";
import { captureStream, printLogLines, stackSlices } from "../src/view/capture";
import { coverageRows, readConformance } from "../src/view/coverage";
import { renderPage, type PageModel } from "../src/view/page";

const standup = captureStream(STANDUP_PROGRAM, { chunkSize: STREAM_CHUNK, paper: PAPER_80 });

describe("captureStream: the receipt, step by step", () => {
  it("has a step before the stream, one per chunk, and one for the stream closing", () => {
    expect(standup.chunks).toBe(Math.ceil(STANDUP_PROGRAM.length / STREAM_CHUNK));
    expect(standup.steps).toHaveLength(standup.chunks + 2);
    expect(standup.steps[0]).toMatchObject({ end: 0, printed: [], slice: null });
    expect(standup.steps.at(-1)?.closed).toBe(true);
    expect(standup.steps.at(-2)?.end).toBe(STANDUP_PROGRAM.length);
  });

  it("prints exactly the bytes a one-shot print gives (printing semantics unchanged)", () => {
    const oneShot = printProgram(STANDUP_PROGRAM, {}).bytes;
    expect(Buffer.compare(Buffer.from(standup.receipt.bytes), Buffer.from(oneShot))).toBe(0);
  });

  it("reports every printed block once, in receipt order", () => {
    const ids = standup.steps.flatMap((s) => s.printed.map((b) => b.id));
    expect(ids).toEqual(standup.receipt.blocks.map((b) => b.id));
    expect(ids).toEqual(["title", "team", "yesterday", "today", "checkin"]);
  });

  it("gives every step that printed a block its own slice of paper, holding those blocks", () => {
    for (const step of standup.steps.filter((s) => s.printed.length)) {
      expect(step.slice).not.toBeNull();
      const slice = standup.slices[step.slice as number];
      expect(slice.blocks).toEqual(step.printed.map((b) => b.id));
      expect(slice.bitmap.height).toBeGreaterThan(0);
    }
    const printedFrames = standup.slices.filter((s) => s.blocks.length).length;
    expect(printedFrames).toBe(new Set(standup.steps.filter((s) => s.printed.length).map((s) => s.index)).size);
  });

  it("stacks its slices into exactly the emulator's full receipt (final frame = full receipt)", () => {
    const full = emulate(standup.receipt.bytes, { paper: PAPER_80 }).bitmap;
    const stacked = stackSlices(standup.slices, PAPER_80.widthDots);
    expect(stacked.height).toBe(full.height);
    expect(Buffer.compare(Buffer.from(stacked.bits), Buffer.from(full.bits))).toBe(0);
  });

  it("writes the same print log as pnpm demo", () => {
    expect(printLogLines(standup)).toEqual([
      "printed title at 144/903 chars",
      "printed team at 192/903 chars",
      "printed yesterday at 456/903 chars",
      "printed today at 528/903 chars",
      "printed checkin (end)",
    ]);
  });

  it("records an AMENDED block when a printed statement is redefined later in the stream", () => {
    const program = 'root = Stack([a, b])\na = Text("first")\nb = Text("b")\na = Text("second")\nz = Text("z")';
    const cap = captureStream(program, { chunkSize: 8, paper: PAPER_80 });
    expect(cap.receipt.amended).toEqual(["a"]);
    const amend = cap.steps.flatMap((s) => s.printed).filter((b) => b.when === "amend");
    expect(amend.map((b) => b.id)).toEqual(["a"]);
    expect(printLogLines(cap)).toContain("amended a: its statement changed after it was printed");
  });
});

describe("coverage table", () => {
  it("has one row per component of the Inkback library, in library order", () => {
    expect(coverageRows().map((r) => r.component)).toEqual(COMPONENTS.map((c) => c.name));
  });

  it("says how every component prints and what read-back gets from it", () => {
    for (const row of coverageRows()) {
      expect(row.paper.length, row.component).toBeGreaterThan(3);
      expect(row.readback.length, row.component).toBeGreaterThan(3);
      expect(["Printed", "Printed and read back"]).toContain(row.status);
    }
    const readable = coverageRows().filter((r) => r.status === "Printed and read back").map((r) => r.component);
    expect(readable.sort()).toEqual(["Button", "Digits", "Input", "Select"]);
  });

  it("takes conformance scores from the report file, not from typed numbers", () => {
    const raw = JSON.parse(readFileSync("docs/conformance-report.json", "utf8"));
    const scores = readConformance("docs/conformance-report.json");
    expect(scores.map((s) => [s.passed, s.total])).toEqual([
      [raw.level1.passed, raw.level1.total],
      [raw.level2.passed, raw.level2.total],
      [raw.printed.passed, raw.printed.total],
    ]);
  });

  it("refuses a report that does not hold the three suites", () => {
    expect(() => readConformance("package.json")).toThrow(/conformance report/i);
  });
});

function tinyModel(source: string): PageModel {
  const capture = captureStream(source, { chunkSize: 16, paper: PAPER_80 });
  return {
    sourceName: "test.oui",
    capture,
    readback: {
      photo: { mime: "image/png", bytes: Buffer.from([1, 2, 3]), width: 10, height: 20 },
      readings: [{ id: "approve", kind: "button", status: "read" }],
      events: [],
      standIn: {},
    },
    coverage: coverageRows(),
    conformance: [{ key: "level1", label: "Level 1", detail: "program cases", passed: 1, total: 1 }],
  };
}

describe("renderPage", () => {
  const hostile = 'root = Stack([t])\nt = Text("</script><script>alert(1)</script><b>x</b>")\n';
  const html = renderPage(tinyModel(hostile));

  it("escapes the OpenUI source in the page and in its embedded data", () => {
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;/script&gt;&lt;script&gt;alert(1)");
    const data = html.match(/<script type="application\/json" id="view-data">([\s\S]*?)<\/script>/)?.[1] ?? "";
    expect(data).not.toMatch(/</);
    expect(JSON.parse(data).source).toBe(hostile);
  });

  it("allows only its own inline script and style, by hash", () => {
    const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
    expect(csp).toContain("default-src 'none'");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
    const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
    const hash = (s: string) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
    expect(csp).toContain(`script-src ${hash(script)}`);
    expect(csp).toContain(`style-src ${hash(style)}`);
  });

  it("puts one receipt slice image on the page per slice, and a captioned coverage table", () => {
    const slices = html.match(/<img class="slice"/g) ?? [];
    expect(slices.length).toBe(tinyModel(hostile).capture.slices.length);
    expect(html).toMatch(/<caption[^>]*>[^<]*OpenUI component/);
    for (const c of COMPONENTS) expect(html).toContain(`<th scope="row"><code>${c.name}</code></th>`);
  });
});
