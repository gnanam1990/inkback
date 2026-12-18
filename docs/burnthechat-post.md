# Burn The Chat entry: Inkback

> Draft only. Nothing here has been posted.

**Track:** Firestarter (Renderer)

**One line:** Inkback renders OpenUI Lang on a thermal receipt printer, prints each block only once
it is fully resolved, and reads a pen-filled receipt back into `$state` from a phone photo.

**Repo:** https://github.com/gnanam1990/inkback

**Video:** `<YouTube or Loom link: add after recording>`

## X post (draft, not posted)

277 of 280 characters once a real video link replaces the placeholder (X counts each link as 23).
Check the @openuidev handle before posting.

```text
Inkback: OpenUI Lang on paper. The UI streams in, a receipt printer prints each block once it is final, and a photo of the pen-filled form lands back in $state.

59/59 L1, 12/12 L2 (emulator). Built for @openuidev Burn The Chat.

https://github.com/gnanam1990/inkback
<YouTube or Loom link>
```

## What it is

Chat UIs end at the edge of the screen. Inkback takes the same OpenUI Lang a model streams to a
React renderer and turns it into ESC/POS bytes for a 58 mm or 80 mm receipt printer:

- **Streams to paper safely.** Paper cannot be erased, so a block prints only when its statement
  and everything it references have arrived, and only after every block above it. A redefined
  statement gets an `AMENDED` block at the end instead of a silent change.
- **Forms work on paper.** `Select` prints bubbles, `Digits` prints a 0-9 grid per place, `Input`
  prints a write-in box and `Button` prints a tick box.
- **Read-back.** Corner marks and a QR digest let a phone photo be flattened and checked. Inkback
  reads the bubbles, digits and ticks, replays them through the OpenUI runtime, and the form's
  `@ToAssistant` fires with real `formState`.
- **Proven against the spec.** Level 1: 59/59. Level 2: 12/12. Every valid fixture also streams to
  paper with the same bytes as a one-shot print (58/58).

## Install and run

```sh
git clone https://github.com/gnanam1990/inkback
cd inkback
corepack enable
pnpm install
pnpm conformance   # 59/59 L1, 12/12 L2, 58/58 printed
pnpm demo          # print, fill, photograph, read back; files in out/demo/
pnpm inkback print examples/standup.oui --stream --tcp <printer-ip>:9100   # optional real printer
```

## Honest limits

Not yet tested on a real printer (bytes are checked by the built-in emulator). Read-back is tested
on simulated photos only. Handwriting needs a reader you plug in. ASCII and code page 437 only.

## Video script (about 1 minute)

| Time | On screen | Voice-over |
| --- | --- | --- |
| 0:00-0:08 | Title card: "Inkback: OpenUI on paper" | "This is Inkback. It renders OpenUI Lang on a receipt printer." |
| 0:08-0:20 | Terminal: `pnpm demo`, log lines appear one by one ("printed title", "printed team"...) | "The model streams OpenUI Lang. Paper can't be erased, so each card prints only when it is fully resolved, in order." |
| 0:20-0:30 | `out/demo/receipt.png` scrolls top to bottom | "Tables, a bar chart, and a real form: bubbles to fill, digit grids, a write-in box and a tick box." |
| 0:30-0:42 | `filled.png`, then the tilted `photo.jpg` | "Someone fills it in with a pen and takes a photo. Corner marks and a QR digest let Inkback flatten it and check it's the right receipt." |
| 0:42-0:52 | Terminal: readings table, then the event JSON with `formState` | "The readings go back through the OpenUI runtime, into state, and the Approve tick fires the form action, just like a click." |
| 0:52-1:00 | Terminal: `pnpm conformance` showing 59/59, 12/12, 58/58 | "It passes every Level 1 and Level 2 fixture, and every program prints the same streamed or not. MIT licensed." |

Recording notes: use the made-up demo data only. No real names, tickets or screens from other
projects.
