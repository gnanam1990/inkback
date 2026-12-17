import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { printCommand, readbackCommand, runDemo } from "../src/commands";
import { STANDUP_PROGRAM } from "../src/demo";
import { printProgram } from "../src/printer";
import { sendTcp } from "../src/transport/tcp";

const dir = mkdtempSync(join(tmpdir(), "inkback-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

describe("print command", () => {
  it("writes the ESC/POS bytes, a PNG preview and the manifest", async () => {
    const file = join(dir, "standup.oui");
    writeFileSync(file, STANDUP_PROGRAM);
    const out = join(dir, "standup");
    const result = await printCommand({ file, out, stream: true, paper: "80" });
    const bin = readFileSync(`${out}.bin`);
    expect(Buffer.compare(bin, Buffer.from(printProgram(STANDUP_PROGRAM, {}).bytes))).toBe(0);
    expect([...readFileSync(`${out}.png`).subarray(0, 4)]).toEqual(PNG_MAGIC);
    const manifest = JSON.parse(readFileSync(`${out}.manifest.json`, "utf8"));
    expect(manifest.format).toBe("inkback/1");
    expect(result.log.some((line) => line.includes("printed"))).toBe(true);
  });

  it("refuses a paper size it does not know", async () => {
    const file = join(dir, "tiny.oui");
    writeFileSync(file, 'root = Stack([t])\nt = Text("hi")\n');
    await expect(printCommand({ file, out: join(dir, "tiny"), paper: "110" })).rejects.toThrow(/paper/i);
  });
});

describe("input checks", () => {
  it("rejects a bad --tcp address before writing any file", async () => {
    const file = join(dir, "early.oui");
    writeFileSync(file, 'root = Stack([t])\nt = Text("hi")\n');
    const out = join(dir, "early");
    await expect(printCommand({ file, out, tcp: "printer:99999" })).rejects.toThrow(/port/i);
    expect(() => readFileSync(`${out}.bin`)).toThrow();
  });

  it("refuses a manifest whose program does not match its digest", async () => {
    const out = join(dir, "tamper");
    await runDemo({ out });
    const path = join(out, "receipt.manifest.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...manifest, program: `${manifest.program}\nextra = Text("x")` }));
    await expect(readbackCommand({ photo: join(out, "photo.jpg"), manifest: path })).rejects.toThrow(/digest/i);
    writeFileSync(path, "null");
    await expect(readbackCommand({ photo: join(out, "photo.jpg"), manifest: path })).rejects.toThrow(/not an Inkback manifest/i);
  });
});

describe("demo and readback commands", () => {
  it("prints, fills, photographs and reads back the standup form", async () => {
    const out = join(dir, "demo");
    const result = await runDemo({ out });
    expect(result.events).toHaveLength(1);
    const form = (result.events[0].formState as Record<string, Record<string, { value: unknown }>>).checkin;
    expect(form.mood.value).toBe("slow");
    expect(form.hours.value).toBe("07");
    expect([...readFileSync(join(out, "photo.jpg")).subarray(0, 2)]).toEqual([0xff, 0xd8]);

    const again = await readbackCommand({ photo: join(out, "photo.jpg"), manifest: join(out, "receipt.manifest.json") });
    expect(again.readings.find((r) => r.id === "mood")?.value).toBe("slow");
    expect(again.readings.find((r) => r.id === "blockers")?.status).toBe("needs-reader");
  });
});

describe("tcp transport", () => {
  it("sends every byte to a raw 9100-style socket", async () => {
    const received: Buffer[] = [];
    const server = createServer((socket) => socket.on("data", (d: Buffer) => received.push(d)));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const bytes = printProgram(STANDUP_PROGRAM, {}).bytes;
    await sendTcp(bytes, { host: "127.0.0.1", port });
    await new Promise((r) => setTimeout(r, 50));
    server.close();
    expect(Buffer.compare(Buffer.concat(received), Buffer.from(bytes))).toBe(0);
  });

  it("fails clearly when nothing is listening", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    await new Promise((r) => server.close(r));
    await expect(sendTcp(new Uint8Array([0x1b, 0x40]), { host: "127.0.0.1", port, timeoutMs: 2000 })).rejects.toThrow(
      /could not send/i,
    );
  });

  it("rejects a bad port", async () => {
    await expect(sendTcp(new Uint8Array(1), { host: "127.0.0.1", port: 70000 })).rejects.toThrow(/port/i);
  });
});
