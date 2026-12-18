import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ActionEvent } from "@openuidev/lang-core";
import { STANDUP_PROGRAM } from "./demo";
import { emulate } from "./emulator";
import { bitmapToPng, encodeGray, readImage } from "./image";
import { paperFor } from "./paper";
import { fillForm, simulatePhoto, type Answers } from "./photo";
import { createReceiptPrinter, programDigest, type Manifest, type Point, type Receipt } from "./printer";
import { applyReadback, readBack, type Reading } from "./readback";
import { assertPort, parseTcpTarget, sendTcp } from "./transport/tcp";

/** How much program text one simulated stream chunk carries. */
export const STREAM_CHUNK = 24;

export interface PrintArgs {
  /** Path to an OpenUI Lang program. */
  file: string;
  /** Output path without extension: writes .bin, .png and .manifest.json. */
  out: string;
  /** Feed the program in small chunks, as a model would stream it. */
  stream?: boolean;
  paper?: string;
  /** host or host:port of a network printer. */
  tcp?: string;
}

export interface PrintResult {
  receipt: Receipt;
  files: string[];
  log: string[];
}

function writeOut(path: string, data: Uint8Array | string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  return path;
}

/** Print a program: stream it through the receipt printer, then save the bytes, preview and manifest. */
export async function printCommand(args: PrintArgs): Promise<PrintResult> {
  const paper = paperFor(args.paper ?? "80");
  // Check the printer address before writing anything, so a typo fails fast.
  const target = args.tcp ? parseTcpTarget(args.tcp) : null;
  if (target) assertPort(target.port);
  const text = readFileSync(args.file, "utf8");
  const log: string[] = [];
  const printer = createReceiptPrinter({ paper });
  const chunkSize = args.stream ? STREAM_CHUNK : text.length || 1;
  for (let at = 0; at < text.length; at += chunkSize) {
    for (const block of printer.push(text.slice(at, at + chunkSize))) {
      log.push(`printed ${block.id} at ${Math.min(at + chunkSize, text.length)}/${text.length} chars`);
    }
  }
  const receipt = printer.end();
  for (const block of receipt.blocks.filter((b) => b.when !== "stream")) log.push(`printed ${block.id} (${block.when})`);
  for (const id of receipt.amended) log.push(`amended ${id}: its statement changed after it was printed`);

  const preview = emulate(receipt.bytes, { paper });
  const files = [
    writeOut(`${args.out}.bin`, receipt.bytes),
    writeOut(`${args.out}.png`, bitmapToPng(preview.bitmap)),
    writeOut(`${args.out}.manifest.json`, JSON.stringify(receipt.manifest, null, 2)),
  ];
  if (target) {
    await sendTcp(receipt.bytes, target);
    log.push(`sent ${receipt.bytes.length} bytes to ${target.host}:${target.port}`);
  }
  return { receipt, files, log };
}

export interface ReadbackArgs {
  photo: string;
  manifest: string;
}

export interface ReadbackCommandResult {
  digest: string;
  readings: Omit<Reading, "crop">[];
  events: ActionEvent[];
  state: Record<string, unknown>;
  errors: string[];
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPoint = (v: unknown): boolean => !!v && isNum((v as Point).x) && isNum((v as Point).y);

/**
 * Parse and check a manifest file. The digest must match the program, so a manifest edited to run
 * different program text no longer matches the QR code printed on the receipt.
 */
export function parseManifest(text: string, source: string): Manifest {
  const notManifest = (why: string) => new Error(`${source} is not an Inkback manifest (${why}).`);
  let m: Partial<Manifest> | null;
  try {
    m = JSON.parse(text);
  } catch {
    throw notManifest("not JSON");
  }
  if (!m || typeof m !== "object" || m.format !== "inkback/1") throw notManifest("wrong format");
  if (typeof m.program !== "string" || typeof m.digest !== "string") throw notManifest("no program or digest");
  if (!isNum(m.widthDots) || !isNum(m.heightDots)) throw notManifest("no paper size");
  const marks = m.marks;
  if (!marks || ![marks.tl, marks.tr, marks.bl, marks.br].every(isPoint)) throw notManifest("no corner marks");
  if (!m.qr || !isPoint(m.qr) || !isNum(m.qr.w) || !isNum(m.qr.h)) throw notManifest("no QR position");
  if (!Array.isArray(m.fields)) throw notManifest("no fields");
  if (programDigest(m.program) !== m.digest) {
    throw new Error(`${source}: the program does not match its digest ${m.digest}; the manifest was changed.`);
  }
  return m as Manifest;
}

/** Read a photo of a filled receipt and run its interactions. Write-in text needs a reader, so it is reported. */
export async function readbackCommand(args: ReadbackArgs): Promise<ReadbackCommandResult> {
  const manifest = parseManifest(readFileSync(args.manifest, "utf8"), args.manifest);
  const photo = readImage(readFileSync(args.photo));
  const result = await readBack(photo, manifest, {});
  const applied = await applyReadback(manifest, result.interactions);
  return {
    digest: result.digest,
    readings: result.readings.map(({ crop: _crop, ...rest }) => rest),
    ...applied,
  };
}

export interface DemoResult {
  files: string[];
  log: string[];
  readings: Omit<Reading, "crop">[];
  events: ActionEvent[];
  state: Record<string, unknown>;
}

/** What the demo "person" writes on the receipt. */
const DEMO_ANSWERS: Answers = { select: { mood: "slow" }, digits: { hours: "07" }, write: ["blockers"], tick: ["approve"] };
/** How the demo's simulated phone photo is taken. */
export const DEMO_PHOTO = { seed: 7, tiltDegrees: 4, perspective: 0.06 } as const;
/** Stands in for a handwriting reader in the demo; a real one would read the crop. */
const DEMO_BLOCKERS_TEXT = "Waiting on the API key";

/** The whole loop on made-up data: stream-print, fill in, photograph, read back, fire the action. */
export async function runDemo(args: { out: string }): Promise<DemoResult> {
  const programFile = writeOut(join(args.out, "standup.oui"), STANDUP_PROGRAM);
  const printed = await printCommand({ file: programFile, out: join(args.out, "receipt"), stream: true });
  const paper = emulate(printed.receipt.bytes, { paper: paperFor("80") }).bitmap;
  const filled = fillForm(paper, printed.receipt.manifest, DEMO_ANSWERS);
  const photo = simulatePhoto(filled, DEMO_PHOTO);
  const files = [
    programFile,
    ...printed.files,
    writeOut(join(args.out, "filled.png"), bitmapToPng(filled)),
    writeOut(join(args.out, "photo.jpg"), encodeGray(photo, "jpeg")),
  ];
  const result = await readBack(photo, printed.receipt.manifest, { readText: async () => DEMO_BLOCKERS_TEXT });
  const applied = await applyReadback(printed.receipt.manifest, result.interactions);
  if (applied.errors.length) throw new Error(`Read-back replay failed: ${applied.errors.join("; ")}`);
  return {
    files,
    log: printed.log,
    readings: result.readings.map(({ crop: _crop, ...rest }) => rest),
    events: applied.events,
    state: applied.state,
  };
}
