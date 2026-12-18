# Inkback

**An OpenUI Lang renderer for ESC/POS thermal receipt printers.** A model streams OpenUI Lang and
Inkback prints it, block by block, as soon as each block is complete. Someone fills in the paper
with a pen, takes a phone photo, and Inkback reads the ticks, bubbles and digits back into `$state`
and runs the form's action.

![The Inkback viewer: the OpenUI Lang source streaming on the left, the receipt it prints growing on the right](docs/ui/after/desktop.png)

The viewer (`pnpm viewer`), generated from a real `pnpm demo` run: the source streams in on the left
while the emulator's paper grows block by block on the right. All names and numbers are made up.

| Printed (emulator preview) | Filled in and photographed |
| --- | --- |
| ![The standup form as the emulator prints it](docs/images/receipt.png) | ![A tilted phone photo of the filled form](docs/images/photo.jpg) |

Both images come from `pnpm demo`.

> **Limits:** Inkback has not been printed on a real 58 mm printer yet; its bytes are checked only
> by the built-in ESC/POS emulator. There is no vision read-back: no vision model looks at the
> photo. Read-back is plain image processing of the printed bubbles, digit grids and tick boxes,
> tested on simulated photos only. See [Honest limits](#honest-limits).

## Why paper is a fun renderer

Paper cannot be erased. A screen renderer can draw a half-finished tree and fix it later; a
printer cannot. So Inkback only prints a block when it is **fully resolved**:

- the parser has every token of the block (no `partial` node in it),
- its statement and every statement it references, all the way down, have arrived, and
- every block above it in the root has already printed.

If a statement that is already on paper is redefined later in the stream, Inkback does not
pretend the paper changed. It prints the new block at the end with an `AMENDED <id>` banner.

## Install

You need Node 22+ and pnpm 11+ (`corepack enable` gives you the version pinned in `package.json`).

```sh
corepack enable
pnpm install
```

`@openuidev/lang-core` has no build step to run; `pnpm-workspace.yaml` sets
`allowBuilds: { "@openuidev/lang-core": false }`.

## Try it

```sh
pnpm demo
```

The demo runs the whole loop on made-up data and writes everything to `out/demo/`:

1. streams `examples/standup.oui` into the printer 24 characters at a time and logs when each block prints,
2. writes `receipt.bin` (raw ESC/POS), `receipt.png` (the emulator's preview) and `receipt.manifest.json`,
3. fills the form like a person would (`filled.png`) and simulates a tilted, noisy phone photo (`photo.jpg`),
4. reads the photo back and replays the readings through the OpenUI runtime, then
5. prints the event the ticked button fired, with the full `formState`.

To watch it instead of reading the log:

```sh
pnpm viewer           # runs the demo and writes out/view/index.html (one self-contained file)
pnpm viewer --serve   # also serves it on http://127.0.0.1:4317/
```

The viewer page replays the recorded run: play, step, reset or scrub through the 38 chunks while
the receipt grows. Every receipt image on it is the emulator's own output for that step, and the
generator refuses to write the page if its stream's bytes or print log differ from the demo run.
Below that are the photo read-back (the readings and the event the ticked box fired) and a
coverage table of every component, with the conformance scores read from
`docs/conformance-report.json`. No model is called and nothing leaves the machine.
(`pnpm view` is a built-in pnpm command, hence the name `viewer`.)

Other commands:

```sh
# Print any program. --stream feeds it in small chunks, like a model would.
pnpm inkback print examples/standup.oui --out out/standup --stream
pnpm inkback print examples/standup.oui --paper 58

# Send the bytes to a network printer's raw port (TCP 9100) as well.
pnpm inkback print examples/standup.oui --tcp 192.168.1.50:9100

# Read a photo of a filled receipt. Prints readings, events and $state as JSON.
pnpm inkback readback out/demo/photo.jpg --manifest out/demo/receipt.manifest.json

# The system prompt for the Inkback components (no model call).
pnpm inkback prompt
```

## Conformance

```sh
pnpm conformance
```

```
Inkback conformance: OpenUI 1.0 fixtures
fixtures: vendor\openui-spec\fixtures\1.0

Level 1 (program cases)                59/59  pass
Level 2 (interaction cases)            12/12  pass
Printed (stream = batch, clean bytes)  58/58  pass
```

The fixtures are vendored byte-for-byte from `thesysdev/openui` `spec/fixtures/1.0` (commit in
`vendor/openui-spec/SOURCE.md`). Set `OPENUI_FIXTURES=<dir>` to run another copy. `--report file.json`
writes a JSON report; `docs/conformance-report.json` is the latest one.

- **Level 1** parses and evaluates each program and compares the result with the fixture.
- **Level 2** mounts each program in an Inkback session, plays the clicks, typing and tool results,
  and compares the events, state and tool calls. Every clicked or typed id must also be a printed
  field in the receipt's manifest, so the interaction is possible on paper.
- **Printed** streams each valid program into the printer (using the fixture's own chunks when it
  has them) and checks that the streamed bytes equal a one-shot print, that the emulator meets
  no unknown command, and that the receipt is cut exactly once.

## How components print

| Component | On paper |
| --- | --- |
| `Stack` | Children one after another; a row prints simple children side by side |
| `Card(title, children)` | A rule, a bold title, then the children |
| `Text(text, "heading")` | Plain text, word-wrapped; a heading prints double size |
| `Tag(text, color)` | `[text]`; red prints white on black, green prints bold |
| `Metric(label, value)` | `label ........ value` across the full width |
| `Table([Col(...)])` | Fixed-width columns, bold header, numbers right-aligned |
| `BarChart(title, labels, values)` | Horizontal bars as a raster image |
| `Divider` | A rule |
| `Form(name, children)` | Groups fields; the form name keys `formState` |
| `Select(name, [SelectItem...])` | One bubble per option: fill one in |
| `Digits(name, label, count)` | One row of 0-9 bubbles per digit place |
| `Input(name, label)` | A write-in box |
| `Button(label, action)` | A tick box; ticking it runs the action after read-back |

Every receipt starts and ends with four corner marks and ends with a QR code holding
`inkback:1:<digest>`, the first 12 hex digits of the SHA-256 of the program. The manifest records
where every field was printed, in printer dots.

## How read-back works

1. Threshold the photo (Otsu) and find the four corner marks as large, solid, square blobs.
2. Map the photo onto the paper with a 4-point homography, one pixel per printer dot.
3. Decode the QR code and refuse a photo of a different receipt.
4. Compare the ink in each bubble, tick box and write-in box with the ink that was printed there.
   Two bubbles filled in one group is `ambiguous`, not a guess.
5. Replay the readings as OpenUI interactions: fills in print order, then button clicks. The
   runtime writes `$state` and fires the actions exactly as it would for a screen.

Handwriting is not read by Inkback. A written box is reported as `needs-reader` with a crop of the
box; pass `readText` to `readBack()` to plug in any reader you like. The demo stands in a fixed
string for it.

## Honest limits

- **Not printed on a real 58 mm (or 80 mm) printer yet.** The bytes are checked by Inkback's own
  ESC/POS emulator.
  A real printer may differ, for example in line spacing (Inkback assumes 30 dots per line).
- **Read-back is tested on simulated photos only** (tilt, perspective, uneven light, noise, JPEG).
  Real phone photos with glare, curl or shadows will be harder.
- **No vision read-back.** No vision model reads the photo; marks are found by fixed image
  processing, so anything outside the printed bubbles, digit grids and tick boxes is not read.
- Text is ASCII plus code page 437. Other characters are folded to ASCII or printed as `?`.
- No handwriting OCR ships; free text needs a reader you supply.
- Level 1 passes because Inkback uses `@openuidev/lang-core` for parsing and evaluation, as the
  spec intends; Inkback's own work is the streaming gate, the layout and the print path.
- Streaming prints the same bytes as a one-shot print, except when a printed statement is
  redefined: then the stream carries an amendment a one-shot print does not need.
- Only Inkback's own 14 components are laid out. The 82 components of OpenUI's React library are
  not mapped; an unknown component prints its name and props as text.
- USB and serial output are not built; TCP 9100 is.

## Development

```sh
pnpm test        # 140 tests: encoder, emulator, layout, streaming gate, printer, read-back, CLI, conformance, viewer
pnpm typecheck
pnpm exec playwright install chromium   # once, for the e2e (on Linux: --with-deps chromium)
pnpm test:e2e    # the viewer page in Chromium at 375 and 1280 px: overflow, controls, coverage table, axe
pnpm build:font  # regenerates src/emulator/font-data.ts from the Spleen BDF font
```

CI (`.github/workflows/ci.yml`) runs `pnpm typecheck`, `pnpm test`, `pnpm conformance`,
`pnpm demo` and `pnpm test:e2e` on every pull request and every push to `main`. The repo has no lint or build step.

## Credits and licences

Inkback is MIT licensed (see `LICENSE`). It builds on:

- [`@openuidev/lang-core`](https://www.npmjs.com/package/@openuidev/lang-core) (MIT): the parser,
  evaluator and runtime. `src/session.ts` is a port of its headless test driver.
- The OpenUI spec and fixtures from `thesysdev/openui` (MIT), in `vendor/openui-spec/`.
- [`@point-of-sale/receipt-printer-encoder`](https://www.npmjs.com/package/@point-of-sale/receipt-printer-encoder) (MIT): ESC/POS encoding.
- The Spleen 12x24 bitmap font (BSD-2-Clause), used by the emulator; licence in `vendor/fonts/`.
- `jsqr` (Apache-2.0), `jpeg-js` (BSD-3-Clause), `pngjs` (MIT), `qrcode` (MIT) and `zod` (MIT).
