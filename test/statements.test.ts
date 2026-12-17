import { describe, expect, it } from "vitest";
import { statementStatus } from "../src/statements";

const PROGRAM = [
  `root = Stack([a, b])`,
  `a = Card("A", [t])`,
  `t = Text("hi")`,
  `b = Card("B", [Text("x")])`,
].join("\n");

describe("statementStatus", () => {
  it("treats the last statement as open while the stream is open", () => {
    const s = statementStatus(PROGRAM, { streaming: true });
    expect(s.ids).toEqual(["root", "a", "t", "b"]);
    expect(s.isComplete("a")).toBe(true);
    expect(s.isComplete("b")).toBe(false);
    expect(s.isResolved("a")).toBe(true);
    expect(s.isResolved("b")).toBe(false);
    expect(s.isResolved("root")).toBe(false); // b is still open
  });

  it("resolves everything once the stream ends", () => {
    const s = statementStatus(PROGRAM, { streaming: false });
    for (const id of ["root", "a", "t", "b"]) expect(s.isResolved(id)).toBe(true);
  });

  it("waits for references that are not defined yet", () => {
    const s = statementStatus(`root = Stack([a])\na = Card("A", [later])\nz = Text("z")`, {
      streaming: true,
    });
    expect(s.isComplete("a")).toBe(true);
    expect(s.isResolved("a")).toBe(false);
  });

  it("never waits on member names or object keys", () => {
    const text = [
      `$n = 1`,
      `a = Card("A", [Text(q.rows.title), Text($n)])`,
      `q = Query("tool", {limit: 3}, {rows: []})`,
      `x = Text("end")`,
    ].join("\n");
    const s = statementStatus(text, { streaming: true });
    expect(s.isResolved("a")).toBe(true);
    expect(s.references("a").sort()).toEqual(["$n", "q"]);
  });

  it("waits for a $variable's declaration, since it sets the printed default", () => {
    const text = `a = Text($later)\nb = Text("b")\nc = Text("c")`;
    expect(statementStatus(text, { streaming: true }).isResolved("a")).toBe(false);
    expect(statementStatus(`${text}\n$later = "x"\nz = Text("z")`, { streaming: true }).isResolved("a")).toBe(true);
    // An undeclared $variable defaults to null at the end of the stream; then it prints.
    expect(statementStatus(text, { streaming: false }).isResolved("a")).toBe(true);
  });

  it("keeps a multi-line ternary open until the next statement starts", () => {
    const open = statementStatus(`root = Stack([a])\na = $t\n  ? Text("x")`, { streaming: true });
    expect(open.isComplete("a")).toBe(false);
    const closed = statementStatus(`root = Stack([a])\na = $t\n  ? Text("x")\n  : Text("y")\nb = Text("b")`, {
      streaming: true,
    });
    expect(closed.isComplete("a")).toBe(true);
    expect(closed.references("a")).toEqual(["$t"]);
  });

  it("treats a ternary branch name as a reference, not an object key", () => {
    const s = statementStatus(`a = $t ? x : y\nx = Text("x")\ny = Text("y")\nz = Text("z")`, {
      streaming: true,
    });
    expect(s.references("a").sort()).toEqual(["$t", "x", "y"]);
  });

  it("uses the later definition when a name is defined twice", () => {
    const s = statementStatus(`a = Card("A", [gone])\nt = Text("t")\na = Card("A", [t])\nz = Text("z")`, {
      streaming: true,
    });
    expect(s.references("a")).toEqual(["t"]);
    expect(s.isResolved("a")).toBe(true);
  });

  it("does not loop on reference cycles", () => {
    const s = statementStatus(`a = Card("A", [b])\nb = Card("B", [a])\nz = Text("z")`, {
      streaming: true,
    });
    expect(typeof s.isResolved("a")).toBe("boolean");
  });

  it("ignores code fences and comments around the program", () => {
    const s = statementStatus("```openui\nroot = Stack([a]) // the root\na = Text(\"hi\")\n```", {
      streaming: false,
    });
    expect(s.ids).toEqual(["root", "a"]);
    expect(s.isResolved("root")).toBe(true);
  });
});
