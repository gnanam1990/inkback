import { Bitmap } from "./bitmap";
import { CELL_H, CELL_W, drawByte, type GlyphStyle } from "./font";
import { LINE_PITCH } from "./ops";
import type { Paper } from "./paper";

export interface EmulatorResult {
  /** The printed paper. */
  bitmap: Bitmap;
  /** Commands the emulator does not model, with their byte offset. Empty for Inkback output. */
  unknown: string[];
  cuts: number;
}

interface Glyph {
  byte: number;
  x: number;
  style: GlyphStyle;
  w: number;
  h: number;
}

const ESC = 0x1b;
const GS = 0x1d;
const FS = 0x1c;
const LF = 0x0a;
const CR = 0x0d;

/**
 * A small ESC/POS printer: it reads the bytes a real printer would get and draws the paper.
 * It models the commands Inkback's encoder emits (text, styles, raster images, feeds, cut) and
 * lists anything else in `unknown`, so a gap in the model shows up instead of passing silently.
 * Text is drawn bottom-aligned per line, as printers do when sizes mix on one line.
 */
export function emulate(bytes: Uint8Array, options: { paper: Paper }): EmulatorResult {
  const width = options.paper.widthDots;
  const bitmap = new Bitmap(width, 0);
  const unknown: string[] = [];
  let cuts = 0;

  let y = 0;
  let x = 0;
  let spacing = LINE_PITCH;
  let style: GlyphStyle & { w: number; h: number } = { w: 1, h: 1 };
  let line: Glyph[] = [];

  const reset = () => {
    spacing = LINE_PITCH;
    style = { w: 1, h: 1 };
  };
  const flushLine = () => {
    const lineH = line.reduce((m, g) => Math.max(m, g.h), 0);
    if (line.length) {
      bitmap.growTo(y + Math.max(lineH, spacing));
      for (const g of line) {
        drawByte(bitmap, g.byte, g.x, y + lineH - g.h, { ...g.style, size: g.style.size });
      }
    }
    y += Math.max(spacing, lineH);
    bitmap.growTo(y);
    x = 0;
    line = [];
  };

  let i = 0;
  const arg = (k: number) => bytes[i + k] ?? 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === LF) {
      flushLine();
      i += 1;
    } else if (b === CR) {
      i += 1; // carriage return: the line feed already returned to the left margin
    } else if (b === ESC) {
      const c = arg(1);
      if (c === 0x40) (reset(), (i += 2));
      else if (c === 0x33) ((spacing = arg(2)), (i += 3));
      else if (c === 0x32) ((spacing = LINE_PITCH), (i += 2));
      else if (c === 0x45) ((style = { ...style, bold: (arg(2) & 1) === 1 }), (i += 3));
      else if (c === 0x2d) ((style = { ...style, underline: arg(2) % 0x30 !== 0 }), (i += 3));
      else if (c === 0x74) {
        if (arg(2) !== 0) unknown.push(`@${i} ESC t ${arg(2)} (only code page 437 is modelled)`);
        i += 3;
      } else if (c === 0x4d) {
        if (arg(2) % 0x30 !== 0) unknown.push(`@${i} ESC M ${arg(2)} (only font A is modelled)`);
        i += 3;
      } else if (c === 0x64) {
        if (line.length) flushLine();
        for (let n = 0; n < arg(2); n++) flushLine();
        i += 3;
      } else if (c === 0x4a) {
        y += arg(2);
        bitmap.growTo(y);
        i += 3;
      } else {
        unknown.push(`@${i} ESC 0x${c.toString(16)}`);
        i += 2;
      }
    } else if (b === GS) {
      const c = arg(1);
      if (c === 0x21) {
        const n = arg(2);
        style = { ...style, w: ((n >> 4) & 7) + 1, h: (n & 7) + 1 };
        i += 3;
      } else if (c === 0x42) ((style = { ...style, invert: (arg(2) & 1) === 1 }), (i += 3));
      else if (c === 0x56) {
        const m = arg(2);
        if (line.length) flushLine();
        cuts += 1;
        i += m === 65 || m === 66 ? 4 : 3;
      } else if (c === 0x76 && arg(2) === 0x30) {
        const widthBytes = arg(4) + arg(5) * 256;
        const height = arg(6) + arg(7) * 256;
        const start = i + 8;
        if (line.length) flushLine();
        bitmap.growTo(y + height);
        for (let r = 0; r < height; r++)
          for (let cb = 0; cb < widthBytes; cb++) {
            const v = bytes[start + r * widthBytes + cb] ?? 0;
            for (let bit = 0; bit < 8; bit++) if ((v >> (7 - bit)) & 1) bitmap.set(cb * 8 + bit, y + r);
          }
        y += height;
        i = start + widthBytes * height;
      } else {
        unknown.push(`@${i} GS 0x${c.toString(16)}`);
        i += 2;
      }
    } else if (b === FS) {
      if (arg(1) === 0x2e) i += 2; // cancel Kanji mode: nothing to draw
      else (unknown.push(`@${i} FS 0x${arg(1).toString(16)}`), (i += 2));
    } else if (b < 0x20) {
      unknown.push(`@${i} control 0x${b.toString(16)}`);
      i += 1;
    } else {
      const size = (Math.max(style.w, style.h) >= 2 ? 2 : 1) as 1 | 2;
      const w = CELL_W * style.w;
      if (x + w <= width) {
        line.push({ byte: b, x, style: { bold: style.bold, underline: style.underline, invert: style.invert, size }, w, h: CELL_H * style.h });
      }
      x += w;
      i += 1;
    }
  }
  if (line.length) flushLine();
  return { bitmap, unknown, cuts };
}
