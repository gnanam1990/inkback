/** A rectangle in printer dots. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A 1-bit image in printer dots: 1 is ink, 0 is paper. */
export class Bitmap {
  width: number;
  height: number;
  bits: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = Math.max(0, height);
    this.bits = new Uint8Array(width * this.height);
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.bits[y * this.width + x];
  }

  set(x: number, y: number, value = 1): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.bits[y * this.width + x] = value ? 1 : 0;
  }

  /** Make room for rows down to `height`; existing ink is kept. */
  growTo(height: number): void {
    if (height <= this.height) return;
    const next = new Uint8Array(this.width * height);
    next.set(this.bits);
    this.bits = next;
    this.height = height;
  }

  fillRect(x: number, y: number, w: number, h: number, value = 1): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, value);
  }

  strokeRect(r: Rect, thickness = 2): void {
    this.fillRect(r.x, r.y, r.w, thickness);
    this.fillRect(r.x, r.y + r.h - thickness, r.w, thickness);
    this.fillRect(r.x, r.y, thickness, r.h);
    this.fillRect(r.x + r.w - thickness, r.y, thickness, r.h);
  }

  /** A ring of the given outer radius, centred on (cx, cy). */
  strokeCircle(cx: number, cy: number, radius: number, thickness = 2): void {
    const inner = (radius - thickness) ** 2;
    const outer = radius ** 2;
    for (let y = -radius; y <= radius; y++)
      for (let x = -radius; x <= radius; x++) {
        const d = x * x + y * y;
        if (d <= outer && d > inner) this.set(cx + x, cy + y);
      }
  }

  fillCircle(cx: number, cy: number, radius: number): void {
    for (let y = -radius; y <= radius; y++)
      for (let x = -radius; x <= radius; x++)
        if (x * x + y * y <= radius * radius) this.set(cx + x, cy + y);
  }

  /** Copy the ink of `src` with its top-left at (x, y). Ink is ORed in. */
  blit(src: Bitmap, x: number, y: number, options: { grow?: boolean } = {}): void {
    if (options.grow) this.growTo(y + src.height);
    for (let sy = 0; sy < src.height; sy++)
      for (let sx = 0; sx < src.width; sx++)
        if (src.bits[sy * src.width + sx]) this.set(x + sx, y + sy);
  }

  /** Share of the rectangle that is ink, from 0 to 1. Parts outside the bitmap count as paper. */
  inkRatio(r: Rect): number {
    if (r.w <= 0 || r.h <= 0) return 0;
    let ink = 0;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) ink += this.get(x, y);
    return ink / (r.w * r.h);
  }

  /** True when no dot is ink. */
  isBlank(): boolean {
    return !this.bits.some((b) => b === 1);
  }
}
