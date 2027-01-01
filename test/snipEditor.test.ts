import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { EditorState } from "@codemirror/state";
import { snipField } from "../src/ui/components/snipPreview.ts";
import type { SnipEditorConfig } from "../src/ui/components/snipUi.ts";

const snip: SnipEditorConfig = {
  overlays: {},
  running: false,
  onRun() {},
  onPause() {},
  onClear() {},
};

function makeState(doc: string, anchor: number): EditorState {
  return EditorState.create({
    doc,
    selection: { anchor },
    extensions: [snipField(snip)],
  });
}

function linePos(state: EditorState, line: number, column = 0): number {
  const docLine = state.doc.line(line);
  return docLine.from + Math.min(column, docLine.length);
}

describe("snip box motions", () => {
  const trailing = ["Intro", "```python", "print(1)", "print(2)", "```"].join("\n");

  it("lets a downward motion leave the last line of a trailing snip", () => {
    let state = makeState(trailing, 0);
    state = state.update({ selection: { anchor: linePos(state, 4) } }).state;
    assert.equal(state.doc.lineAt(state.selection.main.head).number, 4);
    const close = state.doc.line(5);
    state = state.update({ selection: { anchor: close.from } }).state;
    assert.equal(state.doc.line(state.doc.lines).text, "");
    assert.equal(state.selection.main.head, state.doc.length);
    assert.equal(state.doc.line(5).text, "```");
  });

  it("lets G land after a trailing snip and add a line to type on", () => {
    let state = makeState(trailing, 0);
    const last = state.doc.line(state.doc.lines);
    state = state.update({ selection: { anchor: last.from } }).state;
    assert.equal(state.doc.toString().endsWith("```\n"), true);
    assert.equal(state.doc.lineAt(state.selection.main.head).number, state.doc.lines);
    assert.equal(state.doc.line(state.doc.lines).text, "");
  });

  it("lets an upward motion leave the first line of a snip", () => {
    let state = makeState(trailing, 0);
    state = state.update({ selection: { anchor: linePos(state, 3) } }).state;
    const open = state.doc.line(2);
    state = state.update({ selection: { anchor: open.from } }).state;
    assert.equal(state.selection.main.head, state.doc.line(1).to);
  });

  it("still steps into a snip when moving onto it from above", () => {
    let state = makeState(trailing, 0);
    const open = state.doc.line(2);
    state = state.update({ selection: { anchor: open.from } }).state;
    assert.equal(state.doc.lineAt(state.selection.main.head).number, 3);
    assert.equal(state.doc.line(3).text, "print(1)");
  });

  it("leaves a snip that is not at the end of the jot", () => {
    const doc = ["```python", "print(1)", "```", "after"].join("\n");
    let state = makeState(doc, 0);
    state = state.update({ selection: { anchor: linePos(state, 2) } }).state;
    const close = state.doc.line(3);
    state = state.update({ selection: { anchor: close.from } }).state;
    assert.equal(state.doc.lineAt(state.selection.main.head).text, "after");
    assert.equal(state.doc.lines, 4);
  });
});

describe("snip editor look", () => {
  it("keeps a long snip card from growing without a scroll cap", () => {
    const css = fs.readFileSync(path.join("src/ui/index.css"), "utf8");
    assert.match(css, /\.jot-cm \.cm-snip-card-code \{[^}]*max-height:\s*22rem/s);
    assert.match(css, /\.jot-cm \.cm-snip-card-code \{[^}]*overflow:\s*auto/s);
    const reading = fs.readFileSync(path.join("src/ui/components/SnipBlock.tsx"), "utf8");
    assert.match(reading, /max-h-\[22rem\] overflow-auto/);
  });

  it("paints the vim cursor and snip selection so the character stays readable", () => {
    const css = fs.readFileSync(path.join("src/ui/index.css"), "utf8");
    assert.match(css, /\.jot-cm \.cm-focused \.cm-vim-cursor/);
    assert.match(css, /background-color:\s*#571e9c !important/);
    assert.match(css, /color:\s*#ffffff !important/);
    assert.match(css, /\.jot-cm \.cm-line\.cm-snip-edit-line \*::selection/);
  });
});
