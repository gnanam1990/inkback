import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runConformance, type ConformanceReport } from "../src/conformance/run";

let report: ConformanceReport;

describe("OpenUI 1.0 conformance fixtures", () => {
  it("runs every case", async () => {
    report = await runConformance({});
    expect(report.level1.total).toBe(59);
    expect(report.level2.total).toBe(12);
  });

  it("passes every Level 1 (program) case", () => {
    expect(report.level1.failures).toEqual([]);
    expect(report.level1.passed).toBe(59);
  });

  it("passes every Level 2 (interaction) case through Inkback's paper handlers", () => {
    expect(report.level2.failures).toEqual([]);
    expect(report.level2.passed).toBe(12);
  });

  it("matches the committed docs/conformance-report.json that the viewer page shows", () => {
    const committed = JSON.parse(readFileSync("docs/conformance-report.json", "utf8"));
    for (const suite of ["level1", "level2", "printed"] as const)
      expect([committed[suite].passed, committed[suite].total], suite).toEqual([report[suite].passed, report[suite].total]);
  });

  it("prints every program case: streamed equals batch, and the emulator reads every byte", () => {
    expect(report.printed.failures).toEqual([]);
    expect(report.printed.passed).toBe(58);
  });
});
