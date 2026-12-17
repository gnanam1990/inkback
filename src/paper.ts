/** Receipt paper. Dots are at 203 dpi (8 dots per mm), the usual thermal head. */
export interface Paper {
  name: "80mm" | "58mm";
  /** Printable width in dots. */
  widthDots: number;
  /** Font A characters per line (12 dots each). */
  columns: number;
}

export const PAPER_80: Paper = { name: "80mm", widthDots: 576, columns: 48 };
export const PAPER_58: Paper = { name: "58mm", widthDots: 384, columns: 32 };

export function paperFor(mm: number | string): Paper {
  const n = Number(String(mm).replace(/mm$/i, ""));
  if (n === 80) return PAPER_80;
  if (n === 58) return PAPER_58;
  throw new Error(`Unsupported paper width "${mm}". Use 80 or 58.`);
}
