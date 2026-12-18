import QRCode from "qrcode";
import { Bitmap, type Rect } from "./bitmap";
import { CELL_H, CELL_W, drawText, toPrintable } from "./font";
import type { Spot } from "./ops";
import type { Paper } from "./paper";

/** Raster pieces of a receipt: everything a pen fills in, plus charts, marks and the QR code. */

const MARGIN = 8;
const roundUp8 = (n: number) => Math.ceil(n / 8) * 8;
const spot = (bitmap: Bitmap, r: Rect): Spot => ({ ...r, ink: bitmap.inkRatio(r) });
const fit = (text: string, chars: number) => {
  const t = toPrintable(text);
  return t.length <= chars ? t : t.slice(0, Math.max(0, chars - 2)) + "..".slice(0, Math.min(2, chars));
};
const charsFrom = (paper: Paper, x: number) => Math.floor((paper.widthDots - x - MARGIN) / CELL_W);

export interface Widget {
  bitmap: Bitmap;
}

/** A tick box and its label: a Button on paper. */
export function buttonRow(paper: Paper, label: string, bold = false): Widget & { box: Spot } {
  const bitmap = new Bitmap(paper.widthDots, 40);
  const box = { x: MARGIN, y: 6, w: 28, h: 28 };
  bitmap.strokeRect(box, 3);
  drawText(bitmap, fit(label, charsFrom(paper, 48)), 48, 8, { bold });
  return { bitmap, box: spot(bitmap, box) };
}

/** A caption and a write-in box: an Input on paper. A current value is printed in the box. */
export function inputBox(paper: Paper, caption: string, value: string): Widget & { box: Spot } {
  const bitmap = new Bitmap(paper.widthDots, 96);
  drawText(bitmap, fit(caption, charsFrom(paper, MARGIN)), MARGIN, 2);
  const box = { x: MARGIN, y: 30, w: paper.widthDots - 2 * MARGIN, h: 58 };
  bitmap.strokeRect(box, 2);
  if (value) drawText(bitmap, fit(value, charsFrom(paper, 2 * MARGIN + 8) - 1), 2 * MARGIN + 4, 47);
  return { bitmap, box: spot(bitmap, box) };
}

/** One bubble per item: a Select on paper. The current value's bubble is printed filled. */
export function selectBubbles(
  paper: Paper,
  items: { value: string; label: string }[],
  selected: string | undefined,
): Widget & { options: { value: string; box: Spot }[] } {
  const rowH = 40;
  const bitmap = new Bitmap(paper.widthDots, roundUp8(Math.max(1, items.length) * rowH));
  const rects = items.map((item, i) => {
    const cy = i * rowH + 20;
    if (item.value === selected) bitmap.fillCircle(MARGIN + 14, cy, 14);
    else bitmap.strokeCircle(MARGIN + 14, cy, 14, 3);
    drawText(bitmap, fit(item.label, charsFrom(paper, 48)), 48, cy - CELL_H / 2);
    return { value: item.value, rect: { x: MARGIN, y: cy - 14, w: 29, h: 29 } };
  });
  return { bitmap, options: rects.map((o) => ({ value: o.value, box: spot(bitmap, o.rect) })) };
}

/** Rows of 0-9 bubbles, one row per digit place: Digits on paper. */
export function digitsGrid(
  paper: Paper,
  count: number,
  value: string,
): Widget & { digits: { value: string; box: Spot }[][] } {
  const rowH = 40;
  const pitch = Math.floor((paper.widthDots - 2 * MARGIN) / 10);
  const r = Math.min(16, Math.floor(pitch / 2) - 2);
  const bitmap = new Bitmap(paper.widthDots, roundUp8(count * rowH));
  const filled = value.padStart(count, " ").slice(-count);
  const rows = Array.from({ length: count }, (_, place) =>
    Array.from({ length: 10 }, (_, d) => {
      const cx = MARGIN + pitch * d + pitch / 2;
      const cy = place * rowH + 20;
      if (filled[place] === String(d)) bitmap.fillCircle(Math.round(cx), cy, r);
      else {
        bitmap.strokeCircle(Math.round(cx), cy, r, 2);
        drawText(bitmap, String(d), Math.round(cx - CELL_W / 2), cy - CELL_H / 2);
      }
      return { value: String(d), rect: { x: Math.round(cx - r), y: cy - r, w: 2 * r + 1, h: 2 * r + 1 } };
    }),
  );
  return { bitmap, digits: rows.map((row) => row.map((b) => ({ value: b.value, box: spot(bitmap, b.rect) }))) };
}

/** Horizontal bars with a label on the left and the value on the right. */
export function barChart(paper: Paper, labels: string[], values: number[]): Widget {
  const rowH = 32;
  const n = Math.max(labels.length, values.length);
  const bitmap = new Bitmap(paper.widthDots, roundUp8(Math.max(1, n) * rowH));
  const labelChars = 8;
  const valueChars = 7;
  const x0 = MARGIN + labelChars * CELL_W + 8;
  const maxW = paper.widthDots - x0 - valueChars * CELL_W - MARGIN;
  const max = Math.max(0, ...values.map((v) => (Number.isFinite(v) ? Math.abs(v) : 0)));
  for (let i = 0; i < n; i++) {
    const y = i * rowH;
    drawText(bitmap, fit(String(labels[i] ?? ""), labelChars), MARGIN, y + 4);
    const v = Number(values[i] ?? 0);
    const w = max > 0 && Number.isFinite(v) ? Math.round((Math.abs(v) / max) * maxW) : 0;
    bitmap.fillRect(x0, y + 6, w, rowH - 12);
    drawText(bitmap, fit(formatNumber(v), valueChars), x0 + w + 6, y + 4);
  }
  return { bitmap };
}

/** Solid squares in both corners: the read-back finds the paper by them. */
export const MARK_SIZE = 40;
export function cornerMarks(paper: Paper): Widget & { left: Rect; right: Rect } {
  const bitmap = new Bitmap(paper.widthDots, MARK_SIZE);
  const left = { x: 0, y: 0, w: MARK_SIZE, h: MARK_SIZE };
  const right = { x: paper.widthDots - MARK_SIZE, y: 0, w: MARK_SIZE, h: MARK_SIZE };
  bitmap.fillRect(left.x, left.y, left.w, left.h);
  bitmap.fillRect(right.x, right.y, right.w, right.h);
  return { bitmap, left, right };
}

/** A QR code, centred, with a quiet zone of four modules. */
export function qrBlock(paper: Paper, text: string, moduleDots = 4): Widget {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const quiet = 4;
  const side = (size + 2 * quiet) * moduleDots;
  const bitmap = new Bitmap(paper.widthDots, roundUp8(side));
  const left = Math.floor((paper.widthDots - side) / 2) + quiet * moduleDots;
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      if (qr.modules.get(r, c)) bitmap.fillRect(left + c * moduleDots, quiet * moduleDots + r * moduleDots, moduleDots, moduleDots);
  return { bitmap };
}

export function formatNumber(v: unknown): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return String(v ?? "");
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
}
