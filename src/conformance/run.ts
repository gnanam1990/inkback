import { emulate } from "../emulator";
import { PAPER_80 } from "../paper";
import { createReceiptPrinter, printProgram } from "../printer";
import { FIXTURES_DIR, fixtureLibrary, loadCases, type FixtureCase } from "./fixtures";
import { runInteractionCase } from "./interactions";
import { programText, runProgramCase, runValidationCase } from "./programs";

export interface LevelResult {
  total: number;
  passed: number;
  failures: { id: string; diffs: string[] }[];
}

export interface ConformanceReport {
  fixtures: string;
  /** Level 1: program cases (parse + evaluate), including the validation case. */
  level1: LevelResult;
  /** Level 2: interaction cases, replayed through Inkback's paper handlers. */
  level2: LevelResult;
  /** Inkback's own check: each program case prints, streamed bytes equal batch bytes. */
  printed: LevelResult;
  cases: Record<string, { level1: "pass" | "fail"; level2?: "pass" | "fail"; printed?: "pass" | "fail"; notes?: string[] }>;
}

const library = fixtureLibrary();

/**
 * Print a program case in chunks (chunks.json, else one line at a time) and in one batch.
 * The bytes must match unless a printed statement was redefined later in the stream, in which
 * case the stream carries an amendment and the batch must not.
 */
function runPrintCase(c: FixtureCase): { diffs: string[]; notes: string[] } {
  const text = programText(c);
  const chunks: string[] = c.files["chunks.json"]
    ? JSON.parse(c.files["chunks.json"])
    : text.split(/(?<=\n)/);
  const batch = printProgram(text, { library });
  const printer = createReceiptPrinter({ library });
  for (const chunk of chunks) printer.push(chunk);
  const streamed = printer.end();
  const diffs: string[] = [];
  const notes: string[] = [];
  if (batch.amended.length) diffs.push(`batch print amended ${batch.amended.join(", ")}`);
  if (streamed.amended.length) notes.push(`stream amended ${streamed.amended.join(", ")} (statement redefined after printing)`);
  else if (!Buffer.from(streamed.bytes).equals(Buffer.from(batch.bytes))) diffs.push("streamed bytes differ from batch bytes");
  const out = emulate(batch.bytes, { paper: PAPER_80 });
  if (out.unknown.length) diffs.push(`emulator: unknown commands ${out.unknown.join("; ")}`);
  if (out.cuts !== 1) diffs.push(`expected one cut, got ${out.cuts}`);
  return { diffs, notes };
}

const level = (): LevelResult => ({ total: 0, passed: 0, failures: [] });
function record(result: LevelResult, id: string, diffs: string[]): "pass" | "fail" {
  result.total += 1;
  if (diffs.length) {
    result.failures.push({ id, diffs });
    return "fail";
  }
  result.passed += 1;
  return "pass";
}

export async function runConformance(_options: Record<string, never> = {}): Promise<ConformanceReport> {
  const report: ConformanceReport = {
    fixtures: FIXTURES_DIR,
    level1: level(),
    level2: level(),
    printed: level(),
    cases: {},
  };
  for (const c of loadCases()) {
    const guard = (fn: () => string[]) => {
      try {
        return fn();
      } catch (e) {
        return [`threw: ${(e as Error).message}`];
      }
    };
    if (c.files["validation.json"]) {
      report.cases[c.id] = { level1: record(report.level1, c.id, guard(() => runValidationCase(c))) };
      continue;
    }
    const entry: ConformanceReport["cases"][string] = {
      level1: record(report.level1, c.id, guard(() => runProgramCase(c))),
    };
    let notes: string[] = [];
    entry.printed = record(report.printed, c.id, guard(() => {
      const r = runPrintCase(c);
      notes = r.notes;
      return r.diffs;
    }));
    if (notes.length) entry.notes = notes;
    if (c.files["interactions.json"]) {
      let diffs: string[];
      try {
        diffs = await runInteractionCase(c);
      } catch (e) {
        diffs = [`threw: ${(e as Error).message}`];
      }
      entry.level2 = record(report.level2, `${c.id}#interactions`, diffs);
    }
    report.cases[c.id] = entry;
  }
  return report;
}
