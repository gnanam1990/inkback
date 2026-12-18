import { Bitmap } from "../bitmap";
import { emulate } from "../emulator";
import type { Paper } from "../paper";
import { createReceiptPrinter, type PrintedBlock, type Receipt } from "../printer";

/**
 * Records a streamed print step by step, for the viewer. It drives the real receipt printer with
 * the same chunks `pnpm demo` uses and, whenever new bytes reach the paper, runs the ESC/POS
 * emulator on everything printed so far and keeps the rows that step added. Nothing here changes
 * what is printed: the printer and emulator are used exactly as the print command uses them.
 */

/** One moment of the stream: before it starts (index 0), after each chunk, or after it closes. */
export interface StreamStep {
  index: number;
  /** Characters of program text that had arrived. */
  end: number;
  /** True for the last step, after the stream closed and the receipt was finished and cut. */
  closed: boolean;
  /** Blocks this step put on paper. */
  printed: PrintedBlock[];
  /** Index into `slices` of the paper this step added, or null if it added none. */
  slice: number | null;
}

/** The rows of paper one step added, as the emulator drew them. */
export interface Slice {
  step: number;
  /** Top of the slice on the full receipt, in dots. */
  y: number;
  bitmap: Bitmap;
  /** Ids of the blocks in this slice (corner marks and the footer have none). */
  blocks: string[];
}

export interface StreamCapture {
  source: string;
  chunkSize: number;
  chunks: number;
  steps: StreamStep[];
  slices: Slice[];
  receipt: Receipt;
  paper: Paper;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function rows(bitmap: Bitmap, from: number, to: number): Bitmap {
  const out = new Bitmap(bitmap.width, to - from);
  out.bits.set(bitmap.bits.subarray(from * bitmap.width, to * bitmap.width));
  return out;
}

/** Stream `source` into a receipt printer `chunkSize` characters at a time and record each step. */
export function captureStream(source: string, options: { chunkSize: number; paper: Paper }): StreamCapture {
  const { chunkSize, paper } = options;
  if (!Number.isInteger(chunkSize) || chunkSize < 1) throw new Error("chunkSize must be a positive integer.");
  const parts: Uint8Array[] = [];
  const printer = createReceiptPrinter({ paper, onBytes: (bytes) => parts.push(bytes) });
  const steps: StreamStep[] = [];
  const slices: Slice[] = [];
  let paperHeight = 0;
  let bytesSeen = 0;

  const record = (end: number, closed: boolean, printed: PrintedBlock[]) => {
    const index = steps.length;
    let slice: number | null = null;
    const bytes = concat(parts);
    if (bytes.length > bytesSeen) {
      bytesSeen = bytes.length;
      const drawn = emulate(bytes, { paper }).bitmap;
      if (drawn.height > paperHeight) {
        slice = slices.length;
        slices.push({ step: index, y: paperHeight, bitmap: rows(drawn, paperHeight, drawn.height), blocks: printed.map((b) => b.id) });
        paperHeight = drawn.height;
      }
    }
    steps.push({ index, end, closed, printed, slice });
  };

  record(0, false, []);
  const chunks = Math.ceil(source.length / chunkSize);
  for (let at = 0; at < source.length; at += chunkSize) {
    const end = Math.min(at + chunkSize, source.length);
    record(end, false, printer.push(source.slice(at, end)));
  }
  const before = new Set<PrintedBlock>(steps.flatMap((s) => s.printed));
  const receipt = printer.end();
  record(source.length, true, receipt.blocks.filter((b) => !before.has(b)));
  return { source, chunkSize, chunks, steps, slices, receipt, paper };
}

/** Put the slices back together, top to bottom: the receipt as printed at the last step. */
export function stackSlices(slices: Slice[], width: number): Bitmap {
  const out = new Bitmap(width, slices.reduce((h, s) => h + s.bitmap.height, 0));
  let y = 0;
  for (const s of slices) {
    out.bits.set(s.bitmap.bits, y * width);
    y += s.bitmap.height;
  }
  return out;
}

/** The print log in the exact words `pnpm demo` uses, so the viewer can be checked against it. */
export function printLogLines(capture: StreamCapture): string[] {
  const total = capture.source.length;
  const lines: string[] = [];
  for (const step of capture.steps)
    for (const block of step.printed)
      if (block.when === "stream") lines.push(`printed ${block.id} at ${step.end}/${total} chars`);
  for (const block of capture.receipt.blocks.filter((b) => b.when !== "stream"))
    lines.push(`printed ${block.id} (${block.when})`);
  for (const id of capture.receipt.amended) lines.push(`amended ${id}: its statement changed after it was printed`);
  return lines;
}
