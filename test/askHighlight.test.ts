import "./setup-dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EditorView } from "@codemirror/view";
import { JotEditor } from "../src/ui/components/JotEditor.tsx";
import type { SnipEditorConfig } from "../src/ui/components/snipUi.ts";

const snip: SnipEditorConfig = {
  overlays: {},
  running: false,
  onRun() {},
  onPause() {},
  onClear() {},
};

interface Ask {
  path: string;
  startLine?: number;
  endLine?: number;
  passage: string;
}

function Harness({ body: initial, asks }: { body: string; asks: Ask[] }) {
  const [body, setBody] = useState(initial);
  const [title, setTitle] = useState("Ask jot");
  return createElement(JotEditor, {
    slug: "ask",
    title,
    body,
    isDirty: false,
    isSaving: false,
    saveError: null,
    lastSavedAt: null,
    onTitleChange: setTitle,
    onBodyChange: setBody,
    onSave: async () => "ask",
    onAskAgent: async (ask) => {
      asks.push(ask);
    },
    onAttachToTerminal: async () => {},
    onNewDiagram() {},
    onEditDiagram() {},
    snip,
  });
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function render(element: ReactElement) {
  // jsdom has no layout, so CodeMirror cannot place the Ask button without a box.
  EditorView.prototype.coordsAtPos = () => ({ left: 24, right: 96, top: 24, bottom: 40 });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(element);
  await tick();
}

async function tick() {
  await new Promise((resolve) => setTimeout(resolve, 40));
}

function editorView(): EditorView {
  const editor = document.querySelector(".cm-editor");
  assert.ok(editor, "editor should stay mounted");
  const view = EditorView.findFromDOM(editor as HTMLElement);
  assert.ok(view, "CodeMirror view");
  return view;
}

function askButton(): HTMLButtonElement | null {
  return document.querySelector("[data-ask-agent] button");
}

async function selectRange(from: number, to: number) {
  const view = editorView();
  view.dispatch({ selection: { anchor: from, head: to } });
  await tick();
}

async function askAboutSelection() {
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: "A", code: "KeyA", ctrlKey: true, shiftKey: true, bubbles: true })
  );
  await tick();
}

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
});

describe("ask highlight", () => {
  it("clears a deleted highlight so Ask can show for a later selection", async () => {
    const asks: Ask[] = [];
    const body = "Keep this passage. And this other sentence.";
    await render(createElement(Harness, { body, asks }));

    const firstFrom = body.indexOf("Keep this passage.");
    const firstTo = firstFrom + "Keep this passage.".length;
    await selectRange(firstFrom, firstTo);
    await askAboutSelection();
    assert.equal(asks.length, 1);
    assert.equal(document.querySelector(".cm-jot-comment-range")?.textContent, "Keep this passage.");

    const view = editorView();
    view.dispatch({ changes: { from: firstFrom, to: firstTo, insert: "" }, userEvent: "delete" });
    await tick();
    assert.equal(document.querySelector(".cm-jot-comment-range"), null);

    const next = editorView().state.doc.toString();
    const secondFrom = next.indexOf("And this other sentence.");
    await selectRange(secondFrom, secondFrom + "And this other sentence.".length);
    assert.ok(askButton(), "Ask should show again after the highlighted passage is deleted");
  });

  it("leaves the line range out when a reading-view selection cannot be matched", async () => {
    const asks: Ask[] = [];
    // The same phrase twice, with the same neighbours, so the source span stays ambiguous.
    // Reading view drops the markers, so the selected text is not in the source.
    const body = "Hello **world**.";
    await render(createElement(Harness, { body, asks }));
    const toggle = document.querySelector('[aria-label="Toggle reading view"]') as HTMLButtonElement | null;
    assert.ok(toggle);
    toggle.click();
    await tick();

    const preview = document.querySelector(".jot-markdown p");
    assert.ok(preview);
    assert.equal(preview.textContent, "Hello world.");
    const range = document.createRange();
    range.selectNodeContents(preview);
    const selection = window.getSelection();
    assert.ok(selection);
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await tick();

    await askAboutSelection();
    assert.equal(asks.length, 1);
    assert.equal(asks[0]?.passage, "Hello world.");
    assert.equal(asks[0]?.startLine, undefined);
    assert.equal(asks[0]?.endLine, undefined);
  });
});
