import { Bitmap } from "./bitmap";
import { drawText } from "./font";
import { homography, project, type Pt } from "./homography";
import type { GrayImage } from "./image";
import type { Spot } from "./ops";
import type { Manifest } from "./printer";

/**
 * Synthetic pens and cameras, so the read-back can be tested and demoed without a printer.
 * A real photo goes through exactly the same read-back code.
 */

export interface Answers {
  /** Select field id -> the value whose bubble gets filled. */
  select?: Record<string, string>;
  /** Digits field id -> the digits to fill, one per place, e.g. "07". */
  digits?: Record<string, string>;
  /** Input field ids that get a scribble. */
  write?: string[];
  /** Button field ids whose box gets a tick. */
  tick?: string[];
}

const fillBubble = (b: Bitmap, s: Spot) =>
  b.fillCircle(Math.round(s.x + s.w / 2), Math.round(s.y + s.h / 2), Math.floor(Math.min(s.w, s.h) / 2));

function tickBox(b: Bitmap, s: Spot): void {
  // A pen cross, four dots thick, corner to corner.
  for (let t = 0; t <= 1; t += 1 / (s.w * 3)) {
    const x1 = s.x + 3 + t * (s.w - 6);
    const y1 = s.y + 3 + t * (s.h - 6);
    const y2 = s.y + s.h - 3 - t * (s.h - 6);
    b.fillRect(Math.round(x1) - 2, Math.round(y1) - 2, 4, 4);
    b.fillRect(Math.round(x1) - 2, Math.round(y2) - 2, 4, 4);
  }
}

/** A copy of the printed paper with pen marks added where the answers say. */
export function fillForm(printed: Bitmap, manifest: Manifest, answers: Answers): Bitmap {
  const b = new Bitmap(printed.width, printed.height);
  b.bits.set(printed.bits);
  for (const f of manifest.fields) {
    if (f.kind === "select" && answers.select?.[f.id] !== undefined) {
      const o = f.options?.find((x) => x.value === answers.select![f.id]);
      if (o) fillBubble(b, o.box);
    }
    if (f.kind === "digits" && answers.digits?.[f.id] !== undefined) {
      const want = answers.digits[f.id].padStart(f.digits!.length, " ").slice(-f.digits!.length);
      f.digits!.forEach((row, place) => {
        const d = row.find((x) => x.value === want[place]);
        if (d) fillBubble(b, d.box);
      });
    }
    if (f.kind === "input" && answers.write?.includes(f.id))
      drawText(b, "scribble", f.box.x + 16, f.box.y + 5, { bold: true, size: 2 });
    if (f.kind === "button" && answers.tick?.includes(f.id)) tickBox(b, f.box);
  }
  return b;
}

/** A tiny seeded random source (mulberry32), so photos and tests reproduce. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PhotoOptions {
  seed?: number;
  /** Rotation of the receipt on the table. */
  tiltDegrees?: number;
  /** Keystone: how much narrower the top looks than the bottom, as a share of the width. */
  perspective?: number;
  /** Camera pixels per printer dot. */
  scale?: number;
}

/** Paper beyond the printable width, in dots, on each side (80 mm paper, 72 mm printable). */
const PAPER_EDGE = 32;

/**
 * A grey "phone photo" of the paper lying on a table: rotated, in perspective, unevenly lit and
 * noisy. The paper is a little wider than the printed area, as real receipt paper is.
 */
export function simulatePhoto(paper: Bitmap, options: PhotoOptions = {}): GrayImage {
  const rnd = random(options.seed ?? 1);
  const scale = options.scale ?? 1.1;
  const tilt = ((options.tiltDegrees ?? 0) * Math.PI) / 180;
  const keystone = options.perspective ?? 0;
  const w = paper.width + 2 * PAPER_EDGE;
  const h = paper.height + 2 * PAPER_EDGE;

  // Where the paper's corners land in the photo, before shifting into view.
  const cx = (w * scale) / 2;
  const cy = (h * scale) / 2;
  const inset = (w * scale * keystone) / 2;
  const raw: Pt[] = [
    { x: inset, y: 0 },
    { x: w * scale - inset, y: 0 },
    { x: 0, y: h * scale },
    { x: w * scale, y: h * scale },
  ].map(({ x, y }) => ({
    x: cx + (x - cx) * Math.cos(tilt) - (y - cy) * Math.sin(tilt),
    y: cy + (x - cx) * Math.sin(tilt) + (y - cy) * Math.cos(tilt),
  }));
  const margin = 50;
  const minX = Math.min(...raw.map((p) => p.x));
  const minY = Math.min(...raw.map((p) => p.y));
  const corners = raw.map((p) => ({ x: p.x - minX + margin, y: p.y - minY + margin }));
  const width = Math.ceil(Math.max(...corners.map((p) => p.x)) + margin);
  const height = Math.ceil(Math.max(...corners.map((p) => p.y)) + margin);

  const paperCorners: Pt[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: 0, y: h },
    { x: w, y: h },
  ];
  const toPaper = homography(corners, paperCorners);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = project(toPaper, x + 0.5, y + 0.5);
      const light = 0.85 + 0.15 * (x / width); // light from the right
      let v: number;
      if (p.x < 0 || p.y < 0 || p.x >= w || p.y >= h) v = 105; // the table
      else {
        const ink = paper.get(Math.floor(p.x - PAPER_EDGE), Math.floor(p.y - PAPER_EDGE));
        v = (ink ? 40 : 232) * light;
      }
      data[y * width + x] = Math.max(0, Math.min(255, Math.round(v + (rnd() - 0.5) * 24)));
    }
  return { width, height, data };
}
