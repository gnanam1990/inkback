import { isElementNode, type ElementNode } from "@openuidev/lang-core";
import { blockChildren, blockId, layoutBlock } from "../layout";
import { inkbackLibrary } from "../library";
import type { FieldMark, Op } from "../ops";
import type { Paper } from "../paper";
import { createInkbackSession } from "../session";

/** What the block's own nodes say that the field marks do not: option labels and chart data. */
interface BlockFacts {
  optionLabels: Map<string, string>;
  charts: string[];
}

function collectFacts(value: unknown, facts: BlockFacts): void {
  if (Array.isArray(value)) return value.forEach((v) => collectFacts(v, facts));
  if (!isElementNode(value)) return;
  const node = value as ElementNode;
  const p = node.props as Record<string, unknown>;
  if (node.typeName === "SelectItem") facts.optionLabels.set(String(p.value), String(p.label));
  if (node.typeName === "BarChart") {
    const labels = Array.isArray(p.labels) ? p.labels : [];
    const values = Array.isArray(p.values) ? p.values : [];
    facts.charts.push(`bar chart: ${labels.map((l, i) => `${l} ${values[i] ?? ""}`.trim()).join(", ")}`);
  }
  Object.values(p).forEach((v) => collectFacts(v, facts));
}

function fieldText(f: FieldMark, facts: BlockFacts): string {
  switch (f.kind) {
    case "button":
      return `tick box "${f.label}"`;
    case "input":
      return `write-in box "${f.label}"`;
    case "select":
      return `fill one bubble for ${f.label}: ${(f.options ?? []).map((o) => facts.optionLabels.get(o.value) ?? o.value).join(", ")}`;
    case "digits":
      return `${f.digits?.length ?? 0} rows of 0-9 bubbles`;
  }
}

function opsText(ops: Op[], facts: BlockFacts): string {
  const parts: string[] = [];
  const charts = [...facts.charts];
  for (const op of ops) {
    if (op.kind === "text") parts.push(op.text.replace(/\s+/g, " ").trim());
    else if (op.kind === "image")
      parts.push(op.fields?.length ? op.fields.map((f) => fieldText(f, facts)).join("; ") : (charts.shift() ?? "an image"));
  }
  return parts.filter(Boolean).join("; ");
}

/**
 * A plain-text transcript of what each block prints, for the receipt images' alt text. It runs the
 * same layout pass the printer uses on the finished program, so it says what is on the paper.
 * Returns block id to transcript, for the blocks of the finished program.
 */
export function blockTranscripts(source: string, paper: Paper): Map<string, string> {
  const session = createInkbackSession({ library: inkbackLibrary });
  const out = new Map<string, string>();
  try {
    const root = session.update(source, false).root ?? null;
    blockChildren(root).forEach((child, i) => {
      const id = isElementNode(child) ? blockId(child) : `#${i}`;
      const facts: BlockFacts = { optionLabels: new Map(), charts: [] };
      collectFacts(child, facts);
      out.set(id, opsText(layoutBlock(child, { paper, view: session.view() }), facts));
    });
  } finally {
    session.unmount();
  }
  return out;
}
