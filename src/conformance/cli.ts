/**
 * pnpm conformance [--verbose] [--report <file>]
 * Runs the OpenUI 1.0 fixtures and prints the Level 1 and Level 2 results. Exits 1 on any failure.
 */
import fs from "node:fs";
import path from "node:path";
import { runConformance, type LevelResult } from "./run";

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const reportAt = args.indexOf("--report");

const line = (name: string, r: LevelResult) =>
  `${name.padEnd(38)} ${String(r.passed).padStart(2)}/${r.total}${r.passed === r.total ? "  pass" : "  FAIL"}`;

// The error cases make lang-core log warnings on purpose. Hold them back unless --verbose.
const held: unknown[][] = [];
const original = { log: console.log, warn: console.warn, error: console.error };
if (!verbose) console.log = console.warn = console.error = (...a: unknown[]) => void held.push(a);
let report: Awaited<ReturnType<typeof runConformance>>;
try {
  report = await runConformance();
} finally {
  Object.assign(console, original);
}
console.log(`Inkback conformance: OpenUI 1.0 fixtures`);
console.log(`fixtures: ${path.relative(process.cwd(), report.fixtures) || report.fixtures}`);
console.log("");
console.log(line("Level 1 (program cases)", report.level1));
console.log(line("Level 2 (interaction cases)", report.level2));
console.log(line("Printed (stream = batch, clean bytes)", report.printed));
if (held.length) console.log(`\n(${held.length} runtime messages from the error cases held back; --verbose shows them)`);

const notes = Object.entries(report.cases).filter(([, c]) => c.notes?.length);
if (notes.length) {
  console.log("\nNotes:");
  for (const [id, c] of notes) console.log(`  ${id}: ${c.notes!.join("; ")}`);
}
if (verbose) {
  console.log("\nCases:");
  for (const [id, c] of Object.entries(report.cases))
    console.log(`  ${id.padEnd(48)} L1 ${c.level1}${c.level2 ? `  L2 ${c.level2}` : ""}${c.printed ? `  print ${c.printed}` : ""}`);
}
const failures = [...report.level1.failures, ...report.level2.failures, ...report.printed.failures];
for (const f of failures) console.log(`\nFAIL ${f.id}\n  ${f.diffs.join("\n  ")}`);

if (reportAt >= 0 && args[reportAt + 1]) {
  const file = args[reportAt + 1];
  const { fixtures: _absolute, ...rest } = report;
  fs.writeFileSync(file, JSON.stringify({ fixtures: "vendor/openui-spec/fixtures/1.0", ...rest }, null, 2) + "\n");
  console.log(`\nreport: ${file}`);
}
process.exitCode = failures.length ? 1 : 0;
