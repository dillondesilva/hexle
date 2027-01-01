import "./setup-dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createElement, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { undo, redo } from "@codemirror/commands";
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

interface HarnessProps {
  slug?: string | null;
  body?: string;
  vim?: boolean;
  onBody?: (body: string) => void;
}

function Harness({ slug = "alpha", body: initial = "Alpha original body.", vim = false, onBody }: HarnessProps) {
  const [currentSlug, setCurrentSlug] = useState(slug);
  const [body, setBody] = useState(initial);
  const [title, setTitle] = useState(currentSlug === "beta" ? "Beta jot" : "Alpha jot");
  (Harness as unknown as { setDoc?: (next: { slug?: string | null; body?: string; title?: string }) => void }).setDoc = (
    next
  ) => {
    if (next.slug !== undefined) setCurrentSlug(next.slug);
    if (next.body !== undefined) setBody(next.body);
    if (next.title !== undefined) setTitle(next.title);
  };
  return createElement(JotEditor, {
    slug: currentSlug,
    title,
    body,
    isDirty: false,
    isSaving: false,
    saveError: null,
    lastSavedAt: null,
    onTitleChange: setTitle,
    onBodyChange: (next: string) => {
      setBody(next);
      onBody?.(next);
    },
    onSave: async () => currentSlug,
    onAttachToTerminal: async () => {},
    onNewDiagram() {},
    onEditDiagram() {},
    snip,
    vim,
  });
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function render(element: ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(element);
  await tick();
}

async function tick() {
  await new Promise((resolve) => setTimeout(resolve, 30));
}

function editorView(): EditorView {
  const editor = document.querySelector(".cm-editor");
  assert.ok(editor, "editor should stay mounted");
  const view = EditorView.findFromDOM(editor as HTMLElement);
  assert.ok(view, "CodeMirror view");
  return view;
}

function editorText() {
  return editorView().state.doc.toString();
}

async function typeText(text: string) {
  const view = editorView();
  view.dispatch({
    changes: { from: view.state.doc.length, insert: text },
    selection: { anchor: view.state.doc.length + text.length },
    userEvent: "input.type",
  });
  await tick();
}

async function pauseUndoGroup() {
  await new Promise((resolve) => setTimeout(resolve, 550));
}

async function toggleReading() {
  const button = document.querySelector('[aria-label="Toggle reading view"]') as HTMLButtonElement | null;
  assert.ok(button);
  button.click();
  await tick();
}

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
});

describe("jot editor undo", () => {
  it("keeps undo and redo after a preview round-trip", async () => {
    await render(createElement(Harness));
    await typeText(" AAA");
    await pauseUndoGroup();
    await typeText(" BBB");
    assert.equal(editorText(), "Alpha original body. AAA BBB");
    await toggleReading();
    assert.equal(document.querySelector(".cm-editor") !== null, true);
    await toggleReading();
    const view = editorView();
    undo(view);
    await tick();
    assert.equal(editorText(), "Alpha original body. AAA");
    undo(view);
    await tick();
    assert.equal(editorText(), "Alpha original body.");
    redo(view);
    await tick();
    assert.equal(editorText(), "Alpha original body. AAA");
  });

  it("only undoes typing done after returning from preview", async () => {
    await render(createElement(Harness));
    await typeText(" OLD");
    await toggleReading();
    await toggleReading();
    await pauseUndoGroup();
    await typeText(" NEW");
    undo(editorView());
    await tick();
    assert.equal(editorText(), "Alpha original body. OLD");
    undo(editorView());
    await tick();
    assert.equal(editorText(), "Alpha original body.");
  });

  it("does not paste another jot's body on Ctrl+Z after a jot switch", async () => {
    await render(createElement(Harness));
    await typeText(" ALPHAEDIT");
    (Harness as unknown as { setDoc: (next: { slug?: string | null; body?: string; title?: string }) => void }).setDoc({
      slug: "beta",
      body: "Beta original body.",
      title: "Beta jot",
    });
    await tick();
    await tick();
    assert.equal(editorText(), "Beta original body.");
    undo(editorView());
    await tick();
    assert.equal(editorText(), "Beta original body.");
  });

  it("does not restore stale text after a disk reload", async () => {
    await render(createElement(Harness));
    await typeText(" LOCAL");
    (Harness as unknown as { setDoc: (next: { slug?: string | null; body?: string; title?: string }) => void }).setDoc({
      body: "Alpha original body. FROMDISK",
    });
    await tick();
    assert.equal(editorText(), "Alpha original body. FROMDISK");
    undo(editorView());
    await tick();
    assert.equal(editorText(), "Alpha original body. FROMDISK");
  });

  it("undoes an equation inserted in reading view after returning to edit", async () => {
    await render(createElement(Harness));
    await toggleReading();
    const open = document.querySelector('[title="Insert LaTeX equation"]') as HTMLButtonElement | null;
    assert.ok(open);
    open.click();
    await tick();
    const insert = [...document.querySelectorAll("button")].find((button) => button.textContent === "Insert");
    assert.ok(insert, "equation insert button");
    insert.click();
    await tick();
    await toggleReading();
    assert.match(editorText(), /\$\$/);
    undo(editorView());
    await tick();
    assert.equal(editorText(), "Alpha original body.");
  });

  it("keeps vim undo and redo after a preview round-trip", async () => {
    await render(createElement(Harness, { vim: true }));
    const view = editorView();
    view.dispatch({
      changes: { from: view.state.doc.length, insert: " VIMTXT" },
      selection: { anchor: view.state.doc.length + 7 },
      userEvent: "input.type",
    });
    await tick();
    await toggleReading();
    await toggleReading();
    const after = editorView();
    undo(after);
    await tick();
    assert.equal(editorText(), "Alpha original body.");
    redo(after);
    await tick();
    assert.equal(editorText(), "Alpha original body. VIMTXT");
  });
});
