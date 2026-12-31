import { StateEffect, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { isRunnableLanguage, parseFences, snipKey, type SnipResult } from "@shared/snips";
import type { SnipEditorConfig, SnipFenceRef, SnipOverlay } from "./snipUi";

function overlayFor(config: SnipEditorConfig, openLine: number, fenceBody: string): SnipOverlay | undefined {
  return config.overlays[snipKey(openLine, fenceBody)];
}

function errorLines(result: SnipResult | null | undefined): number[] {
  if (!result) return [];
  return result.errors.map((err) => err.line).filter((line): line is number => typeof line === "number");
}

class SnipRunWidget extends WidgetType {
  constructor(
    readonly fence: SnipFenceRef,
    readonly running: boolean,
    readonly active: boolean,
    readonly onRun: (fence: SnipFenceRef) => void
  ) {
    super();
  }

  eq(other: SnipRunWidget) {
    return (
      other.fence.openLine === this.fence.openLine &&
      other.fence.fenceBody === this.fence.fenceBody &&
      other.fence.language === this.fence.language &&
      other.running === this.running &&
      other.active === this.active
    );
  }

  toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-snip-runbar";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-snip-run";
    button.textContent = this.active ? "Running…" : "Run";
    button.disabled = this.running;
    button.title = this.running ? "A snip is already running on this jot" : "Run this block with your agent";
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.running) this.onRun(this.fence);
    };
    wrap.appendChild(button);
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

class SnipResultWidget extends WidgetType {
  constructor(readonly overlay: SnipOverlay) {
    super();
  }

  eq(other: SnipResultWidget) {
    return JSON.stringify(other.overlay) === JSON.stringify(this.overlay);
  }

  toDOM() {
    const wrap = document.createElement("div");
    wrap.className = "cm-snip-result";
    wrap.appendChild(renderOverlayDom(this.overlay));
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

function renderOverlayDom(overlay: SnipOverlay): HTMLElement {
  const box = document.createElement("div");
  if (overlay.running) {
    box.className = "cm-snip-status";
    box.textContent = "Running this snip…";
    return box;
  }
  if (overlay.message) {
    box.className = "cm-snip-status cm-snip-status-error";
    box.textContent = overlay.message;
    return box;
  }
  const result = overlay.result;
  if (!result) {
    box.className = "cm-snip-status";
    return box;
  }
  if (result.status === "ok" && result.errors.length === 0) {
    const ok = document.createElement("p");
    ok.className = "cm-snip-ok";
    ok.textContent = result.summary || "Ran successfully.";
    box.appendChild(ok);
  } else if (result.summary) {
    const summary = document.createElement("p");
    summary.className = result.errors.length > 0 ? "cm-snip-summary" : "cm-snip-status cm-snip-status-error";
    summary.textContent = result.summary;
    box.appendChild(summary);
  }
  for (const err of result.errors) {
    const line = document.createElement("p");
    line.className = "cm-snip-error";
    line.textContent = err.line ? `Line ${err.line}: ${err.message}` : err.message;
    box.appendChild(line);
  }
  appendNotes(box, "Suggestion", result.suggestions);
  appendNotes(box, "Consequence", result.consequences);
  return box;
}

function appendNotes(box: HTMLElement, label: string, items: string[]) {
  for (const item of items) {
    const line = document.createElement("p");
    line.className = "cm-snip-note";
    line.textContent = `${label}: ${item}`;
    box.appendChild(line);
  }
}

function buildSnipDecorations(state: EditorState, config: SnipEditorConfig): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const fences = parseFences(state.doc.toString());
  for (const fence of fences) {
    if (!isRunnableLanguage(fence.language)) continue;
    const open = state.doc.line(Math.min(fence.openLine, state.doc.lines));
    const close = state.doc.line(Math.min(fence.closeLine, state.doc.lines));
    const overlay = overlayFor(config, fence.openLine, fence.body);
    const ref: SnipFenceRef = { language: fence.language, fenceBody: fence.body, openLine: fence.openLine };
    decorations.push(
      Decoration.widget({
        widget: new SnipRunWidget(ref, config.running, Boolean(overlay?.running), config.onRun),
        side: 1,
      }).range(open.to)
    );
    if (overlay) {
      decorations.push(
        Decoration.widget({
          widget: new SnipResultWidget(overlay),
          block: true,
          side: 1,
        }).range(close.to)
      );
      const bodyLineCount = fence.closeLine - fence.openLine - 1;
      for (const line of errorLines(overlay.result)) {
        if (line < 1 || line > bodyLineCount) continue;
        const docLine = state.doc.line(fence.openLine + line);
        decorations.push(Decoration.line({ class: "cm-snip-error-line" }).range(docLine.from));
      }
    }
  }
  return Decoration.set(decorations, true);
}

export const setSnipConfig = StateEffect.define<SnipEditorConfig>();

/** Run controls and result overlays on language-tagged fences in the jot editor. */
export function snipField(initial: SnipEditorConfig) {
  return StateField.define<{ config: SnipEditorConfig; decorations: DecorationSet }>({
    create: (state) => ({ config: initial, decorations: buildSnipDecorations(state, initial) }),
    update(value, tr) {
      let config = value.config;
      for (const effect of tr.effects) if (effect.is(setSnipConfig)) config = effect.value;
      if (config === value.config && !tr.docChanged) return value;
      return { config, decorations: buildSnipDecorations(tr.state, config) };
    },
    provide: (field) => EditorView.decorations.from(field, (v) => v.decorations),
  });
}
