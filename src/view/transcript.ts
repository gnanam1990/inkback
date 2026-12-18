import { isElementNode } from "@openuidev/lang-core";
import { blockChildren, blockId, layoutBlock } from "../layout";
import { inkbackLibrary } from "../library";
import type { FieldMark, Op } from "../ops";
import type { Paper } from "../paper";
import { createInkbackSession } from "../session";

/**
 * A plain-text transcript of what each block prints, for the receipt images' alt text. It runs the
 * same layout pass the printer uses on the finished program, so it says what is on the paper.
 */
function fieldText(f: FieldMark): string {
  switch (f.kind) {
    case "button":
      return `tick box "${f.label}"`;
    case "input":
      return `write-in box "${f.label}"`;
    case "select":
      return `fill one bubble for ${f.label}: ${(f.options ?? []).map((o) => o.value).join(", ")}`;
    case "digits":
      return `${f.digits?.length ?? 0} rows of 0-9 bubbles`;
  }
}

function opsText(ops: Op[]): string {
  const parts: string[] = [];
  for (const op of ops) {
    if (op.kind === "text") parts.push(op.text.replace(/\s+/g, " ").trim());
    else if (op.kind === "image") parts.push(op.fields?.length ? op.fields.map(fieldText).join("; ") : "a bar chart image");
  }
  return parts.filter(Boolean).join("; ");
}

/** Block id to transcript, for the blocks of the finished program. */
export function blockTranscripts(source: string, paper: Paper): Map<string, string> {
  const session = createInkbackSession({ library: inkbackLibrary });
  const out = new Map<string, string>();
  try {
    const root = session.update(source, false).root ?? null;
    blockChildren(root).forEach((child, i) => {
      const id = isElementNode(child) ? blockId(child) : `#${i}`;
      out.set(id, opsText(layoutBlock(child, { paper, view: session.view() })));
    });
  } finally {
    session.unmount();
  }
  return out;
}
