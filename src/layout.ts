import { isElementNode, isReactiveAssign, type ElementNode } from "@openuidev/lang-core";
import type { RendererView } from "@openuidev/lang-core/runtime";
import type { Bitmap } from "./bitmap";
import { toPrintable } from "./font";
import type { FieldMark, Op, TextStyle } from "./ops";
import type { Paper } from "./paper";
import {
  barChart,
  buttonRow,
  digitsGrid,
  formatNumber,
  inputBox,
  selectBubbles,
} from "./widgets";

/**
 * The layout pass: an evaluated OpenUI tree in, printing ops out. Text stays ESC/POS text; the
 * parts a pen fills in (tick boxes, write-in boxes, bubbles) and charts become raster images whose
 * geometry is recorded as field marks for the read-back.
 */
export interface LayoutContext {
  paper: Paper;
  /** The runtime view, for current state and form values. Null prints props as they are. */
  view: RendererView | null;
  formName?: string;
}

type Props = Record<string, unknown>;

/** The component's stable id on paper: its statement name, else its component id. */
export function blockId(node: ElementNode): string {
  return node.statementId ?? node.componentId ?? node.typeName;
}

/** The blocks a receipt prints one by one: the root's children for a column Stack, else the root. */
export function blockChildren(root: ElementNode | null): unknown[] {
  if (!root) return [];
  const p = root.props as Props;
  if (root.typeName === "Stack" && p.direction !== "row" && Array.isArray(p.children)) return p.children;
  return [root];
}

/** Greedy word wrap to `width` characters; words longer than a line are split. */
export function wrap(text: string, width: number): string[] {
  const words = toPrintable(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (let word of words) {
    while (word.length > width) {
      if (line) (lines.push(line), (line = ""));
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!word) continue;
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += " " + word;
    else (lines.push(line), (line = word));
  }
  if (line) lines.push(line);
  return lines;
}

const textOps = (text: string, width: number, style?: TextStyle): Op[] =>
  wrap(text, width).map((t) => ({ kind: "text", text: t, style }));

const str = (v: unknown): string => (typeof v === "number" ? formatNumber(v) : v == null ? "" : String(v));
const fitCell = (s: string, w: number) => (s.length <= w ? s : s.slice(0, Math.max(0, w - 1)) + "~");

/** The value a field shows now: a bound $variable, else the form's value, else the prop. */
function fieldValue(p: Props, ctx: LayoutContext): string {
  const { view } = ctx;
  if (isReactiveAssign(p.value)) return str(view?.store.get(p.value.target));
  const fromForm = view?.getFieldValue(ctx.formName, String(p.name ?? ""));
  if (fromForm && typeof fromForm === "object" && "value" in (fromForm as Props))
    return str((fromForm as Props).value);
  if (fromForm != null && typeof fromForm !== "object") return str(fromForm);
  return typeof p.value === "string" ? p.value : "";
}

/** One image op holding a single field mark. */
function fieldImage(bitmap: Bitmap, mark: FieldMark): Op {
  return { kind: "image", bitmap, fields: [mark] };
}

function table(columns: unknown[], ctx: LayoutContext): Op[] {
  const cols = columns.filter(isElementNode).map((c) => ({
    label: toPrintable(str((c.props as Props).label)),
    cells: (((c.props as Props).data as unknown[]) ?? []).map((v) => ({
      text: toPrintable(str(v)),
      numeric: typeof v === "number",
    })),
  }));
  if (!cols.length) return [];
  const C = ctx.paper.columns;
  const available = C - (cols.length - 1);
  const want = cols.map((c) => Math.max(3, c.label.length, ...c.cells.map((x) => x.text.length)));
  const total = want.reduce((a, b) => a + b, 0);
  const widths =
    total <= available ? want : want.map((w) => Math.max(3, Math.floor((w / total) * available)));
  const rows = Math.max(...cols.map((c) => c.cells.length));
  const line = (cells: { text: string; numeric?: boolean }[]) =>
    cells
      .map((cell, i) => {
        const t = fitCell(cell.text, widths[i]);
        return cell.numeric ? t.padStart(widths[i]) : t.padEnd(widths[i]);
      })
      .join(" ")
      .slice(0, C)
      .trimEnd();
  const ops: Op[] = [
    { kind: "text", text: line(cols.map((c) => ({ text: c.label }))), style: { bold: true } },
    { kind: "rule" },
  ];
  for (let r = 0; r < rows; r++)
    ops.push({ kind: "text", text: line(cols.map((c) => c.cells[r] ?? { text: "" })) });
  return ops;
}

const INLINE = new Set(["Text", "Tag", "Metric"]);

function inlineText(node: ElementNode): string {
  const p = node.props as Props;
  if (node.typeName === "Metric") return `${str(p.label)}: ${str(p.value)}`;
  if (node.typeName === "Tag") return `[${str(p.text)}]`;
  return str(p.text);
}

function layoutElement(node: ElementNode, ctx: LayoutContext): Op[] {
  const p = node.props as Props;
  const { paper } = ctx;
  const C = paper.columns;
  const id = blockId(node);
  switch (node.typeName) {
    case "Stack": {
      const kids = Array.isArray(p.children) ? p.children : [];
      if (p.direction === "row" && kids.length > 1 && kids.every((k) => isElementNode(k) && INLINE.has(k.typeName))) {
        const w = Math.floor((C - (kids.length - 1)) / kids.length);
        const text = kids.map((k) => fitCell(toPrintable(inlineText(k as ElementNode)), w).padEnd(w)).join(" ");
        return [{ kind: "text", text: text.trimEnd() }];
      }
      return kids.flatMap((k) => layoutValue(k, ctx));
    }
    case "Card":
      return [
        { kind: "rule" },
        ...textOps(str(p.title), C, { bold: true }),
        ...layoutValue(p.children, ctx),
      ];
    case "Text":
      return p.variant === "heading"
        ? textOps(str(p.text), Math.floor(C / 2), { size: 2, bold: true })
        : textOps(str(p.text), C);
    case "Tag": {
      const t = toPrintable(str(p.text));
      if (p.color === "red") return [{ kind: "text", text: ` ${fitCell(t, C - 2)} `, style: { invert: true } }];
      if (p.color === "green") return [{ kind: "text", text: `[${fitCell(t, C - 2)}]`, style: { bold: true } }];
      return [{ kind: "text", text: `[${fitCell(t, C - 2)}]` }];
    }
    case "Metric": {
      const value = toPrintable(str(p.value));
      const label = fitCell(toPrintable(str(p.label)), Math.max(1, C - value.length - 2));
      return [{ kind: "text", text: `${label} ${".".repeat(Math.max(1, C - label.length - value.length - 2))} ${value}`.slice(0, C) }];
    }
    case "Button": {
      const w = buttonRow(paper, str(p.label), p.variant === "primary");
      return [fieldImage(w.bitmap, { id, kind: "button", label: str(p.label), formName: ctx.formName, box: w.box })];
    }
    case "Form":
      return layoutValue(p.children, { ...ctx, formName: str(p.name) });
    case "Input": {
      const caption = str(p.placeholder) || str(p.name);
      const w = inputBox(paper, caption, fieldValue(p, ctx));
      return [fieldImage(w.bitmap, { id, kind: "input", name: str(p.name), formName: ctx.formName, label: caption, box: w.box })];
    }
    case "Select": {
      const items = (Array.isArray(p.items) ? p.items : []).filter(isElementNode).map((it) => ({
        value: str((it.props as Props).value),
        label: str((it.props as Props).label),
      }));
      const w = selectBubbles(paper, items, fieldValue(p, ctx) || undefined);
      const first = w.options[0]?.box ?? { x: 0, y: 0, w: 0, h: 0, ink: 0 };
      return [
        ...textOps(str(p.name), C, { bold: true }),
        { kind: "image", bitmap: w.bitmap, fields: [{ id, kind: "select", name: str(p.name), formName: ctx.formName, label: str(p.name), box: first, options: w.options }] },
      ];
    }
    case "SelectItem":
      return textOps(`( ) ${str(p.label)}`, C);
    case "Table":
      return table(Array.isArray(p.columns) ? p.columns : [], ctx);
    case "Col":
      return [...textOps(str(p.label), C, { bold: true }), ...(((p.data as unknown[]) ?? []).flatMap((v) => textOps(str(v), C)))];
    case "Digits": {
      const count = Math.min(6, Math.max(1, Math.floor(Number(p.count ?? 2)) || 2));
      const w = digitsGrid(paper, count, fieldValue(p, ctx));
      return [
        ...textOps(str(p.label), C, { bold: true }),
        { kind: "image", bitmap: w.bitmap, fields: [{ id, kind: "digits", name: str(p.name), formName: ctx.formName, label: str(p.label), box: w.digits[0][0].box, digits: w.digits }] },
      ];
    }
    case "BarChart": {
      const labels = (Array.isArray(p.labels) ? p.labels : []).map(str);
      const values = (Array.isArray(p.values) ? p.values : []).map(Number);
      return [...textOps(str(p.title), C, { bold: true }), { kind: "image", bitmap: barChart(paper, labels, values).bitmap }];
    }
    case "Divider":
      return [{ kind: "rule" }];
    default:
      // A component Inkback does not know: print whatever its props hold, as react-lang's test
      // renderer does, so nothing silently disappears.
      return Object.values(p).flatMap((v) => layoutValue(v, ctx));
  }
}

/** Lay out any evaluated value: a component, a list, or plain data. */
export function layoutValue(value: unknown, ctx: LayoutContext): Op[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((v) => layoutValue(v, ctx));
  if (isElementNode(value)) return layoutElement(value, ctx);
  if (typeof value === "object") return [];
  return textOps(str(value), ctx.paper.columns);
}

/** Lay out one printable block (usually one child of the root). */
export function layoutBlock(value: unknown, ctx: LayoutContext): Op[] {
  return layoutValue(value, ctx);
}
