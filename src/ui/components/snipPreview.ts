import { StateEffect, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { highlightCode } from "@lezer/highlight";
import { StyleModule } from "style-mod";
import { isRunnableLanguage, parseFences, snipKey, type SnipFence, type SnipResult } from "@shared/snips";
import { codeHighlight, loadLanguage } from "../lib/code";
import type { SnipEditorConfig, SnipFenceRef, SnipOverlay } from "./snipUi";

function overlayFor(config: SnipEditorConfig, openLine: number, fenceBody: string): SnipOverlay | undefined {
  return config.overlays[snipKey(openLine, fenceBody)];
}

/** Lucide-style icons for the write-view Run, Pause and Clear controls. */
function snipIcon(kind: "play" | "pause" | "clear"): string {
  const paths =
    kind === "play"
      ? '<polygon points="6 3 20 12 6 21 6 3"/>'
      : kind === "pause"
        ? '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>'
        : '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

function errorLines(result: SnipResult | null | undefined): number[] {
  if (!result) return [];
  return result.errors.map((err) => err.line).filter((line): line is number => typeof line === "number");
}

/** True when the closing fence is actually written, not just the end of the jot. */
function fenceIsClosed(state: EditorState, fence: SnipFence): boolean {
  if (fence.closeLine <= fence.openLine || fence.closeLine > state.doc.lines) return false;
  const open = /^( {0,3})(`{3,}|~{3,})/.exec(state.doc.line(fence.openLine).text);
  const close = /^( {0,3})(`{3,}|~{3,})\s*$/.exec(state.doc.line(fence.closeLine).text);
  return Boolean(open && close && close[2][0] === open[2][0] && close[2].length >= open[2].length);
}

/**
 * A half-edited closer can make the next fence's ``` close this block.
 * Folding then would hide the lines in between, so keep the source visible.
 */
function fenceSafeToFold(state: EditorState, fence: SnipFence): boolean {
  if (!fenceIsClosed(state, fence)) return false;
  for (let lineNo = fence.openLine + 1; lineNo < fence.closeLine; lineNo++) {
    const text = state.doc.line(lineNo).text;
    if (/^( {0,3})(`{1,}|~{1,})/.test(text)) return false;
  }
  return true;
}

function selectionTouches(state: EditorState, from: number, to: number): boolean {
  const sel = state.selection.main;
  return sel.from <= to && sel.to >= from;
}

function fillHighlightedCode(
  host: HTMLElement,
  code: string,
  languageName: string,
  highlightLines: Set<number>,
  alive: { current: boolean }
) {
  const paint = (language: Awaited<ReturnType<typeof loadLanguage>>) => {
    if (!alive.current) return;
    host.replaceChildren();
    const lines: HTMLElement[] = [];
    const ensureLine = () => {
      const line = document.createElement("span");
      line.className = highlightLines.has(lines.length + 1) ? "cm-snip-card-line cm-snip-card-line-error" : "cm-snip-card-line";
      host.appendChild(line);
      lines.push(line);
      return line;
    };
    let line = ensureLine();
    const pushText = (text: string, classes?: string) => {
      if (!text) return;
      if (classes) {
        const span = document.createElement("span");
        span.className = classes;
        span.textContent = text;
        line.appendChild(span);
      } else {
        line.appendChild(document.createTextNode(text));
      }
    };
    if (language) {
      highlightCode(
        code,
        language.parser.parse(code),
        codeHighlight,
        (text, classes) => pushText(text, classes),
        () => {
          if (!line.childNodes.length) line.appendChild(document.createTextNode(" "));
          line = ensureLine();
        }
      );
    } else {
      const parts = code.split("\n");
      parts.forEach((part, i) => {
        pushText(part);
        if (i < parts.length - 1) {
          if (!line.childNodes.length) line.appendChild(document.createTextNode(" "));
          line = ensureLine();
        }
      });
    }
    if (!line.childNodes.length) line.appendChild(document.createTextNode(" "));
  };

  paint(null);
  if (codeHighlight.module) StyleModule.mount(document, codeHighlight.module);
  void loadLanguage(languageName).then((lang) => paint(lang));
}

function makeRunButton(
  active: boolean,
  running: boolean,
  onRun: () => void,
  onPause: () => void
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = active ? "cm-snip-run cm-snip-pause" : "cm-snip-run";
  button.innerHTML = snipIcon(active ? "pause" : "play");
  button.disabled = running && !active;
  button.title = active
    ? "Pause this snip"
    : running
      ? "A snip is already running on this jot"
      : "Run this block with your agent";
  button.setAttribute("aria-label", active ? "Pause this snip" : "Run this block");
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (active) onPause();
    else if (!running) onRun();
  };
  return button;
}

class SnipRunWidget extends WidgetType {
  constructor(
    readonly fence: SnipFenceRef,
    readonly running: boolean,
    readonly active: boolean,
    readonly onRun: (fence: SnipFenceRef) => void,
    readonly onPause: () => void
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
    wrap.appendChild(makeRunButton(this.active, this.running, () => this.onRun(this.fence), this.onPause));
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

class SnipCardWidget extends WidgetType {
  readonly alive = { current: true };

  constructor(
    readonly fence: SnipFenceRef,
    readonly editAt: number,
    readonly running: boolean,
    readonly active: boolean,
    readonly overlay: SnipOverlay | undefined,
    readonly onRun: (fence: SnipFenceRef) => void,
    readonly onPause: () => void,
    readonly onClear: (fence: SnipFenceRef) => void
  ) {
    super();
  }

  eq(other: SnipCardWidget) {
    return (
      other.fence.openLine === this.fence.openLine &&
      other.fence.fenceBody === this.fence.fenceBody &&
      other.fence.language === this.fence.language &&
      other.editAt === this.editAt &&
      other.running === this.running &&
      other.active === this.active &&
      JSON.stringify(other.overlay) === JSON.stringify(this.overlay)
    );
  }

  toDOM(view: EditorView) {
    const card = document.createElement("div");
    card.className = "cm-snip-card";
    card.title = "Click to edit";

    const head = document.createElement("div");
    head.className = "cm-snip-card-head";
    const lang = document.createElement("span");
    lang.className = "cm-snip-card-lang";
    lang.textContent = this.fence.language;
    head.append(lang, makeRunButton(this.active, this.running, () => this.onRun(this.fence), this.onPause));
    card.appendChild(head);

    const code = document.createElement("code");
    code.className = "cm-snip-card-code";
    const highlight = new Set(errorLines(this.overlay?.result));
    fillHighlightedCode(code, this.fence.fenceBody, this.fence.language, highlight, this.alive);
    card.appendChild(code);

    if (this.overlay) {
      const result = document.createElement("div");
      result.className = "cm-snip-card-result";
      result.appendChild(renderOverlayDom(this.overlay, this.fence, this.onClear));
      card.appendChild(result);
    }

    card.onmousedown = (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.editAt } });
      view.focus();
    };
    return card;
  }

  destroy() {
    this.alive.current = false;
  }

  ignoreEvent() {
    return false;
  }
}

class SnipResultWidget extends WidgetType {
  constructor(
    readonly overlay: SnipOverlay,
    readonly fence: SnipFenceRef,
    readonly onClear: (fence: SnipFenceRef) => void
  ) {
    super();
  }

  eq(other: SnipResultWidget) {
    return JSON.stringify(other.overlay) === JSON.stringify(this.overlay);
  }

  toDOM() {
    const wrap = document.createElement("div");
    wrap.className = "cm-snip-result";
    wrap.appendChild(renderOverlayDom(this.overlay, this.fence, this.onClear));
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

function renderOverlayDom(
  overlay: SnipOverlay,
  fence: SnipFenceRef,
  onClear: (fence: SnipFenceRef) => void
): HTMLElement {
  const box = document.createElement("div");
  if (overlay.running) {
    box.className = "cm-snip-status";
    box.textContent = "Running this snip…";
    return box;
  }
  const head = document.createElement("div");
  head.className = "cm-snip-result-head";
  const title = document.createElement("p");
  title.className = overlay.message || overlay.result?.status === "error" ? "cm-snip-result-title cm-snip-status-error" : "cm-snip-result-title";
  title.textContent = overlay.message
    ? "Couldn't run this snip"
    : overlay.result?.status === "ok" && overlay.result.errors.length === 0
      ? "Ran successfully"
      : "Snip result";
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "cm-snip-clear";
  clear.innerHTML = snipIcon("clear");
  clear.title = "Clear this result";
  clear.setAttribute("aria-label", "Clear this result");
  clear.onmousedown = (e) => e.preventDefault();
  clear.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClear(fence);
  };
  head.append(title, clear);
  box.appendChild(head);
  if (overlay.message) {
    const message = document.createElement("p");
    message.className = "cm-snip-status cm-snip-status-error";
    message.textContent = overlay.message;
    box.appendChild(message);
    return box;
  }
  const result = overlay.result;
  if (!result) return box;
  if (result.summary && !(result.status === "ok" && result.errors.length === 0 && result.summary === "Ran successfully.")) {
    const summary = document.createElement("p");
    summary.className = result.errors.length > 0 ? "cm-snip-summary" : "cm-snip-status";
    summary.textContent = result.summary;
    box.appendChild(summary);
  } else if (result.status === "ok" && result.errors.length === 0 && result.summary) {
    const summary = document.createElement("p");
    summary.className = "cm-snip-ok";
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
    // Fold only a finished fence the cursor is not in, so typing the body or the closer stays editable
    if (fenceSafeToFold(state, fence) && !selectionTouches(state, open.from, close.to)) {
      const editAt = fence.openLine < state.doc.lines ? state.doc.line(fence.openLine + 1).from : open.from;
      decorations.push(
        Decoration.replace({
          widget: new SnipCardWidget(
            ref,
            editAt,
            config.running,
            Boolean(overlay?.running),
            overlay,
            config.onRun,
            config.onPause,
            config.onClear
          ),
          block: true,
        }).range(open.from, close.to)
      );
      continue;
    }
    decorations.push(
      Decoration.widget({
        widget: new SnipRunWidget(ref, config.running, Boolean(overlay?.running), config.onRun, config.onPause),
        side: 1,
      }).range(open.to)
    );
    if (overlay) {
      decorations.push(
        Decoration.widget({
          widget: new SnipResultWidget(overlay, ref, config.onClear),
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
      if (config === value.config && !tr.docChanged && !tr.selection) return value;
      return { config, decorations: buildSnipDecorations(tr.state, config) };
    },
    provide: (field) => EditorView.decorations.from(field, (v) => v.decorations),
  });
}
