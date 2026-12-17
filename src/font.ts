import type { Bitmap } from "./bitmap";
import { FONT_12X24 } from "./emulator/font-data";

/** ESC/POS Font A cell: 12 x 24 dots. */
export const CELL_W = 12;
export const CELL_H = 24;

export interface GlyphStyle {
  bold?: boolean;
  size?: 1 | 2;
  invert?: boolean;
  underline?: boolean;
}

const REPLACEMENTS: Record<string, string> = {
  "—": "-", "–": "-", "−": "-", "‘": "'", "’": "'",
  "“": '"', "”": '"', "…": "...", " ": " ", "₹": "Rs",
};

/**
 * Printable ASCII only: accents are dropped, common punctuation is mapped, whitespace becomes a
 * space and anything else becomes "?". Inkback prints code page 437 text, and keeps to ASCII so
 * the bytes mean the same thing on every printer.
 */
export function toPrintable(text: string): string {
  let out = "";
  for (const ch of String(text).normalize("NFKD")) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x300 && code <= 0x36f) continue; // combining accent
    if (REPLACEMENTS[ch] !== undefined) out += REPLACEMENTS[ch];
    else if (/\s/.test(ch)) out += " ";
    else if (code >= 0x20 && code < 0x7f) out += ch;
    else out += "?";
  }
  return out;
}

export function textWidth(text: string, size: 1 | 2 = 1): number {
  return text.length * CELL_W * size;
}

/** Draw one code page 437 byte. Unknown bytes draw as "?". */
export function drawByte(
  bitmap: Bitmap,
  byte: number,
  x: number,
  y: number,
  style: GlyphStyle = {},
): void {
  const size = style.size ?? 1;
  const rows = FONT_12X24[byte] ?? FONT_12X24[0x3f];
  const w = CELL_W * size;
  const h = CELL_H * size;
  for (let gy = 0; gy < h; gy++) {
    const row = rows[Math.floor(gy / size)] ?? 0;
    for (let gx = 0; gx < w; gx++) {
      const bit = (row >> (CELL_W - 1 - Math.floor(gx / size))) & 1;
      // Emphasized print strikes each dot twice, one dot apart.
      const left = gx > 0 ? (row >> (CELL_W - 1 - Math.floor((gx - 1) / size))) & 1 : 0;
      let ink = bit === 1 || (style.bold === true && left === 1);
      if (style.underline && gy >= h - 2 * size) ink = true;
      if (style.invert) ink = !ink;
      if (ink) bitmap.set(x + gx, y + gy);
    }
  }
}

/** Draw printable text (see toPrintable) starting at (x, y). Returns the x after the text. */
export function drawText(
  bitmap: Bitmap,
  text: string,
  x: number,
  y: number,
  style: GlyphStyle = {},
): number {
  let cx = x;
  for (const ch of text) {
    drawByte(bitmap, ch.charCodeAt(0) & 0xff, cx, y, style);
    cx += CELL_W * (style.size ?? 1);
  }
  return cx;
}
