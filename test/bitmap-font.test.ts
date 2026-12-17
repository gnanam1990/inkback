import { describe, expect, it } from "vitest";
import { Bitmap } from "../src/bitmap";
import { drawText, textWidth, toPrintable } from "../src/font";

describe("Bitmap", () => {
  it("starts blank and records ink inside its bounds only", () => {
    const b = new Bitmap(10, 5);
    expect(b.get(3, 3)).toBe(0);
    b.set(3, 3);
    b.set(99, 99); // outside: ignored, never throws
    expect(b.get(3, 3)).toBe(1);
    expect(b.get(99, 99)).toBe(0);
  });

  it("fills and strokes rectangles and measures ink ratio", () => {
    const b = new Bitmap(20, 20);
    b.fillRect(0, 0, 10, 10);
    expect(b.inkRatio({ x: 0, y: 0, w: 10, h: 10 })).toBe(1);
    expect(b.inkRatio({ x: 10, y: 10, w: 10, h: 10 })).toBe(0);
    const s = new Bitmap(20, 20);
    s.strokeRect({ x: 2, y: 2, w: 10, h: 10 }, 1);
    expect(s.get(2, 2)).toBe(1);
    expect(s.get(6, 6)).toBe(0);
  });

  it("blits one bitmap into another and grows vertically on demand", () => {
    const a = new Bitmap(4, 4);
    a.fillRect(0, 0, 4, 4);
    const b = new Bitmap(8, 2);
    b.blit(a, 2, 6, { grow: true });
    expect(b.height).toBe(10);
    expect(b.get(3, 7)).toBe(1);
    expect(b.get(0, 7)).toBe(0);
  });
});

describe("font", () => {
  it("draws a 12x24 glyph cell per character", () => {
    const b = new Bitmap(48, 24);
    drawText(b, "IH", 0, 0);
    expect(b.inkRatio({ x: 0, y: 0, w: 12, h: 24 })).toBeGreaterThan(0.05);
    expect(b.inkRatio({ x: 24, y: 0, w: 24, h: 24 })).toBe(0);
    expect(textWidth("IH")).toBe(24);
  });

  it("doubles width and height at size 2 and bold adds ink", () => {
    const plain = new Bitmap(48, 48);
    drawText(plain, "A", 0, 0);
    const big = new Bitmap(48, 48);
    drawText(big, "A", 0, 0, { size: 2 });
    expect(textWidth("A", 2)).toBe(24);
    expect(big.inkRatio({ x: 0, y: 0, w: 24, h: 48 })).toBeCloseTo(
      plain.inkRatio({ x: 0, y: 0, w: 12, h: 24 }),
      5,
    );
    const bold = new Bitmap(48, 48);
    drawText(bold, "A", 0, 0, { bold: true });
    expect(bold.inkRatio({ x: 0, y: 0, w: 12, h: 24 })).toBeGreaterThan(
      plain.inkRatio({ x: 0, y: 0, w: 12, h: 24 }),
    );
  });

  it("turns any text into printable ASCII", () => {
    expect(toPrintable("Café — naïve ✓")).toBe("Cafe - naive ?");
    expect(toPrintable("tab\there\nline")).toBe("tab here line");
  });
});
