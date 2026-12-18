import { readFileSync } from "node:fs";
import { COMPONENTS } from "../library";

/**
 * The viewer's coverage table: each component of the Inkback library, what it becomes on paper
 * (see layout.ts) and what the photo read-back recovers from it (see readback.ts).
 */
export interface CoverageRow {
  component: string;
  paper: string;
  readback: string;
  status: "Printed" | "Printed and read back";
}

const NOT_READ = "Not read: print only";

/** Keyed by component name; a test checks it covers the library exactly. */
const PRINT_FORMS: Record<string, Omit<CoverageRow, "component" | "status">> = {
  Stack: { paper: "Children one after another; a row of short text prints side by side", readback: NOT_READ },
  Card: { paper: "A rule, a bold title, then the children", readback: NOT_READ },
  Text: { paper: "Word-wrapped text; a heading prints double size", readback: NOT_READ },
  Tag: { paper: "[text]; red prints white on black, green prints bold", readback: NOT_READ },
  Metric: { paper: "label ........ value across the full width", readback: NOT_READ },
  Button: { paper: "A tick box beside the label", readback: "A tick becomes a click; the action runs" },
  Form: { paper: "Groups its fields; the form name keys formState", readback: "Collects its fields into formState" },
  Input: { paper: "A write-in box", readback: "Writing is found and cropped; text needs a reader you supply" },
  Select: { paper: "One bubble per option", readback: "The filled bubble becomes the value; two filled is ambiguous" },
  SelectItem: { paper: "One labelled bubble inside its Select", readback: "Read as part of its Select" },
  Table: { paper: "Fixed-width columns, bold header, numbers right-aligned", readback: NOT_READ },
  Col: { paper: "One column of its Table", readback: NOT_READ },
  Digits: { paper: "A grid: one row of 0-9 bubbles per digit place", readback: "One filled bubble per row becomes a digit string" },
  BarChart: { paper: "Horizontal bars as a raster image", readback: NOT_READ },
  Divider: { paper: "A printed rule", readback: NOT_READ },
};

const READ_BACK = new Set(["Button", "Input", "Select", "Digits"]);

export function coverageRows(): CoverageRow[] {
  return COMPONENTS.map(({ name }) => {
    const form = PRINT_FORMS[name];
    if (!form) throw new Error(`The coverage table does not describe the ${name} component.`);
    return { component: name, ...form, status: READ_BACK.has(name) ? "Printed and read back" : "Printed" };
  });
}

export interface SuiteScore {
  key: "level1" | "level2" | "printed";
  label: string;
  detail: string;
  passed: number;
  total: number;
}

const SUITES: Omit<SuiteScore, "passed" | "total">[] = [
  { key: "level1", label: "Level 1", detail: "Program cases: parse and evaluate" },
  { key: "level2", label: "Level 2", detail: "Interaction cases, played on paper fields" },
  { key: "printed", label: "Printed", detail: "Streamed bytes equal a one-shot print" },
];

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Read the scores from a `pnpm conformance --report` file. */
export function readConformance(path: string): SuiteScore[] {
  let report: Record<string, { passed?: unknown; total?: unknown } | undefined>;
  try {
    report = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`${path} is not a conformance report (not JSON).`);
  }
  return SUITES.map((suite) => {
    const s = report?.[suite.key];
    if (!s || !isCount(s.passed) || !isCount(s.total) || s.passed > s.total)
      throw new Error(`${path} is not a conformance report (no ${suite.key} scores).`);
    return { ...suite, passed: s.passed, total: s.total };
  });
}
