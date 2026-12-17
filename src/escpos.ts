import ReceiptPrinterEncoder from "@point-of-sale/receipt-printer-encoder";
import type { Bitmap } from "./bitmap";
import { LINE_PITCH, type Op } from "./ops";
import type { Paper } from "./paper";

export interface EncodeOptions {
  paper: Paper;
  /** Start of a receipt: ESC @ and the fixed line pitch. */
  init?: boolean;
  /** End of a receipt: feed and cut. */
  cut?: boolean;
}

/** Feed lines before the cut, so the last line clears the cutter. */
export const FEED_BEFORE_CUT = 4;

/** The encoder reads images as RGBA pixels: ink is black, paper is white. */
function toImageData(bitmap: Bitmap) {
  const data = new Uint8ClampedArray(bitmap.width * bitmap.height * 4);
  for (let i = 0; i < bitmap.bits.length; i++) {
    const v = bitmap.bits[i] ? 0 : 255;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width: bitmap.width, height: bitmap.height, data };
}

/**
 * Turn layout ops into ESC/POS bytes. Each call makes a self-contained chunk; a receipt is the
 * chunks of its blocks in order, the first with `init` and the last with `cut`.
 */
export function encodeOps(ops: Op[], options: EncodeOptions): Uint8Array {
  const { paper } = options;
  const encoder = new ReceiptPrinterEncoder({
    language: "esc-pos",
    columns: paper.columns,
    imageMode: "raster",
    feedBeforeCut: FEED_BEFORE_CUT,
  });
  if (options.init) encoder.initialize().raw([0x1b, 0x33, LINE_PITCH]);
  encoder.codepage("cp437");

  for (const op of ops) {
    switch (op.kind) {
      case "text": {
        const s = op.style ?? {};
        const size = s.size ?? 1;
        const text = op.text.slice(0, Math.floor(paper.columns / size));
        encoder
          .align(s.align ?? "left")
          .bold(s.bold ?? false)
          .underline(s.underline ?? false)
          .invert(s.invert ?? false)
          .size(size, size)
          .line(text)
          .size(1, 1)
          .invert(false)
          .underline(false)
          .bold(false)
          .align("left");
        break;
      }
      case "rule":
        encoder.rule({ style: op.double ? "double" : "single", width: paper.columns });
        break;
      case "image": {
        if (op.bitmap.width !== paper.widthDots || op.bitmap.height % 8 !== 0)
          throw new Error(
            `image must be ${paper.widthDots} dots wide and a multiple of 8 high, got ${op.bitmap.width}x${op.bitmap.height}`,
          );
        encoder.image(toImageData(op.bitmap) as never, op.bitmap.width, op.bitmap.height, "threshold");
        break;
      }
      case "feed":
        encoder.newline(op.lines);
        break;
    }
  }
  if (options.cut) encoder.cut();
  return encoder.encode();
}
