import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import type { Bitmap } from "./bitmap";

/** An 8-bit grayscale image: 0 is black, 255 is white. */
export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export const PAPER_WHITE = 250;
export const INK_BLACK = 20;

export function bitmapToGray(bitmap: Bitmap): GrayImage {
  const data = new Uint8Array(bitmap.width * bitmap.height);
  for (let i = 0; i < data.length; i++) data[i] = bitmap.bits[i] ? INK_BLACK : PAPER_WHITE;
  return { width: bitmap.width, height: bitmap.height, data };
}

/** The preview PNG: the paper as the printer would print it, one image pixel per dot. */
export function bitmapToPng(bitmap: Bitmap): Buffer {
  return encodeGray(bitmapToGray(bitmap), "png");
}

export function encodeGray(img: GrayImage, format: "png" | "jpeg"): Buffer {
  const rgba = Buffer.alloc(img.width * img.height * 4);
  for (let i = 0; i < img.data.length; i++) {
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = img.data[i];
    rgba[i * 4 + 3] = 255;
  }
  if (format === "jpeg") return Buffer.from(jpeg.encode({ data: rgba, width: img.width, height: img.height }, 90).data);
  const png = new PNG({ width: img.width, height: img.height });
  rgba.copy(png.data);
  return PNG.sync.write(png);
}

/** Read a PNG or JPEG photo into grayscale. */
export function readImage(bytes: Uint8Array): GrayImage {
  const buf = Buffer.from(bytes);
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  if (!isPng && !isJpeg) throw new Error("Photo must be a PNG or JPEG file");
  const decoded = isPng
    ? PNG.sync.read(buf)
    : jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 512, maxResolutionInMP: 100 });
  const { width, height, data } = decoded;
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++)
    gray[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
  return { width, height, data: gray };
}
