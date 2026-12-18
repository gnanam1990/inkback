import { parseArgs } from "node:util";
import { printCommand, readbackCommand, runDemo } from "./commands";
import { inkbackLibrary } from "./library";
import { generateView, serveView } from "./view/generate";

const USAGE = `inkback - print OpenUI Lang on an ESC/POS receipt printer

  inkback print <program.oui> [--out out/receipt] [--stream] [--paper 80|58] [--tcp host[:9100]]
      Writes out/receipt.bin (ESC/POS), out/receipt.png (emulated preview) and
      out/receipt.manifest.json (what the read-back needs). --tcp also sends the
      bytes to a network printer's raw port.

  inkback readback <photo.jpg|png> --manifest out/receipt.manifest.json
      Reads ticks, bubbles and digits from a photo of the filled receipt and
      runs the form actions. Prints readings, events and $state as JSON.

  inkback demo [--out out/demo]
      The whole loop on made-up data: stream-print a standup form, fill it in,
      simulate a tilted phone photo, read it back and fire the action.

  inkback view [--out out/view] [--serve] [--port 4317]
      Runs the demo and writes out/view/index.html, a self-contained page that
      replays the stream beside the receipt it prints, the read-back and the
      coverage table. --serve also serves it on http://127.0.0.1:<port>/.

  inkback prompt
      Prints the system prompt for the Inkback component library (no model call).
`;

function show(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

async function main(argv: string[]): Promise<number> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: "string" },
      stream: { type: "boolean", default: false },
      paper: { type: "string", default: "80" },
      tcp: { type: "string" },
      manifest: { type: "string" },
      serve: { type: "boolean", default: false },
      port: { type: "string", default: "4317" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command, target] = positionals;
  if (values.help || !command) {
    process.stdout.write(USAGE);
    return command ? 0 : 1;
  }
  switch (command) {
    case "print": {
      if (!target) throw new Error("print needs a program file.");
      const result = await printCommand({
        file: target,
        out: values.out ?? "out/receipt",
        stream: values.stream,
        paper: values.paper,
        tcp: values.tcp,
      });
      for (const line of result.log) console.log(line);
      for (const file of result.files) console.log(`wrote ${file}`);
      return 0;
    }
    case "readback": {
      if (!target || !values.manifest) throw new Error("readback needs a photo and --manifest.");
      const result = await readbackCommand({ photo: target, manifest: values.manifest });
      show(result);
      for (const r of result.readings) {
        if (r.status === "ambiguous") process.stderr.write(`warning: ${r.id} is ambiguous; check it by hand\n`);
        if (r.status === "needs-reader") process.stderr.write(`note: ${r.id} has writing that needs a reader\n`);
      }
      return result.errors.length ? 1 : 0;
    }
    case "demo": {
      const result = await runDemo({ out: values.out ?? "out/demo" });
      for (const line of result.log) console.log(line);
      for (const file of result.files) console.log(`wrote ${file}`);
      console.log("\nreadings:");
      for (const r of result.readings) console.log(`  ${r.id.padEnd(10)} ${r.status.padEnd(12)} ${r.kind === "button" && r.status === "read" ? "ticked" : (r.value ?? "")}`);
      console.log("\nevent fired by the ticked button:");
      show(result.events);
      return 0;
    }
    case "view": {
      const port = Number(values.port);
      if (values.serve && !(Number.isInteger(port) && port >= 1024 && port <= 65535))
        throw new Error(`Bad --port ${values.port}. Use 1024-65535.`);
      const { file } = await generateView({ out: values.out ?? "out/view" });
      console.log(`wrote ${file}`);
      if (!values.serve) return 0;
      await serveView(file, port);
      console.log(`serving http://127.0.0.1:${port}/ (Ctrl+C to stop)`);
      await new Promise<never>(() => {});
      return 0;
    }
    case "prompt":
      process.stdout.write(`${inkbackLibrary.prompt()}\n`);
      return 0;
    default:
      process.stderr.write(`Unknown command "${command}".\n\n${USAGE}`);
      return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`inkback: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
