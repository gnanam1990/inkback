import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";
import { DEMO_PHOTO, runDemo, STREAM_CHUNK } from "../commands";
import { STANDUP_PROGRAM } from "../demo";
import { emulate } from "../emulator";
import { readImage, type GrayImage } from "../image";
import { PAPER_80 } from "../paper";
import { captureStream, printLogLines, stackSlices } from "./capture";
import { coverageRows, readConformance } from "./coverage";
import { renderPage, type PageModel } from "./page";

/** The photo is shown at half size; the read-back always uses the full-size photo. */
const PHOTO_SCALE = 2;
const PHOTO_QUALITY = 72;
/** Files the page reads, resolved from the package root so `inkback view` works from any directory. */
const fromRoot = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const EXAMPLE = "examples/standup.oui";
const CONFORMANCE_REPORT = "docs/conformance-report.json";

export interface ViewArgs {
  /** Directory for index.html and the demo run behind it. */
  out: string;
  /** A `pnpm conformance --report` file. */
  conformanceReport?: string;
}

export interface ViewResult {
  file: string;
  model: PageModel;
}

/** Average each `scale` x `scale` block of a grayscale image. */
function shrink(img: GrayImage, scale: number): GrayImage {
  const width = Math.floor(img.width / scale);
  const height = Math.floor(img.height / scale);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) sum += img.data[(y * scale + dy) * img.width + x * scale + dx];
      data[y * width + x] = Math.round(sum / (scale * scale));
    }
  return { width, height, data };
}

function toJpeg(img: GrayImage, quality: number): Uint8Array {
  const rgba = Buffer.alloc(img.width * img.height * 4);
  for (let i = 0; i < img.data.length; i++) {
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = img.data[i];
    rgba[i * 4 + 3] = 255;
  }
  return jpeg.encode({ data: rgba, width: img.width, height: img.height }, quality).data;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
}

/**
 * Run `pnpm demo` into `<out>/demo`, record the same stream step by step, and write
 * `<out>/index.html`. It refuses to write a page whose stream does not match the demo run's bytes
 * and print log, so the viewer cannot drift from what the demo printed.
 */
export async function generateView(args: ViewArgs): Promise<ViewResult> {
  const demoDir = join(args.out, "demo");
  const demo = await runDemo({ out: demoDir });
  const capture = captureStream(STANDUP_PROGRAM, { chunkSize: STREAM_CHUNK, paper: PAPER_80 });
  if (!sameBytes(capture.receipt.bytes, readFileSync(join(demoDir, "receipt.bin"))))
    throw new Error("The viewer's stream printed different bytes from the demo run.");
  if (printLogLines(capture).join("\n") !== demo.log.join("\n"))
    throw new Error("The viewer's print log differs from the demo run's log.");
  const full = emulate(capture.receipt.bytes, { paper: PAPER_80 }).bitmap;
  if (!sameBytes(stackSlices(capture.slices, full.width).bits, full.bits))
    throw new Error("The viewer's receipt slices do not stack up to the emulated receipt.");
  const example = fromRoot(EXAMPLE);

  const photo = shrink(readImage(readFileSync(join(demoDir, "photo.jpg"))), PHOTO_SCALE);
  const standIn: Record<string, true> = {};
  for (const r of demo.readings) if (r.kind === "input" && r.status === "read") standIn[r.id] = true;

  const model: PageModel = {
    // The demo streams STANDUP_PROGRAM; name the example file only while it holds the same text.
    sourceName: existsSync(example) && readFileSync(example, "utf8") === STANDUP_PROGRAM ? EXAMPLE : "src/demo.ts",
    capture,
    readback: {
      photo: {
        mime: "image/jpeg",
        bytes: toJpeg(photo, PHOTO_QUALITY),
        width: photo.width,
        height: photo.height,
        tiltDegrees: DEMO_PHOTO.tiltDegrees,
      },
      readings: demo.readings,
      events: demo.events,
      standIn,
    },
    coverage: coverageRows(),
    conformance: readConformance(args.conformanceReport ?? fromRoot(CONFORMANCE_REPORT)),
  };
  mkdirSync(args.out, { recursive: true });
  const file = join(args.out, "index.html");
  writeFileSync(file, renderPage(model));
  return { file, model };
}

/** Serve the page on 127.0.0.1 only. Only "/" and "/index.html" exist; nothing else is read. */
export function serveView(file: string, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    if (path !== "/" && path !== "/index.html") {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }
    let body: Buffer;
    try {
      body = readFileSync(file);
    } catch {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end("The page has not been generated.");
      return;
    }
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
