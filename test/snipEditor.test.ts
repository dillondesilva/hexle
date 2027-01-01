import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { EditorState } from "@codemirror/state";
import { parseFences } from "../src/shared/snips.ts";
import { editWindow, snipField } from "../src/ui/components/snipPreview.ts";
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

  it("lets an upward motion leave a snip that starts the jot", () => {
    const doc = ["```python", "print(1)", "print(2)", "```"].join("\n");
    let state = makeState(doc, 0);
    state = state.update({ selection: { anchor: linePos(state, 2) } }).state;
    const open = state.doc.line(1);
    state = state.update({ selection: { anchor: open.from } }).state;
    assert.equal(state.doc.line(1).text, "");
    assert.equal(state.selection.main.head, 0);
    assert.equal(state.doc.line(2).text, "```python");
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

function longSnip(bodyLines: number): { doc: string; fence: ReturnType<typeof parseFences>[number] } {
  const body = Array.from({ length: bodyLines }, (_, i) => `line_${i + 1} = ${i + 1}`);
  const doc = ["```python", ...body, "```"].join("\n");
  const fence = parseFences(doc)[0];
  assert.ok(fence);
  return { doc, fence };
}

describe("snip edit window", () => {
  it("shows every line of a snip with 16 body lines or fewer", () => {
    const { doc, fence } = longSnip(16);
    const state = makeState(doc, 0);
    const withCursor = state.update({ selection: { anchor: state.doc.line(2).from } }).state;
    assert.deepEqual(editWindow(withCursor, fence), { start: 2, end: 17 });
  });

  it("centres a 16-line window on the cursor in a 40-line snip", () => {
    const { doc, fence } = longSnip(40);
    const first = makeState(doc, 0).update({ selection: { anchor: 0 } }).state;
    const onFirst = first.update({ selection: { anchor: first.doc.line(2).from } }).state;
    assert.deepEqual(editWindow(onFirst, fence), { start: 2, end: 17 });

    const onMiddle = first.update({ selection: { anchor: first.doc.line(21).from } }).state;
    assert.deepEqual(editWindow(onMiddle, fence), { start: 13, end: 28 });

    const onLast = first.update({ selection: { anchor: first.doc.line(41).from } }).state;
    assert.deepEqual(editWindow(onLast, fence), { start: 26, end: 41 });
  });

  it("keeps both ends of a short selection visible when it runs past the window", () => {
    const { doc, fence } = longSnip(40);
    let state = makeState(doc, 0);
    state = state.update({ selection: { anchor: state.doc.line(2).from } }).state;
    assert.deepEqual(editWindow(state, fence), { start: 2, end: 17 });
    state = state.update({
      selection: { anchor: state.doc.line(10).from, head: state.doc.line(20).from },
    }).state;
    const visible = editWindow(state, fence);
    assert.ok(visible.start <= 10 && visible.end >= 20);
    assert.equal(visible.end - visible.start + 1, 16);
  });

  it("follows the head when the selection is longer than 16 lines", () => {
    const { doc, fence } = longSnip(40);
    let state = makeState(doc, 0);
    state = state.update({
      selection: { anchor: state.doc.line(10).from, head: state.doc.line(30).from },
    }).state;
    const visible = editWindow(state, fence);
    assert.deepEqual(visible, { start: 22, end: 37 });
    assert.ok(visible.start > 10);
  });

  it("hides a count of lines that adds up with the window to the body length", () => {
    const { doc, fence } = longSnip(40);
    let state = makeState(doc, 0);
    state = state.update({ selection: { anchor: state.doc.line(21).from } }).state;
    const visible = editWindow(state, fence);
    const bodyLength = fence.closeLine - fence.openLine - 1;
    const above = visible.start - (fence.openLine + 1);
    const below = fence.closeLine - 1 - visible.end;
    assert.equal(above + below + (visible.end - visible.start + 1), bodyLength);
    assert.equal(above, 11);
    assert.equal(below, 13);
  });
});

describe("snip editor look smoke checks", () => {
  it("mentions a max height and overflow on snip cards in the source", () => {
    const css = fs.readFileSync(path.join("src/ui/index.css"), "utf8");
    assert.match(css, /\.jot-cm \.cm-snip-card-code \{[^}]*max-height:\s*22rem/s);
    assert.match(css, /\.jot-cm \.cm-snip-card-code \{[^}]*overflow:\s*auto/s);
    const reading = fs.readFileSync(path.join("src/ui/components/SnipBlock.tsx"), "utf8");
    assert.match(reading, /max-h-\[22rem\] overflow-auto/);
  });

  it("defines vim cursor colours in the vim theme, not a second CSS copy", () => {
    const theme = fs.readFileSync(path.join("src/ui/components/vimMode.ts"), "utf8");
    assert.match(theme, /#571e9c/);
    assert.match(theme, /#ffffff/);
    const css = fs.readFileSync(path.join("src/ui/index.css"), "utf8");
    assert.doesNotMatch(css, /\.jot-cm \.cm-focused \.cm-vim-cursor/);
    assert.match(css, /\.jot-cm \.cm-line\.cm-snip-edit-line \*::selection/);
  });
});
