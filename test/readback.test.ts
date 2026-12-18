import { describe, expect, it } from "vitest";
import { STANDUP_PROGRAM } from "../src/demo";
import { emulate } from "../src/emulator";
import { encodeGray, readImage } from "../src/image";
import { PAPER_58, PAPER_80 } from "../src/paper";
import { fillForm, simulatePhoto } from "../src/photo";
import { printProgram } from "../src/printer";
import { applyReadback, readBack } from "../src/readback";

const receipt = printProgram(STANDUP_PROGRAM, {});
const printed = emulate(receipt.bytes, { paper: PAPER_80 }).bitmap;

/** The demo answers: Slow, 07 hours, a scribble in Blockers, and the Approve box ticked. */
const answers = { select: { mood: "slow" }, digits: { hours: "07" }, write: ["blockers"], tick: ["approve"] };

describe("read-back", () => {
  it("reads ticks and bubbles from a tilted photo of the filled receipt", async () => {
    const photo = simulatePhoto(fillForm(printed, receipt.manifest, answers), { seed: 7, tiltDegrees: 4, perspective: 0.06 });
    const result = await readBack(photo, receipt.manifest, { readText: async () => "Waiting on the API key" });
    expect(result.digest).toBe(receipt.manifest.digest);
    expect(result.interactions).toEqual([
      { select: ["mood", "slow"] },
      { type: ["hours", "07"] },
      { type: ["blockers", "Waiting on the API key"] },
      { click: "approve" },
    ]);
  });

  it("turns the readings into $state and fires the form action", async () => {
    const photo = simulatePhoto(fillForm(printed, receipt.manifest, answers), { seed: 3, tiltDegrees: -3, perspective: 0.04 });
    const { interactions } = await readBack(photo, receipt.manifest, { readText: async () => "none" });
    const out = await applyReadback(receipt.manifest, interactions);
    expect(out.errors).toEqual([]);
    expect(out.events).toHaveLength(1);
    expect(out.events[0]).toMatchObject({
      type: "continue_conversation",
      humanFriendlyMessage: "approve",
      formName: "checkin",
    });
    const form = (out.events[0].formState as Record<string, Record<string, { value: unknown }>>).checkin;
    expect(form.mood.value).toBe("slow");
    expect(form.hours.value).toBe("07");
    expect(form.blockers.value).toBe("none");
    // The same values are in the state store.
    expect(out.state.checkin).toEqual(out.events[0].formState!.checkin);
  });

  it("leaves free text to a reader and says so when there is none", async () => {
    const photo = simulatePhoto(fillForm(printed, receipt.manifest, answers), { seed: 11, tiltDegrees: 2, perspective: 0.03 });
    const result = await readBack(photo, receipt.manifest, {});
    expect(result.interactions).not.toContainEqual(expect.objectContaining({ type: expect.arrayContaining(["blockers"]) }));
    const blockers = result.readings.find((r) => r.id === "blockers")!;
    expect(blockers.status).toBe("needs-reader");
    expect(blockers.crop?.width).toBeGreaterThan(100);
  });

  it("reads nothing from a receipt nobody filled in", async () => {
    const photo = simulatePhoto(printed, { seed: 5, tiltDegrees: 3, perspective: 0.05 });
    const result = await readBack(photo, receipt.manifest, { readText: async () => "x" });
    expect(result.interactions).toEqual([]);
  });

  it("keeps the other readings when the text reader fails or reads nothing", async () => {
    const photo = simulatePhoto(fillForm(printed, receipt.manifest, answers), { seed: 4, tiltDegrees: 2, perspective: 0.03 });
    for (const readText of [async () => { throw new Error("reader down"); }, async () => "  "]) {
      const result = await readBack(photo, receipt.manifest, { readText });
      expect(result.readings.find((r) => r.id === "blockers")?.status).toBe("needs-reader");
      expect(result.interactions).toContainEqual({ click: "approve" });
      expect(result.interactions).not.toContainEqual(expect.objectContaining({ type: expect.arrayContaining(["blockers"]) }));
    }
  });

  it("refuses a photo of a different receipt", async () => {
    const other = printProgram(`root = Stack([b])\nb = Button("Other", Action([@ToAssistant("x")]))`, {});
    const photo = simulatePhoto(printed, { seed: 1, tiltDegrees: 1, perspective: 0 });
    await expect(readBack(photo, other.manifest, {})).rejects.toThrow(/different receipt/);
  });

  it("reads PNG and JPEG photos from disk bytes", async () => {
    const photo = simulatePhoto(fillForm(printed, receipt.manifest, answers), { seed: 9, tiltDegrees: 2, perspective: 0.03 });
    for (const format of ["png", "jpeg"] as const) {
      const again = readImage(encodeGray(photo, format));
      const result = await readBack(again, receipt.manifest, { readText: async () => "none" });
      expect(result.interactions).toContainEqual({ click: "approve" });
      expect(result.interactions).toContainEqual({ select: ["mood", "slow"] });
    }
  });

  it("works on 58 mm receipts too", async () => {
    const small = printProgram(STANDUP_PROGRAM, { paper: PAPER_58 });
    const bitmap = emulate(small.bytes, { paper: PAPER_58 }).bitmap;
    const photo = simulatePhoto(fillForm(bitmap, small.manifest, answers), { seed: 2, tiltDegrees: 3, perspective: 0.04 });
    const result = await readBack(photo, small.manifest, { readText: async () => "none" });
    expect(result.interactions).toContainEqual({ type: ["hours", "07"] });
    expect(result.interactions).toContainEqual({ click: "approve" });
  });
});
