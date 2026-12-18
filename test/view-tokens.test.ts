/**
 * Viewer tokens: WCAG 2.2 AA contrast for every text and control pair the page uses, in light and
 * dark schemes, and no raw colour outside tokens.css.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(`../src/view/${name}`, import.meta.url), "utf8");
const css = read("tokens.css");

function block(from: number): Record<string, string> {
  const open = css.indexOf("{", from);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") depth--;
    if (depth === 0) {
      end = i;
      break;
    }
  }
  const out: Record<string, string> = {};
  for (const m of css.slice(open, end).matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}

const light = block(css.indexOf(":root"));
const dark = { ...light, ...block(css.indexOf(":root", css.indexOf("prefers-color-scheme: dark"))) };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** [foreground, backgrounds, minimum ratio] */
const PAIRS: [string, string[], number][] = [
  ["text", ["page", "counter", "surface", "surface-sunk"], 4.5],
  ["text-muted", ["page", "counter", "surface"], 4.5],
  ["on-ink", ["ink", "ink-raised"], 4.5],
  ["on-ink-muted", ["ink", "ink-raised"], 4.5],
  ["ink", ["on-ink"], 4.5], // the highlighted chunk in the source pane
  ["paper-ink", ["paper"], 4.5],
  ["on-accent", ["accent"], 4.5],
  ["positive", ["tint-positive", "surface", "counter"], 4.5],
  ["warning", ["tint-warning", "surface", "counter"], 4.5],
  ["accent", ["page", "counter", "surface"], 3], // focus ring and markers
  ["accent-on-ink", ["ink", "ink-raised"], 3], // focus ring on navy
  ["accent-on-paper", ["paper"], 3], // the "just printed" bar on the receipt
  ["border-control", ["page", "counter", "surface"], 3],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s scheme", (_name, t) => {
  for (const [fg, bgs, min] of PAIRS)
    for (const bg of bgs)
      it(`${fg} on ${bg} meets ${min}:1`, () => {
        expect(t[fg], fg).toMatch(/^#[0-9a-f]{6}$/);
        expect(t[bg], bg).toMatch(/^#[0-9a-f]{6}$/);
        expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(min);
      });
});

describe("viewer styles use tokens only", () => {
  it("has no raw colour literal outside tokens.css", () => {
    for (const name of ["page.css", "client.js", "page.ts"])
      expect(read(name), name).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it("never transitions every property", () => {
    expect(read("page.css")).not.toMatch(/transition:\s*all/);
  });
});
