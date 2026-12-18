import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ActionEvent } from "@openuidev/lang-core";
import { bitmapToPng } from "../image";
import type { Reading } from "../readback";
import type { Slice, StreamCapture, StreamStep } from "./capture";
import type { CoverageRow, SuiteScore } from "./coverage";
import { blockTranscripts } from "./transcript";

/** Everything the viewer page shows. Built by generate.ts from a real `pnpm demo` run. */
export interface PageModel {
  /** Where the program came from, shown above the source. */
  sourceName: string;
  capture: StreamCapture;
  readback: {
    photo: { mime: "image/jpeg" | "image/png"; bytes: Uint8Array; width: number; height: number; tiltDegrees: number };
    readings: Omit<Reading, "crop">[];
    events: ActionEvent[];
    /** Field ids whose text came from the demo's stand-in reader, not from the photo. */
    standIn: Record<string, true>;
  };
  coverage: CoverageRow[];
  conformance: SuiteScore[];
}

// Browsers turn CRLF into LF before they hash an inline style or script for the CSP, so a CRLF
// checkout would make the hash miss and the page load unstyled. Hash what the browser sees.
const asset = (name: string) =>
  readFileSync(new URL(`./${name}`, import.meta.url), "utf8").replace(/\r\n?/g, "\n");

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escape text for HTML element content and quoted attribute values. */
export function esc(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (c) => ESCAPES[c] as string);
}

/** JSON that is safe inside a <script> element: no "<", and no line separators. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const sha256 = (s: string) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
const dataUri = (mime: string, bytes: Uint8Array) => `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;

const ICONS = {
  play: '<path d="M7 5v14l12-7z"/>',
  step: '<path d="M6 5v14l9-7zM17 5h2v14h-2z"/>',
  reset: '<path d="M12 5a7 7 0 1 1-6.6 4.7l1.9.6A5 5 0 1 0 12 7v3L7.5 6 12 2z"/>',
  check: '<path d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7z"/>',
  wait: '<path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12zm-1 2v5l4 2.4.9-1.5-2.9-1.7V8z"/>',
  amend: '<path d="M4 17.2V20h2.8l8.3-8.3-2.8-2.8zM19.7 7.3a1 1 0 0 0 0-1.4l-1.6-1.6a1 1 0 0 0-1.4 0l-1.3 1.3 2.8 2.8z"/>',
  scissors:
    '<path d="M9.6 8.1A3.5 3.5 0 1 0 8 9.9l2.3 2.1L8 14.1a3.5 3.5 0 1 0 1.6 1.8l2.4-2.2 7 6.3H22L9.6 8.1zM6 8a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm0 11a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM22 4h-3l-5.5 5 1.5 1.4z"/>',
} as const;

const icon = (name: keyof typeof ICONS) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

const BRAND =
  '<svg viewBox="0 0 28 28" aria-hidden="true" focusable="false"><path class="brand-paper" d="M6 2h16v22l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 24z"/><circle class="brand-dot" cx="19.5" cy="19" r="4.5"/></svg>';

/** Where each printed block shows up in the stream, for the log and the summary. */
interface LogEntry {
  id: string;
  step: StreamStep;
  when: "stream" | "end" | "amend";
}

function logEntries(capture: StreamCapture): LogEntry[] {
  return capture.steps.flatMap((step) => step.printed.map((b) => ({ id: b.id, step, when: b.when })));
}

/** Alt text: what the slice prints, from the same layout pass as the printer. */
function sliceAlt(slice: Slice, capture: StreamCapture, transcripts: Map<string, string>): string {
  const blocks = slice.blocks.map((id) => `Block ${id}: ${transcripts.get(id) || "no printable content"}.`).join(" ");
  if (capture.steps[slice.step].closed)
    return `${blocks} Then the QR code of the receipt id and the bottom corner marks; the paper is cut.`.trim();
  if (blocks) return blocks;
  return slice === capture.slices[0] ? "The top corner marks that the read-back aligns a photo with." : "Paper feed.";
}

function header(capture: StreamCapture, events: ActionEvent[]): string {
  const blocks = capture.receipt.blocks.filter((b) => b.when !== "amend").length;
  const fired = events.map((e) => e.type).join(", ") || "no event";
  return `<header class="band">
  <div class="wrap">
    <div class="band-top">
      <p class="brand">${BRAND}<span>Inkback</span></p>
      <p class="badge"><span class="sr-only">Mode: </span>Replay · recorded <code>pnpm demo</code> run, no model or printer</p>
    </div>
    <div class="hero">
      <h1>OpenUI Lang, printed on receipt paper one resolved block at a time.</h1>
      <div class="hero-text">
      <p class="hero-lede">Inkback is an OpenUI Lang renderer for ESC/POS thermal printers. Paper cannot be erased, so a block prints only when it and every statement it references have fully arrived. A pen and a phone photo then turn ticks and bubbles back into <code>$state</code>.</p>
      <ul class="figures" role="list" aria-label="This run in numbers">
        <li><strong>${capture.chunks}</strong> chunks of ${capture.chunkSize} chars</li>
        <li><strong>${blocks}</strong> blocks printed</li>
        <li><strong>${capture.receipt.amended.length}</strong> amended</li>
        <li><strong>${esc(fired)}</strong> fired by the ticked box</li>
      </ul>
      </div>
    </div>
  </div>
</header>`;
}

function controls(capture: StreamCapture): string {
  const last = capture.steps.length - 1;
  return `<div class="controls">
  <button type="button" class="btn btn-primary" id="play">${icon("play")}<span id="play-label">Replay</span></button>
  <button type="button" class="btn" id="step">${icon("step")}<span>Step</span></button>
  <button type="button" class="btn" id="reset">${icon("reset")}<span>Reset</span></button>
  <div class="scrub"><label for="pos">Stream position</label><input type="range" id="pos" min="0" max="${last}" step="1" value="${last}" aria-valuetext="Stream closed"></div>
  <p class="readout"><span class="live-dot" id="live-dot" hidden></span><span id="readout-text">Stream closed · receipt cut · blocks printed ${capture.receipt.blocks.filter((b) => b.when !== "amend").length} of ${capture.receipt.blocks.filter((b) => b.when !== "amend").length}</span></p>
  <p class="sr-only" id="announce" role="status"></p>
</div>`;
}

function sourcePane(sourceName: string, capture: StreamCapture): string {
  return `<section class="source" aria-labelledby="source-title">
  <h3 id="source-title">OpenUI Lang source</h3>
  <p class="muted"><code>${esc(sourceName)}</code>, fed ${capture.chunkSize} characters at a time. The newest chunk is highlighted; it is underlined when it let a block print.</p>
  <pre id="source" tabindex="0" role="region" aria-label="OpenUI Lang source received so far"><span id="src-done">${esc(capture.source)}</span><mark class="src-chunk" id="src-chunk"></mark><span class="src-wait" id="src-wait" hidden>Waiting for the first chunk...</span></pre>
</section>`;
}

function logItem(entry: LogEntry, capture: StreamCapture): string {
  const { step } = entry;
  const amend = entry.when === "amend";
  const meta = amend
    ? "Redefined after it was printed: reprinted at the end under an AMENDED banner"
    : step.closed
      ? "Printed when the stream closed: its last statement could still have grown until then"
      : `Printed at character ${step.end} of ${capture.source.length} (chunk ${step.index} of ${capture.chunks})`;
  const final = amend ? "amend" : "done";
  return `<li data-log-step="${step.index}" data-final-state="${final}" data-state="${final}">
    <span class="log-icon">${icon(amend ? "amend" : "check")}</span>
    <div><p class="log-title"><code>${esc(entry.id)}</code> <span class="log-state">${amend ? "Amended" : "Printed"}</span></p><p class="log-meta">${esc(meta)}</p></div>
  </li>`;
}

function logPanel(capture: StreamCapture): string {
  const entries = logEntries(capture);
  const amended = capture.receipt.amended;
  const note = amended.length
    ? `${amended.length} AMENDED banner${amended.length > 1 ? "s" : ""}: ${amended.map(esc).join(", ")}.`
    : "No AMENDED banners in this run: no printed statement was redefined later in the stream.";
  return `<section class="log-panel" aria-labelledby="log-title">
  <h3 id="log-title">Print log</h3>
  <ol class="log" role="list">${entries.map((e) => logItem(e, capture)).join("")}</ol>
  <p class="log-note">${note}</p>
</section>`;
}

function receiptPane(capture: StreamCapture): string {
  const transcripts = blockTranscripts(capture.source, capture.paper);
  const slices = capture.slices
    .map((slice) => {
      const png = bitmapToPng(slice.bitmap);
      return `<div class="slice-wrap" data-slice-step="${slice.step}"><img class="slice" src="${dataUri("image/png", png)}" width="${slice.bitmap.width}" height="${slice.bitmap.height}" alt="${esc(sliceAlt(slice, capture, transcripts))}"></div>`;
    })
    .join("");
  const last = capture.receipt.blocks.filter((b) => b.when !== "amend").at(-1);
  return `<section class="counter" aria-labelledby="receipt-title">
  <div class="counter-head">
    <h3 id="receipt-title">The receipt (${capture.paper.name}, ESC/POS emulator)</h3>
    <p class="just-printed" id="just-printed">Just printed: ${esc(last?.id ?? "nothing")}</p>
  </div>
  <div class="strip">
    <div class="torn" aria-hidden="true"></div>
    <div class="paper" id="paper">
      <p class="paper-empty" id="paper-empty" hidden>Blank paper: nothing has printed yet.</p>
      ${slices}
    </div>
    <p class="head" id="print-head" hidden>Print head: waiting for the next resolved block</p>
    <p class="cut" id="cut">${icon("scissors")}<span class="cut-line" aria-hidden="true"></span><span>Cut</span></p>
    <div class="torn torn-bottom" id="torn-bottom" aria-hidden="true"></div>
  </div>
</section>`;
}

function stageSection(model: PageModel): string {
  const { capture } = model;
  return `<section id="stream" aria-labelledby="stream-title">
  <div class="section-head">
    <p class="overline muted">Streaming</p>
    <h2 id="stream-title">The stream beside the paper it prints</h2>
    <p class="muted">Each image on the receipt is the emulator's real output for one step: the rows of paper that step added. Press Replay, or step through the ${capture.chunks} chunks.</p>
  </div>
  ${controls(capture)}
  <div class="stage">
    ${sourcePane(model.sourceName, capture)}
    ${receiptPane(capture)}
    ${logPanel(capture)}
  </div>
</section>`;
}

function readingValue(r: Omit<Reading, "crop">, standIn: Record<string, true>): string {
  if (r.kind === "button") return r.status === "read" ? "ticked" : "not ticked";
  const value = r.value ? `<code>${esc(r.value)}</code>` : '<span class="muted">none</span>';
  return standIn[r.id] ? `${value} <span class="note-mark" aria-hidden="true">*</span><span class="sr-only"> (stand-in value)</span>` : value;
}

/** What the photo shows, from the readings the read-back made of it. */
function photoAlt(readings: Omit<Reading, "crop">[]): string {
  const marks = readings
    .filter((r) => r.status !== "empty")
    .map((r) => (r.kind === "button" ? `${r.id} ticked` : r.kind === "input" ? `writing in ${r.id}` : `${r.id} filled as ${r.value ?? "?"}`));
  return `Simulated phone photo of the filled, tilted receipt. Pen marks: ${marks.join(", ") || "none"}.`;
}

function readbackSection(model: PageModel): string {
  const { readback } = model;
  const { photo } = readback;
  const rows = readback.readings
    .map(
      (r) =>
        `<tr><th scope="row"><code>${esc(r.id)}</code></th><td>${esc(r.kind)}</td><td><span class="status ${r.status === "read" ? "status-positive" : "status-warning"}">${icon(r.status === "read" ? "check" : "wait")}${esc(r.status)}</span></td><td>${readingValue(r, readback.standIn)}</td></tr>`,
    )
    .join("");
  const standIn = Object.keys(readback.standIn);
  const standInNote = standIn.length
    ? `<p class="muted"><span class="note-mark">*</span> ${standIn.map((id) => `<code>${esc(id)}</code>`).join(", ")}: the photo shows writing in the box; Inkback does not read handwriting, so the demo stands in a fixed string for a reader.</p>`
    : "";
  const fired = readback.events.map((e) => `<code>${esc(e.type)}</code>`).join(", ") || "no event";
  return `<section id="readback" aria-labelledby="readback-title">
  <div class="section-head">
    <p class="overline muted">Read-back</p>
    <h2 id="readback-title">A phone photo of the filled receipt becomes form state</h2>
    <p class="muted">The demo fills the form like a person would, simulates a tilted, noisy phone photo, then finds the corner marks, flattens the photo and compares the ink in each field with what was printed.</p>
  </div>
  <div class="readback">
    <figure class="photo">
      <img src="${dataUri(photo.mime, photo.bytes)}" width="${photo.width}" height="${photo.height}" alt="${esc(photoAlt(readback.readings))}">
      <figcaption>Simulated photo (made-up data): ${photo.tiltDegrees}° tilt, perspective, uneven light, noise and JPEG. Shown smaller here; the read-back used the full-size photo.</figcaption>
    </figure>
    <div class="findings">
      <div class="panel">
        <h3 id="readings-title">Readings recovered from the photo</h3>
        <div class="table-box" tabindex="0" role="region" aria-labelledby="readings-title"><table>
          <caption class="sr-only">Fields read from the photo</caption>
          <thead><tr><th scope="col">Field</th><th scope="col">Kind</th><th scope="col">Status</th><th scope="col">Value</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        ${standInNote}
      </div>
      <div class="panel event">
        <h3>The event the ticked box fired</h3>
        <p>Replayed through the OpenUI runtime, the readings fired ${fired}, with the whole form in <code>formState</code>.</p>
        <pre tabindex="0" role="region" aria-label="Fired events as JSON">${esc(JSON.stringify(readback.events, null, 2))}</pre>
      </div>
    </div>
  </div>
</section>`;
}

function statCard(s: SuiteScore): string {
  const ok = s.passed === s.total;
  return `<li class="stat">
    <p class="overline muted">${esc(s.label)}</p>
    <p class="stat-value">${s.passed}/${s.total}</p>
    <p class="status ${ok ? "status-positive" : "status-warning"}">${icon(ok ? "check" : "wait")}${ok ? "All pass" : `${s.total - s.passed} failing`}</p>
    <p class="muted">${esc(s.detail)}</p>
  </li>`;
}

function coverageSection(model: PageModel): string {
  const rows = model.coverage
    .map(
      (r) =>
        `<tr><th scope="row"><code>${esc(r.component)}</code></th><td>${esc(r.paper)}</td><td>${esc(r.readback)}</td><td><span class="status status-positive">${icon("check")}${esc(r.status)}</span></td></tr>`,
    )
    .join("");
  return `<section id="coverage" class="coverage" aria-labelledby="coverage-title">
  <div class="section-head">
    <p class="overline muted">Spec coverage</p>
    <h2 id="coverage-title">OpenUI 1.0 conformance and what every component becomes on paper</h2>
    <p class="muted">Scores are read from the committed <code>docs/conformance-report.json</code>, written by <code>pnpm conformance --report</code> over the vendored OpenUI 1.0 fixtures. A unit test checks the file against a fresh conformance run, and CI reruns <code>pnpm conformance</code> on every pull request.</p>
  </div>
  <ul class="stats" role="list" aria-label="Conformance scores">${model.conformance.map(statCard).join("")}</ul>
  <div class="table-box" tabindex="0" role="region" aria-labelledby="coverage-caption"><table>
    <caption id="coverage-caption">How each OpenUI component of the Inkback library prints, and what read-back recovers</caption>
    <thead><tr><th scope="col">Component</th><th scope="col">On paper</th><th scope="col">From a photo</th><th scope="col">Status</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
</section>`;
}

const LIMITS = [
  "Not printed on a real 58 mm or 80 mm printer yet: the bytes are checked by Inkback's own ESC/POS emulator, which drew every receipt image on this page.",
  "Read-back is tested on simulated photos only. Real photos with glare, curl or shadows will be harder.",
  "No vision model reads the photo, and no handwriting reader ships: the write-in text above comes from the demo's stand-in.",
  "This page replays one recorded run of pnpm demo on made-up data. No model is called.",
];

function limitsSection(): string {
  return `<section class="limits" aria-labelledby="limits-title">
  <div class="section-head"><p class="overline muted">Honest limits</p><h2 id="limits-title">What this does not prove</h2></div>
  <ul>${LIMITS.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
</section>`;
}

/** The data the browser script needs to replay the stream. */
function clientData(capture: StreamCapture) {
  return {
    source: capture.source,
    chunks: capture.chunks,
    totalBlocks: capture.receipt.blocks.filter((b) => b.when !== "amend").length,
    steps: capture.steps.map((s) => ({
      end: s.end,
      closed: s.closed,
      slice: s.slice,
      printed: s.printed.map((b) => ({ id: b.id, when: b.when })),
    })),
  };
}

/** Render the whole viewer as one self-contained HTML document. */
export function renderPage(model: PageModel): string {
  const style = `${asset("tokens.css")}\n${asset("page.css")}`;
  const script = asset("client.js");
  const csp = [
    "default-src 'none'",
    "img-src data:",
    `style-src ${sha256(style)}`,
    `script-src ${sha256(script)}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="color-scheme" content="light dark">
<meta name="description" content="Inkback viewer: an OpenUI Lang program streams into a thermal receipt printer block by block, then a phone photo of the filled receipt is read back into form state.">
<title>Inkback viewer: OpenUI Lang on receipt paper</title>
<style>${style}</style>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
${header(model.capture, model.readback.events)}
<main class="wrap" id="main" tabindex="-1">
${stageSection(model)}
${readbackSection(model)}
${coverageSection(model)}
${limitsSection()}
</main>
<footer><div class="wrap"><p>Generated by <code>pnpm viewer</code> from a fresh <code>pnpm demo</code> run. Every receipt image is the ESC/POS emulator's output; all names and numbers are made up.</p></div></footer>
<script type="application/json" id="view-data">${scriptJson(clientData(model.capture))}</script>
<script>${script}</script>
</body>
</html>
`;
}
