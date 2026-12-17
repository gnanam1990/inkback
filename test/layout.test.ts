import { describe, expect, it } from "vitest";
import { layoutBlock } from "../src/layout";
import { inkbackLibrary } from "../src/library";
import type { FieldMark, Op } from "../src/ops";
import { PAPER_58, PAPER_80, type Paper } from "../src/paper";
import { createInkbackSession } from "../src/session";

function layout(program: string, paper: Paper = PAPER_80): Op[] {
  const session = createInkbackSession({ library: inkbackLibrary });
  const tree = session.update(program, false);
  const ops = layoutBlock(tree.root, { paper, view: session.view() });
  session.unmount();
  return ops;
}
const texts = (ops: Op[]) => ops.flatMap((o) => (o.kind === "text" ? [o] : []));
const fields = (ops: Op[]): FieldMark[] => ops.flatMap((o) => (o.kind === "image" ? (o.fields ?? []) : []));

describe("layoutBlock", () => {
  it("prints headings large and bold and wraps body text to the paper", () => {
    const ops = layout(
      `root = Stack([h, p])\nh = Text("Standup", "heading")\np = Text("${"word ".repeat(30).trim()}")`,
    );
    const [h, ...body] = texts(ops);
    expect(h.text).toBe("Standup");
    expect(h.style).toMatchObject({ size: 2, bold: true });
    expect(body.length).toBeGreaterThan(2);
    for (const line of body) expect(line.text.length).toBeLessThanOrEqual(48);
    expect(body.map((l) => l.text).join(" ")).toBe("word ".repeat(30).trim());
  });

  it("separates a Card with a rule and prints its title in bold", () => {
    const ops = layout(`root = Stack([c])\nc = Card("Yesterday", [Text("shipped the parser")])`);
    expect(ops[0].kind).toBe("rule");
    expect(texts(ops)[0]).toMatchObject({ text: "Yesterday", style: { bold: true } });
  });

  it("prints a Metric as label and value on one line", () => {
    const [line] = texts(layout(`root = Stack([m])\nm = Metric("Hours", 7.5)`));
    expect(line.text).toHaveLength(48);
    expect(line.text.startsWith("Hours ")).toBe(true);
    expect(line.text.endsWith(" 7.5")).toBe(true);
  });

  it("prints a Table in fixed columns under a bold header", () => {
    const ops = layout(
      `root = Stack([t])\nt = Table([Col("Task", ["Parser", "Docs"]), Col("Owner", ["Asha", "Ravi"])])`,
    );
    const lines = texts(ops);
    expect(lines[0].style?.bold).toBe(true);
    const ownerAt = lines[0].text.indexOf("Owner");
    expect(ownerAt).toBeGreaterThan(0);
    expect(lines.at(-2)!.text.indexOf("Asha")).toBe(ownerAt);
    expect(lines.at(-1)!.text.indexOf("Ravi")).toBe(ownerAt);
    expect(ops.some((o) => o.kind === "rule")).toBe(true);
  });

  it("prints a Button as a tick box with a field mark", () => {
    const ops = layout(`root = Stack([ok])\nok = Button("Approve", Action([@ToAssistant("approve")]))`);
    const [f] = fields(ops);
    expect(f).toMatchObject({ id: "ok", kind: "button", label: "Approve" });
    expect(f.box.w).toBeGreaterThan(20);
  });

  it("prints an Input inside a Form as a write-in box", () => {
    const ops = layout(`root = Stack([Form("contact", [email])])\nemail = Input("email", "Email")`);
    const [f] = fields(ops);
    expect(f).toMatchObject({ id: "email", kind: "input", name: "email", formName: "contact" });
    expect(f.box.w).toBeGreaterThan(400);
  });

  it("prints a Select as one bubble per item", () => {
    const ops = layout(
      `root = Stack([mood])\nmood = Select("mood", [SelectItem("ok", "Fine"), SelectItem("bad", "Blocked")])`,
    );
    const [f] = fields(ops);
    expect(f.kind).toBe("select");
    expect(f.options!.map((o) => o.value)).toEqual(["ok", "bad"]);
  });

  it("prints Digits as rows of 0-9 bubbles", () => {
    const [f] = fields(layout(`root = Stack([hours])\nhours = Digits("hours", "Hours today", 2)`));
    expect(f.kind).toBe("digits");
    expect(f.digits).toHaveLength(2);
    expect(f.digits![0].map((d) => d.value)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  });

  it("prints a red Tag inverted", () => {
    const [line] = texts(layout(`root = Stack([t])\nt = Tag("BLOCKED", "red")`));
    expect(line.style?.invert).toBe(true);
    expect(line.text).toContain("BLOCKED");
  });

  it("draws a BarChart as a raster image", () => {
    const ops = layout(`root = Stack([c])\nc = BarChart("Tickets", ["Mon", "Tue"], [3, 6])`);
    expect(ops.some((o) => o.kind === "image")).toBe(true);
  });

  it("keeps every image paper-wide and a multiple of 8 dots high, on both widths", () => {
    const program = [
      `root = Stack([Form("f", [a, s, d, b]), c])`,
      `a = Input("note", "Note")`,
      `s = Select("pick", [SelectItem("x", "X")])`,
      `d = Digits("n", "Number", 3)`,
      `b = Button("Send", Action([@ToAssistant("send")]))`,
      `c = BarChart("Load", ["a"], [1])`,
    ].join("\n");
    for (const paper of [PAPER_80, PAPER_58]) {
      const ops = layout(program, paper);
      for (const o of ops) {
        if (o.kind === "image") {
          expect(o.bitmap.width).toBe(paper.widthDots);
          expect(o.bitmap.height % 8).toBe(0);
        }
        if (o.kind === "text") expect(o.text.length).toBeLessThanOrEqual(paper.columns / (o.style?.size ?? 1));
      }
    }
  });
});
