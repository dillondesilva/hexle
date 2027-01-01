import "./setup-dom.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { EditorState } from "@codemirror/state";
import { codeBlockPreview } from "../src/ui/components/codeBlockPreview.ts";

function makeState(doc: string, anchor = 0): EditorState {
  return EditorState.create({
    doc,
    selection: { anchor },
    extensions: [codeBlockPreview],
  });
}

function lineClasses(state: EditorState, line: number): string {
  const from = state.doc.line(line).from;
  let found = "";
  state.field(codeBlockPreview).between(from, from, (_a, _b, deco) => {
    const cls = deco.spec.class;
    if (typeof cls === "string" && cls.includes("cm-jot-code-line")) found = cls;
  });
  return found;
}

function longFence(bodyLines: number): string {
  const body = Array.from({ length: bodyLines }, (_, i) => `line_${i + 1} = ${i + 1}`);
  return ["```python", ...body, "```"].join("\n");
}

describe("edit-mode code blocks", () => {
  it("keeps the fence, body and closer visible as a plain block", () => {
    const doc = ["Intro", "```python", "print(1)", "print(2)", "```", "after"].join("\n");
    const state = makeState(doc, 0);
    assert.equal(state.doc.line(2).text, "```python");
    assert.equal(state.doc.line(5).text, "```");
    assert.match(lineClasses(state, 2), /cm-jot-code-open/);
    assert.match(lineClasses(state, 3), /cm-jot-code-line/);
    assert.match(lineClasses(state, 5), /cm-jot-code-close/);
    assert.equal(lineClasses(state, 1), "");
  });

  it("styles every line of a 40-line block, with no hidden window", () => {
    const state = makeState(longFence(40), 0);
    assert.equal(state.doc.lines, 42);
    for (let line = 1; line <= 42; line++) {
      assert.match(lineClasses(state, line), /cm-jot-code-line/, `line ${line} should stay visible`);
    }
    let replaced = 0;
    state.field(codeBlockPreview).between(0, state.doc.length, (_from, _to, deco) => {
      if (deco.spec.widget && deco.startSide < 0) replaced++;
    });
    assert.equal(replaced, 0);
  });

  it("does not cap the editor block height or give it an inner scroll", () => {
    const css = fs.readFileSync(path.join("src/ui/index.css"), "utf8");
    assert.match(css, /\.jot-cm \.cm-line\.cm-jot-code-line \{/);
    assert.doesNotMatch(css, /cm-snip-edit-line/);
    assert.doesNotMatch(css, /cm-snip-card-code/);
    const block = css.slice(css.indexOf(".jot-cm .cm-line.cm-jot-code-line"));
    assert.doesNotMatch(block.slice(0, 400), /max-height/);
    assert.doesNotMatch(block.slice(0, 400), /overflow:\s*auto/);
  });
});

describe("preview snips", () => {
  it("keeps the reading-view snip card capped and scrollable", () => {
    const reading = fs.readFileSync(path.join("src/ui/components/SnipBlock.tsx"), "utf8");
    assert.match(reading, /max-h-\[22rem\] overflow-auto/);
  });

  it("defines vim cursor colours in the vim theme, not a second CSS copy", () => {
    const theme = fs.readFileSync(path.join("src/ui/components/vimMode.ts"), "utf8");
    assert.match(theme, /#571e9c/);
    assert.match(theme, /#ffffff/);
    const css = fs.readFileSync(path.join("src/ui/index.css"), "utf8");
    assert.doesNotMatch(css, /\.jot-cm \.cm-focused \.cm-vim-cursor/);
    assert.match(css, /\.jot-cm \.cm-line\.cm-jot-code-line \*::selection/);
  });
});
