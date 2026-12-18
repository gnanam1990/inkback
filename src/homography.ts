/** A plane-to-plane perspective map, as 9 numbers in row order with the last one fixed at 1. */
export type Homography = number[];

export interface Pt {
  x: number;
  y: number;
}

/**
 * The homography that maps each `from` point onto the matching `to` point (four pairs).
 * Solves the usual 8x8 linear system by Gaussian elimination with partial pivoting.
 */
export function homography(from: Pt[], to: Pt[]): Homography {
  if (from.length !== 4 || to.length !== 4) throw new Error("homography needs four point pairs");
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-12) throw new Error("corner points are degenerate (three in a line?)");
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = a[r][col] / a[col][col];
      if (f === 0) continue;
      for (let c = col; c < n; c++) a[r][c] -= f * a[col][c];
      b[r] -= f * b[col];
    }
  }
  const h = b.map((v, i) => v / a[i][i]);
  return [...h, 1];
}

export function project(h: Homography, x: number, y: number): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}
