import type { Bitmap, Rect } from "./bitmap";
import { CELL_H } from "./font";

/**
 * Line pitch in dots. Inkback sets it with ESC 3 at the start of every receipt, so the height of
 * each line is known and the read-back can find every field.
 */
export const LINE_PITCH = 30;

export type Align = "left" | "center" | "right";

export interface TextStyle {
  bold?: boolean;
  size?: 1 | 2;
  invert?: boolean;
  underline?: boolean;
  align?: Align;
}

/** Where a fillable part of the receipt sits, relative to the image that holds it. */
export interface FieldMark {
  /** The component's statement name (or component id when it has none). */
  id: string;
  kind: "input" | "button" | "select" | "digits";
  /** The form field name, for Input, Select and Digits. */
  name?: string;
  /** The enclosing Form's name, if any. */
  formName?: string;
  label: string;
  /** The box a pen writes in or ticks, with the share of it that is printed ink. */
  box: Spot;
  /** Select: one bubble per item. */
  options?: { value: string; box: Spot }[];
  /** Digits: one row of 0-9 bubbles per digit place, most significant first. */
  digits?: { value: string; box: Spot }[][];
}

/** A rectangle plus how much of it the printer inked, so read-back can see what a pen added. */
export interface Spot extends Rect {
  ink: number;
}

/** One printing step. Text is ASCII and already fits on one line. Images are full paper width. */
export type Op =
  | { kind: "text"; text: string; style?: TextStyle }
  | { kind: "image"; bitmap: Bitmap; fields?: FieldMark[] }
  | { kind: "rule"; double?: boolean }
  | { kind: "feed"; lines: number };

/** How far the paper moves for one op. An image is followed by a line feed, as the encoder emits. */
export function opHeight(op: Op): number {
  switch (op.kind) {
    case "text":
      return Math.max(LINE_PITCH, CELL_H * (op.style?.size ?? 1));
    case "rule":
      return LINE_PITCH;
    case "image":
      return op.bitmap.height + LINE_PITCH;
    case "feed":
      return op.lines * LINE_PITCH;
  }
}

/** The top of each op, in dots, when the first one starts at `startY`. */
export function measureOps(ops: Op[], startY: number): { op: Op; y: number }[] {
  let y = startY;
  return ops.map((op) => {
    const at = { op, y };
    y += opHeight(op);
    return at;
  });
}

export function opsHeight(ops: Op[]): number {
  return ops.reduce((sum, op) => sum + opHeight(op), 0);
}
