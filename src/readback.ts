import type { ActionEvent, Library } from "@openuidev/lang-core";
import jsQR from "jsqr";
import type { Rect } from "./bitmap";
import { homography, project, type Pt } from "./homography";
import type { GrayImage } from "./image";
import { applyInteraction, settle, type Interaction } from "./interact";
import { inkbackLibrary } from "./library";
import type { FieldMark, Spot } from "./ops";
import type { Manifest } from "./printer";
import { createInkbackSession } from "./session";

/**
 * Read-back: a photo of a filled-in receipt becomes OpenUI interactions, then $state and events.
 *
 * 1. Decode the QR code and check it names this receipt's program.
 * 2. Find the four corner marks and map the photo back onto flat paper (a homography).
 * 3. For each printed field, compare how much ink is there now with how much was printed:
 *    a ticked box becomes a click, a filled bubble a chosen value, digit bubbles a number.
 * 4. Free-text boxes are cropped and handed to an optional reader; Inkback ships no OCR.
 */

/** Extra ink, as a share of the box, that counts as a tick or a filled bubble. */
const TICK_DELTA = 0.1;
const FILL_DELTA = 0.22;
/** A runner-up bubble this close to the winner makes the answer ambiguous. */
const SECOND_FILL = 0.15;
const WRITE_DELTA = 0.015;

export interface Reading {
  id: string;
  kind: FieldMark["kind"];
  status: "empty" | "read" | "needs-reader" | "ambiguous";
  value?: string;
  /** Input fields: the flattened box, for a text reader. */
  crop?: GrayImage;
}

export interface ReadbackOptions {
  /** Reads the text in a write-in box crop. Without one, written boxes are reported, not read. */
  readText?: (crop: GrayImage, field: FieldMark) => Promise<string | null>;
}

export interface ReadbackResult {
  digest: string;
  interactions: Interaction[];
  readings: Reading[];
  /** The photo mapped back onto the paper, one pixel per printer dot. */
  flat: GrayImage;
}

/** Otsu's threshold: the grey level that best splits dark from light. */
export function otsu(data: Uint8Array): number {
  const hist = new Array(256).fill(0);
  for (const v of data) hist[v]++;
  const total = data.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) (best = between), (threshold = t);
  }
  return threshold;
}

interface Blob {
  area: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/** Solid dark blobs (4-connected) of the image under a threshold. */
function blobs(img: GrayImage, t: number): Blob[] {
  const { width, height, data } = img;
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  const out: Blob[] = [];
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || data[start] >= t) continue;
    let area = 0;
    let sx = 0;
    let sy = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      area++;
      sx += x;
      sy += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (n < 0 || n >= data.length || seen[n] || data[n] >= t) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    out.push({ area, cx: sx / area, cy: sy / area, w: maxX - minX + 1, h: maxY - minY + 1 });
  }
  return out;
}

/** The centres of the four corner marks in the photo: the largest solid, square dark blobs. */
export function findMarks(img: GrayImage): { tl: Pt; tr: Pt; bl: Pt; br: Pt } {
  const squares = blobs(img, otsu(img.data)).filter((b) => {
    const aspect = b.w / b.h;
    return b.area >= 150 && b.area / (b.w * b.h) >= 0.8 && aspect > 0.6 && aspect < 1.6;
  });
  const biggest = Math.max(0, ...squares.map((b) => b.area));
  const marks = squares.filter((b) => b.area >= biggest * 0.5).map((b) => ({ x: b.cx, y: b.cy }));
  if (marks.length < 4) throw new Error(`Could not find the four corner marks (found ${marks.length})`);
  const pick = (score: (p: Pt) => number) => marks.reduce((a, b) => (score(b) > score(a) ? b : a));
  return {
    tl: pick((p) => -(p.x + p.y)),
    br: pick((p) => p.x + p.y),
    tr: pick((p) => p.x - p.y),
    bl: pick((p) => p.y - p.x),
  };
}

/** Sample the photo onto flat paper through the paper-to-photo homography (bilinear). */
function flatten(img: GrayImage, toPhoto: number[], width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height);
  const at = (x: number, y: number) => {
    const cx = Math.min(img.width - 1, Math.max(0, x));
    const cy = Math.min(img.height - 1, Math.max(0, y));
    return img.data[cy * img.width + cx];
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = project(toPhoto, x + 0.5, y + 0.5);
      const x0 = Math.floor(p.x - 0.5);
      const y0 = Math.floor(p.y - 0.5);
      const fx = p.x - 0.5 - x0;
      const fy = p.y - 0.5 - y0;
      const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
      const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
      data[y * width + x] = Math.round(top * (1 - fy) + bottom * fy);
    }
  return { width, height, data };
}

function crop(img: GrayImage, r: Rect): GrayImage {
  const out = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) out[y * r.w + x] = img.data[(r.y + y) * img.width + r.x + x] ?? 255;
  return { width: r.w, height: r.h, data: out };
}

function decodeQr(img: GrayImage): string | null {
  const rgba = new Uint8ClampedArray(img.width * img.height * 4);
  for (let i = 0; i < img.data.length; i++) rgba.set([img.data[i], img.data[i], img.data[i], 255], i * 4);
  return jsQR(rgba, img.width, img.height)?.data ?? null;
}

/** How much more of the box is dark now than when it was printed. */
const extraInk = (flat: GrayImage, t: number, s: Spot) => {
  let dark = 0;
  for (let y = s.y; y < s.y + s.h; y++)
    for (let x = s.x; x < s.x + s.w; x++) if ((flat.data[y * flat.width + x] ?? 255) < t) dark++;
  return dark / (s.w * s.h) - s.ink;
};

/** The one clearly filled bubble of a row, or why there is none. */
function chosen(flat: GrayImage, t: number, row: { value: string; box: Spot }[]) {
  const scored = row.map((o) => ({ value: o.value, d: extraInk(flat, t, o.box) })).sort((a, b) => b.d - a.d);
  if (!scored.length || scored[0].d < FILL_DELTA) return { status: "empty" as const };
  if (scored[1] && scored[1].d > SECOND_FILL) return { status: "ambiguous" as const };
  return { status: "read" as const, value: scored[0].value };
}

function readField(flat: GrayImage, t: number, f: FieldMark): Reading {
  const base = { id: f.id, kind: f.kind };
  switch (f.kind) {
    case "button":
      return { ...base, status: extraInk(flat, t, f.box) > TICK_DELTA ? "read" : "empty" };
    case "select":
      return { ...base, ...chosen(flat, t, f.options ?? []) };
    case "digits": {
      const places = (f.digits ?? []).map((row) => chosen(flat, t, row));
      if (places.some((p) => p.status === "ambiguous")) return { ...base, status: "ambiguous" };
      // Blank places may only lead (blank then 7 reads "7"); a blank after a digit is unreadable.
      const first = places.findIndex((p) => p.value !== undefined);
      if (first === -1) return { ...base, status: "empty" };
      const rest = places.slice(first);
      if (rest.some((p) => p.value === undefined)) return { ...base, status: "ambiguous" };
      return { ...base, status: "read", value: rest.map((p) => p.value).join("") };
    }
    case "input":
      return extraInk(flat, t, f.box) > WRITE_DELTA
        ? { ...base, status: "needs-reader", crop: crop(flat, f.box) }
        : { ...base, status: "empty" };
  }
}

export async function readBack(photo: GrayImage, manifest: Manifest, options: ReadbackOptions): Promise<ReadbackResult> {
  const expected = `inkback:1:${manifest.digest}`;
  const marks = findMarks(photo);
  const m = manifest.marks;
  const toPhoto = homography([m.tl, m.tr, m.bl, m.br], [marks.tl, marks.tr, marks.bl, marks.br]);
  const flat = flatten(photo, toPhoto, manifest.widthDots, manifest.heightDots);

  const strip = clampRect(manifest.qr, flat);
  const qr = decodeQr(photo) ?? (strip.w > 0 && strip.h > 0 ? decodeQr(crop(flat, strip)) : null);
  if (qr === null) throw new Error("Could not read the receipt's QR code");
  if (qr !== expected) throw new Error(`This photo is a different receipt: its QR code says "${qr}", expected "${expected}"`);

  const t = otsu(flat.data);
  const readings = manifest.fields.map((f) => readField(flat, t, f));
  for (const r of readings) {
    if (r.status !== "needs-reader" || !options.readText) continue;
    const field = manifest.fields.find((f) => f.id === r.id)!;
    // A reader that fails or finds nothing leaves the field for a person; the ticks still count.
    const text = await options.readText(r.crop!, field).catch(() => null);
    if (text != null && text.trim() !== "") Object.assign(r, { status: "read", value: text.trim() });
  }

  const fills: Interaction[] = [];
  const clicks: Interaction[] = [];
  for (const r of readings) {
    if (r.status !== "read") continue;
    if (r.kind === "button") clicks.push({ click: r.id });
    else if (r.kind === "select") fills.push({ select: [r.id, r.value!] });
    else fills.push({ type: [r.id, r.value!] });
  }
  return { digest: manifest.digest, interactions: [...fills, ...clicks], readings, flat };
}

function clampRect(r: Rect, img: GrayImage): Rect {
  const x = Math.max(0, r.x - 8);
  const y = Math.max(0, r.y - 8);
  return { x, y, w: Math.max(0, Math.min(img.width - x, r.w + 16)), h: Math.max(0, Math.min(img.height - y, r.h + 16)) };
}

export interface AppliedReadback {
  /** Host events the actions fired, e.g. @ToAssistant with the form state. */
  events: ActionEvent[];
  /** The state store after the interactions. */
  state: Record<string, unknown>;
  errors: string[];
}

/** Mount the receipt's program and replay the read-back interactions through the runtime. */
export async function applyReadback(
  manifest: Manifest,
  interactions: Interaction[],
  options: { library?: Library<any, any> } = {},
): Promise<AppliedReadback> {
  const events: ActionEvent[] = [];
  const session = createInkbackSession({ library: options.library ?? inkbackLibrary, onAction: (e) => events.push(e) });
  const errors: string[] = [];
  try {
    session.update(manifest.program, false);
    await settle(session);
    for (const step of interactions) {
      const error = await applyInteraction(session, step);
      if (error) errors.push(error);
    }
    return { events, state: session.view()?.store.getSnapshot() ?? {}, errors };
  } finally {
    session.unmount();
  }
}
