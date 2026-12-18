import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { STREAM_CHUNK } from "../src/commands";
import { STANDUP_PROGRAM } from "../src/demo";
import { emulate } from "../src/emulator";
import { COMPONENTS } from "../src/library";
import { PAPER_80 } from "../src/paper";
import { printProgram } from "../src/printer";
import { captureStream, printLogLines, stackSlices } from "../src/view/capture";
import { coverageRows, readConformance } from "../src/view/coverage";
import { serveView } from "../src/view/generate";
import { renderPage, type PageModel } from "../src/view/page";

const dir = mkdtempSync(join(tmpdir(), "inkback-view-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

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

  it("refuses a report that does not hold the three suites, or holds impossible scores", () => {
    expect(() => readConformance("package.json")).toThrow(/conformance report/i);
    const bad = join(dir, "bad-report.json");
    const suite = { passed: 1, total: 1 };
    for (const level1 of [{ passed: 3, total: 2 }, { passed: -1, total: 2 }, { passed: 1.5, total: 2 }]) {
      writeFileSync(bad, JSON.stringify({ level1, level2: suite, printed: suite }));
      expect(() => readConformance(bad)).toThrow(/conformance report/i);
    }
  });
});

function tinyModel(source: string, hostileId = "approve"): PageModel {
  const capture = captureStream(source, { chunkSize: 16, paper: PAPER_80 });
  return {
    sourceName: `test.oui${hostileId === "approve" ? "" : hostileId}`,
    capture,
    readback: {
      photo: { mime: "image/png", bytes: Buffer.from([1, 2, 3]), width: 10, height: 20, tiltDegrees: 4 },
      readings: [
        { id: hostileId, kind: "button", status: "read" },
        { id: "note", kind: "input", status: "read", value: hostileId },
      ],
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

  it("escapes reading ids, values and the source name too", () => {
    const page = renderPage(tinyModel(hostile, '"><img src=x onerror=alert(2)>'));
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&quot;&gt;&lt;img src=x onerror=alert(2)&gt;");
  });

  it("names Select options by their printed labels and reads out chart data", () => {
    const page = renderPage(tinyModel(STANDUP_PROGRAM));
    expect(page).toContain("fill one bubble for mood: On track, Slow, Blocked");
    expect(page).toContain("bar chart: Asha 4, Ravi 2, Mei 5");
  });

  it("describes each receipt slice by what it prints, not only by block id", () => {
    const page = renderPage(tinyModel('root = Stack([t, b])\nt = Text("Hello paper")\nb = Button("Approve it")\n'));
    expect(page).toContain('alt="Block t: Hello paper.');
    expect(page).toContain("tick box &quot;Approve it&quot;");
    expect(page).toContain("The top corner marks");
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

  it("holds no carriage returns, so the CSP hashes match what the browser hashes", () => {
    expect(html).not.toContain("\r");
  });

  it("puts one receipt slice image on the page per slice, and a captioned coverage table", () => {
    const slices = html.match(/<img class="slice"/g) ?? [];
    expect(slices.length).toBe(tinyModel(hostile).capture.slices.length);
    expect(html).toMatch(/<caption[^>]*>[^<]*OpenUI component/);
    for (const c of COMPONENTS) expect(html).toContain(`<th scope="row"><code>${c.name}</code></th>`);
  });
});

describe("serveView", () => {
  it("serves only the page, on 127.0.0.1", async () => {
    const file = join(dir, "index.html");
    writeFileSync(file, "<!doctype html><title>t</title>");
    writeFileSync(join(dir, "secret.txt"), "no");
    const server = await serveView(file, 0);
    try {
      const { address, port } = server.address() as AddressInfo;
      expect(address).toBe("127.0.0.1");
      const at = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${port}${path}`, init);
      for (const path of ["/", "/index.html", "/index.html?x=1"]) expect((await at(path)).status).toBe(200);
      for (const path of ["/secret.txt", "/..%2fpackage.json", "/../package.json"]) expect((await at(path)).status).toBe(404);
      expect((await at("/", { method: "POST" })).status).toBe(405);
      const head = await at("/", { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe("");
      expect((await at("/")).headers.get("x-content-type-options")).toBe("nosniff");
    } finally {
      await new Promise((done) => server.close(done));
    }
  });
});
