import { createHash } from "node:crypto";
import { isElementNode, type ElementNode, type Library } from "@openuidev/lang-core";
import type { Rect } from "./bitmap";
import { emulate } from "./emulator";
import { encodeOps } from "./escpos";
import { blockChildren, blockId, layoutBlock } from "./layout";
import { inkbackLibrary } from "./library";
import { measureOps, opsHeight, type FieldMark, type Op } from "./ops";
import { PAPER_80, type Paper } from "./paper";
import { createInkbackSession } from "./session";
import { statementStatus } from "./statements";
import { MARK_SIZE, cornerMarks, qrBlock } from "./widgets";

export interface PrinterOptions {
  library?: Library<any, any>;
  paper?: Paper;
  /** Called with each chunk of ESC/POS bytes as soon as it is printed. */
  onBytes?: (bytes: Uint8Array) => void;
}

export interface PrintedBlock {
  id: string;
  /** Top of the block on the paper, in dots. */
  y: number;
  height: number;
  /** "stream": printed while the program streamed; "end": at the end; "amend": reprinted. */
  when: "stream" | "end" | "amend";
}

export interface Point {
  x: number;
  y: number;
}

/** Everything the read-back needs to find and read the fields of a printed receipt. */
export interface Manifest {
  format: "inkback/1";
  /** First 12 hex digits of the SHA-256 of the program; the QR code carries it. */
  digest: string;
  paper: Paper["name"];
  widthDots: number;
  heightDots: number;
  /** Centres of the four corner marks. */
  marks: { tl: Point; tr: Point; bl: Point; br: Point };
  /** The strip that holds the QR code. */
  qr: Rect;
  /** Fillable fields in paper dots, latest print of each block only. */
  fields: FieldMark[];
  /** The program text, so the read-back can run its actions. */
  program: string;
}

export interface Receipt {
  bytes: Uint8Array;
  manifest: Manifest;
  blocks: PrintedBlock[];
  /** Blocks reprinted because their statement changed after they were printed. */
  amended: string[];
}

export interface ReceiptPrinter {
  /** Add streamed program text. Returns the blocks this chunk let the printer print. */
  push(chunk: string): PrintedBlock[];
  /** The stream ended: print the rest, any amendments and the footer, then cut. */
  end(): Receipt;
}

const sha = (algo: string, data: string | Uint8Array) => createHash(algo).update(data).digest("hex");

/** The receipt's id: the first 12 hex digits of the SHA-256 of the program. The QR code carries it. */
export const programDigest = (program: string): string => sha("sha256", program).slice(0, 12);

/** True when the parser has not received every token of some node in the subtree. */
function hasPartial(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasPartial);
  if (!isElementNode(value)) return false;
  return value.partial || Object.values(value.props).some(hasPartial);
}

function childId(child: unknown, index: number): string {
  return isElementNode(child) ? blockId(child) : `#${index}`;
}

/**
 * A streaming receipt printer. Paper cannot be erased, so it prints a block of the root only when
 * the block's statement and everything it references have fully arrived, and only after every
 * block above it. If a printed statement is redefined later, the end of the receipt carries an
 * amendment instead of pretending the paper changed.
 */
export function createReceiptPrinter(options: PrinterOptions): ReceiptPrinter {
  const paper = options.paper ?? PAPER_80;
  const library = options.library ?? inkbackLibrary;
  const session = createInkbackSession({ library });
  const parts: Uint8Array[] = [];
  const blocks: PrintedBlock[] = [];
  const printed = new Map<string, { fingerprint: string; fields: FieldMark[] }>();
  const amended: string[] = [];
  let text = "";
  let y = 0;
  let topMarksY = -1;

  function emit(ops: Op[], encode: { init?: boolean; cut?: boolean }): FieldMark[] {
    const bytes = encodeOps(ops, { paper, ...encode });
    parts.push(bytes);
    options.onBytes?.(bytes);
    const fields = measureOps(ops, y).flatMap(({ op, y: top }) =>
      op.kind === "image" ? (op.fields ?? []).map((f) => shiftField(f, top)) : [],
    );
    y += opsHeight(ops);
    return fields;
  }

  function start(): void {
    if (topMarksY >= 0) return;
    topMarksY = y;
    emit([{ kind: "image", bitmap: cornerMarks(paper).bitmap }], { init: true });
  }

  const layout = (child: unknown) => layoutBlock(child, { paper, view: session.view() });
  const fingerprint = (ops: Op[]) => sha("sha1", encodeOps(ops, { paper }));

  function printBlock(id: string, ops: Op[], when: PrintedBlock["when"]): PrintedBlock {
    const top = y;
    const fields = emit(ops, {});
    const block = { id, y: top, height: y - top, when };
    blocks.push(block);
    printed.set(id, { fingerprint: fingerprint(when === "amend" ? ops.slice(1) : ops), fields });
    return block;
  }

  /** Print, in order, every block that is ready; stop at the first one that is not. */
  function printReady(streaming: boolean): PrintedBlock[] {
    const root = session.update(text, streaming).root;
    if (!root) return [];
    start();
    const status = statementStatus(text, { streaming });
    const rootId = root.statementId ?? "root";
    // lang-core drops a reference that is not defined yet, so the tree alone cannot show a gap
    // above a block. The root statement's own reference order can.
    const order = status.references(rootId);
    const above = (id: string) => order.slice(0, Math.max(0, order.indexOf(id)));
    const ready = (child: unknown): boolean => {
      if (!streaming) return true;
      if (hasPartial(child)) return false;
      const own = isElementNode(child) ? child.statementId : undefined;
      if (!own || !order.includes(own)) return status.isResolved(rootId);
      return status.isResolved(own) && above(own).every((r) => status.isResolved(r));
    };
    const out: PrintedBlock[] = [];
    const children = blockChildren(root);
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const id = childId(child, i);
      if (printed.has(id)) continue;
      if (!ready(child)) break;
      out.push(printBlock(id, layout(child), streaming ? "stream" : "end"));
    }
    return out;
  }

  /** Reprint blocks whose statement changed after they went to paper. */
  function amend(root: ElementNode | null): void {
    const finals = new Map(blockChildren(root).map((c, i) => [childId(c, i), c] as const));
    for (const [id, record] of [...printed]) {
      const node = finals.get(id);
      const ops = node === undefined ? [] : layout(node);
      if (node !== undefined && fingerprint(ops) === record.fingerprint) continue;
      amended.push(id);
      const notice = node === undefined ? `REMOVED ${id} - ignore the block above` : `AMENDED ${id} - replaces the block above`;
      printBlock(id, [{ kind: "text", text: notice.slice(0, paper.columns), style: { invert: true } }, ...ops], "amend");
    }
  }

  return {
    push(chunk) {
      text += chunk;
      return printReady(true);
    },
    end() {
      printReady(false);
      start();
      amend(session.tree()?.root ?? null);
      const digest = programDigest(text);
      const qr = qrBlock(paper, `inkback:1:${digest}`).bitmap;
      const footer: Op[] = [
        { kind: "rule" },
        { kind: "image", bitmap: qr },
        { kind: "text", text: `inkback:1:${digest}`, style: { align: "center" } },
      ];
      const qrTop = measureOps(footer, y)[1].y;
      emit(footer, {});
      const bottomMarksY = y;
      emit([{ kind: "image", bitmap: cornerMarks(paper).bitmap }], { cut: true });
      session.unmount();

      const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) (bytes.set(p, at), (at += p.length));
      const half = MARK_SIZE / 2;
      const right = paper.widthDots - half;
      const manifest: Manifest = {
        format: "inkback/1",
        digest,
        paper: paper.name,
        widthDots: paper.widthDots,
        heightDots: emulate(bytes, { paper }).bitmap.height,
        marks: {
          tl: { x: half, y: topMarksY + half },
          tr: { x: right, y: topMarksY + half },
          bl: { x: half, y: bottomMarksY + half },
          br: { x: right, y: bottomMarksY + half },
        },
        qr: { x: 0, y: qrTop, w: paper.widthDots, h: qr.height },
        fields: [...printed.values()].flatMap((r) => r.fields),
        program: text,
      };
      return { bytes, manifest, blocks, amended };
    },
  };
}

function shiftField(f: FieldMark, dy: number): FieldMark {
  const move = <T extends { y: number }>(r: T): T => ({ ...r, y: r.y + dy });
  return {
    ...f,
    box: move(f.box),
    options: f.options?.map((o) => ({ ...o, box: move(o.box) })),
    digits: f.digits?.map((row) => row.map((d) => ({ ...d, box: move(d.box) }))),
  };
}

/** Print a whole program at once. Gives the same bytes as streaming it in any chunks. */
export function printProgram(text: string, options: PrinterOptions): Receipt {
  const printer = createReceiptPrinter(options);
  printer.push(text);
  return printer.end();
}
