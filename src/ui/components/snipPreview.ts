import { EditorSelection, EditorState, Prec, StateEffect, StateField, Transaction, type Range, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import { highlightCode } from "@lezer/highlight";
import { StyleModule } from "style-mod";
import { isRunnableLanguage, parseFences, snipKey, type SnipFence, type SnipResult } from "@shared/snips";
import { codeHighlight, loadLanguage } from "../lib/code";
import { openTrailingLine } from "./trailingLine";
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

/** Wraps a block widget so its spacing is padding: CodeMirror can't measure margins, and arrow keys then land on the wrong line. */
function spacedBlock(inner: HTMLElement, className: string): HTMLElement {
  const outer = document.createElement("div");
  outer.className = className;
  outer.appendChild(inner);
  return outer;
}

function errorLines(result: SnipResult | null | undefined): number[] {
  if (!result) return [];
  return result.errors.map((err) => err.line).filter((line): line is number => typeof line === "number");
}

/** True when the closing fence is actually written, not just the end of the jot. */
function fenceIsClosed(doc: EditorState["doc"], fence: SnipFence): boolean {
  if (fence.closeLine <= fence.openLine || fence.closeLine > doc.lines) return false;
  const open = /^( {0,3})(`{3,}|~{3,})/.exec(doc.line(fence.openLine).text);
  const close = /^( {0,3})(`{3,}|~{3,})\s*$/.exec(doc.line(fence.closeLine).text);
  return Boolean(open && close && close[2][0] === open[2][0] && close[2].length >= open[2].length);
}

/** An odd number of fence lines means a closer is missing, so a later ``` may have closed the wrong block. */
function fenceMarkersBalanced(doc: EditorState["doc"]): boolean {
  let count = 0;
  for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
    if (/^( {0,3})(`{3,}|~{3,})/.test(doc.line(lineNo).text)) count++;
  }
  return count % 2 === 0;
}

/**
 * A half-edited closer can make the next fence's ``` close this block.
 * Folding then would hide the lines in between, so keep the source visible.
 */
function fenceSafeToFold(doc: EditorState["doc"], fence: SnipFence): boolean {
  if (!fenceMarkersBalanced(doc) || !fenceIsClosed(doc, fence)) return false;
  for (let lineNo = fence.openLine + 1; lineNo < fence.closeLine; lineNo++) {
    const text = doc.line(lineNo).text;
    if (/^( {0,3})(`{1,}|~{1,})/.test(text)) return false;
  }
  return true;
}

function selectionTouches(state: EditorState, from: number, to: number): boolean {
  const sel = state.selection.main;
  return sel.from <= to && sel.to >= from;
}

function bodyRange(doc: EditorState["doc"], fence: SnipFence): { from: number; to: number } | null {
  if (fence.closeLine <= fence.openLine + 1 || fence.closeLine > doc.lines) return null;
  return {
    from: doc.line(fence.openLine + 1).from,
    to: doc.line(fence.closeLine - 1).to,
  };
}

/** Visible body lines while editing a long snip, so the box stays on screen. */
const SNIP_EDIT_MAX_LINES = 16;

export function editWindow(state: EditorState, fence: SnipFence): { start: number; end: number } {
  const first = fence.openLine + 1;
  const last = fence.closeLine - 1;
  if (last - first + 1 <= SNIP_EDIT_MAX_LINES) return { start: first, end: last };
  const sel = state.selection.main;
  const headLine = Math.min(last, Math.max(first, state.doc.lineAt(sel.head).number));
  const anchorLine = Math.min(last, Math.max(first, state.doc.lineAt(sel.anchor).number));
  let start = Math.max(first, headLine - Math.floor(SNIP_EDIT_MAX_LINES / 2));
  let end = Math.min(last, start + SNIP_EDIT_MAX_LINES - 1);
  start = Math.max(first, end - SNIP_EDIT_MAX_LINES + 1);
  const selStart = Math.min(anchorLine, headLine);
  const selEnd = Math.max(anchorLine, headLine);
  if (selEnd - selStart + 1 <= SNIP_EDIT_MAX_LINES) {
    if (selStart < start) {
      start = selStart;
      end = Math.min(last, start + SNIP_EDIT_MAX_LINES - 1);
    }
    if (selEnd > end) {
      end = selEnd;
      start = Math.max(first, end - SNIP_EDIT_MAX_LINES + 1);
    }
  }
  return { start, end };
}

function selectionInBody(state: EditorState, body: { from: number; to: number }): boolean {
  const sel = state.selection.main;
  return sel.from >= body.from && sel.to <= body.to;
}

/** The closed snip whose code the cursor is editing, if the box is open. */
function editingBox(state: EditorState): { fence: SnipFence; body: { from: number; to: number } } | null {
  for (const fence of parseFences(state.doc.toString())) {
    if (!isRunnableLanguage(fence.language) || !fenceSafeToFold(state.doc, fence)) continue;
    const body = bodyRange(state.doc, fence);
    if (body && selectionInBody(state, body)) return { fence, body };
  }
  return null;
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

class SnipHeadWidget extends WidgetType {
  constructor(
    readonly fence: SnipFenceRef,
    readonly bodyFrom: number,
    readonly running: boolean,
    readonly active: boolean,
    readonly onRun: (fence: SnipFenceRef) => void,
    readonly onPause: () => void
  ) {
    super();
  }

  eq(other: SnipHeadWidget) {
    return (
      other.fence.openLine === this.fence.openLine &&
      other.fence.fenceBody === this.fence.fenceBody &&
      other.fence.language === this.fence.language &&
      other.bodyFrom === this.bodyFrom &&
      other.running === this.running &&
      other.active === this.active
    );
  }

  toDOM(view: EditorView) {
    const head = document.createElement("div");
    head.className = "cm-snip-card-head cm-snip-edit-head";
    const lang = document.createElement("span");
    lang.className = "cm-snip-card-lang";
    lang.textContent = this.fence.language;
    head.append(lang, makeRunButton(this.active, this.running, () => this.onRun(this.fence), this.onPause));
    head.onmousedown = (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.bodyFrom } });
      view.focus();
    };
    return spacedBlock(head, "cm-snip-edit-head-gap");
  }

  ignoreEvent() {
    return false;
  }
}

class SnipHiddenWidget extends WidgetType {
  constructor(
    readonly count: number,
    readonly toward: number
  ) {
    super();
  }

  eq(other: SnipHiddenWidget) {
    return other.count === this.count && other.toward === this.toward;
  }

  toDOM(view: EditorView) {
    const row = document.createElement("div");
    row.className = "cm-snip-edit-more";
    row.textContent = this.count === 1 ? "1 more line" : `${this.count} more lines`;
    row.onmousedown = (e) => {
      e.preventDefault();
      const pos = Math.min(this.toward, view.state.doc.length);
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
      view.focus();
    };
    return spacedBlock(row, "cm-snip-edit-more-gap");
  }

  ignoreEvent() {
    return false;
  }
}

class SnipFootWidget extends WidgetType {
  eq() {
    return true;
  }

  toDOM(view: EditorView) {
    const foot = document.createElement("div");
    foot.className = "cm-snip-edit-foot";
    foot.onmousedown = (e) => {
      e.preventDefault();
      const box = editingBox(view.state);
      if (box) view.dispatch({ selection: { anchor: box.body.to } });
      view.focus();
    };
    return spacedBlock(foot, "cm-snip-edit-foot-gap");
  }

  ignoreEvent() {
    return false;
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
      const codeEl = card.querySelector(".cm-snip-card-code");
      // Leave the scrollbar alone so a long card can be scrolled without opening it
      if (codeEl instanceof HTMLElement && e.target instanceof Node && codeEl.contains(e.target)) {
        const rect = codeEl.getBoundingClientRect();
        if (e.clientX >= rect.left + codeEl.clientWidth) return;
        if (e.clientY >= rect.top + codeEl.clientHeight) return;
      }
      e.preventDefault();
      const line = view.state.doc.lineAt(Math.min(this.editAt, view.state.doc.length));
      // An empty fence has no body line yet, so make one to type on
      if (this.editAt === line.from && /^( {0,3})(`{3,}|~{3,})\s*$/.test(line.text)) {
        view.dispatch({
          changes: { from: line.from, insert: "\n" },
          selection: { anchor: line.from },
        });
      } else {
        view.dispatch({ selection: { anchor: this.editAt } });
      }
      view.focus();
    };
    return spacedBlock(card, "cm-snip-card-gap");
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
    return spacedBlock(wrap, "cm-snip-result-gap");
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
    const body = bodyRange(state.doc, fence);
    const safe = fenceSafeToFold(state.doc, fence);
    // Fold only a finished fence the cursor is not in, so an unfinished closer stays editable
    if (safe && !selectionTouches(state, open.from, close.to)) {
      const editAt = body ? body.from : close.from;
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
    // Cursor in the code: keep the box, hide the fence markers, and edit the body lines
    if (safe && body && selectionInBody(state, body)) {
      decorations.push(
        Decoration.replace({
          widget: new SnipHeadWidget(
            ref,
            body.from,
            config.running,
            Boolean(overlay?.running),
            config.onRun,
            config.onPause
          ),
          block: true,
        }).range(open.from, open.to)
      );
      const errors = new Set(errorLines(overlay?.result));
      const visible = editWindow(state, fence);
      if (visible.start > fence.openLine + 1) {
        const hiddenFrom = state.doc.line(fence.openLine + 1).from;
        const hiddenTo = state.doc.line(visible.start - 1).to;
        decorations.push(
          Decoration.replace({
            widget: new SnipHiddenWidget(visible.start - fence.openLine - 1, state.doc.line(visible.start - 1).from),
            block: true,
          }).range(hiddenFrom, hiddenTo)
        );
      }
      for (let lineNo = visible.start; lineNo <= visible.end; lineNo++) {
        const docLine = state.doc.line(lineNo);
        const first = lineNo === fence.openLine + 1;
        const last = lineNo === fence.closeLine - 1;
        const error = errors.has(lineNo - fence.openLine);
        decorations.push(
          Decoration.line({
            class: [
              "cm-snip-edit-line",
              first ? "cm-snip-edit-first" : "",
              last ? "cm-snip-edit-last" : "",
              error ? "cm-snip-error-line" : "",
            ]
              .filter(Boolean)
              .join(" "),
          }).range(docLine.from)
        );
      }
      if (visible.end < fence.closeLine - 1) {
        const hiddenFrom = state.doc.line(visible.end + 1).from;
        const hiddenTo = state.doc.line(fence.closeLine - 1).to;
        decorations.push(
          Decoration.replace({
            widget: new SnipHiddenWidget(fence.closeLine - 1 - visible.end, state.doc.line(visible.end + 1).from),
            block: true,
          }).range(hiddenFrom, hiddenTo)
        );
      }
      decorations.push(
        Decoration.replace({
          widget: new SnipFootWidget(),
          block: true,
        }).range(close.from, close.to)
      );
      if (overlay) {
        decorations.push(
          Decoration.widget({
            widget: new SnipResultWidget(overlay, ref, config.onClear),
            block: true,
            side: 1,
          }).range(close.to)
        );
      }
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

function keepEditInsideBox(tr: Transaction): Transaction | readonly Transaction[] {
  if (!tr.docChanged || tr.annotation(openTrailingLine)) return tr;
  const box = editingBox(tr.startState);
  if (!box) return tr;
  let outside = false;
  tr.changes.iterChanges((fromA, toA) => {
    if (fromA < box.body.from || toA > box.body.to) outside = true;
  });
  return outside ? [] : tr;
}

function selectionSpec(tr: Transaction, selection: { anchor: number; head?: number }, extra?: Partial<TransactionSpec>): TransactionSpec {
  const userEvent = tr.annotation(Transaction.userEvent);
  return {
    changes: tr.changes,
    selection,
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    ...(userEvent ? { userEvent } : {}),
    ...extra,
  };
}

/** Step out of a snip, adding a line when the fence is the start or end of the jot. */
function leaveFence(tr: Transaction, dir: -1 | 1, openFrom: number, closeTo: number): TransactionSpec {
  if (dir > 0 && closeTo === tr.newDoc.length) {
    return selectionSpec(
      tr,
      { anchor: closeTo + 1 },
      {
        changes: { from: closeTo, insert: "\n" },
        scrollIntoView: true,
        annotations: openTrailingLine.of(true),
      }
    );
  }
  // A snip that starts the jot has no line above it, so make one rather than land on the hidden opener
  if (dir < 0 && openFrom === 0) {
    return selectionSpec(
      tr,
      { anchor: 0 },
      {
        changes: { from: 0, insert: "\n" },
        scrollIntoView: true,
        annotations: openTrailingLine.of(true),
      }
    );
  }
  const next = dir < 0 ? openFrom - 1 : closeTo + 1;
  return selectionSpec(tr, { anchor: next });
}

/**
 * A closed snip hides its fence lines. If a cursor move lands on one of those
 * hidden lines, either leave the box (vim j/k/G from inside, or G at the end
 * of the jot) or move into the code so the box does not suddenly unfold.
 * Typing is left alone, so a ``` the user just wrote can stay visible as source.
 */
function snapSelectionIntoBox(tr: Transaction): TransactionSpec {
  if (tr.docChanged || !tr.selection) return tr;
  const sel = tr.newSelection.main;
  const startSel = tr.startState.selection.main;
  const doc = tr.newDoc;
  for (const fence of parseFences(doc.toString())) {
    if (!isRunnableLanguage(fence.language) || !fenceSafeToFold(doc, fence)) continue;
    const body = bodyRange(doc, fence);
    if (!body) continue;
    const open = doc.line(fence.openLine);
    const close = doc.line(fence.closeLine);
    const startInBody = startSel.from >= body.from && startSel.to <= body.to;
    const onClose = sel.from >= close.from && sel.to <= close.to;
    const onOpen = sel.from >= open.from && sel.to <= open.to;
    // Motions that land on a hidden closer should leave, including G at EOF
    if (onClose && (startInBody || close.number === doc.lines)) {
      return leaveFence(tr, 1, open.from, close.to);
    }
    if (onOpen && startInBody) {
      return leaveFence(tr, -1, open.from, close.to);
    }
    if (sel.from < open.from || sel.to > close.to) continue;
    if (sel.from >= body.from && sel.to <= body.to) continue;
    const from = Math.min(Math.max(sel.from, body.from), body.to);
    const to = Math.min(Math.max(sel.to, body.from), body.to);
    return selectionSpec(tr, {
      anchor: sel.anchor <= sel.head ? from : to,
      head: sel.anchor <= sel.head ? to : from,
    });
  }
  return tr;
}

function leaveBox(view: EditorView, dir: -1 | 1, edge: "char" | "line"): boolean {
  const box = editingBox(view.state);
  if (!box) return false;
  const sel = view.state.selection.main;
  if (!sel.empty) return false;
  if (edge === "char") {
    if (dir < 0 && sel.from !== box.body.from) return false;
    if (dir > 0 && sel.from !== box.body.to) return false;
  } else {
    const line = view.state.doc.lineAt(sel.from);
    if (dir < 0 && line.from !== box.body.from) return false;
    if (dir > 0 && line.to !== box.body.to) return false;
  }
  const open = view.state.doc.line(box.fence.openLine);
  const close = view.state.doc.line(box.fence.closeLine);
  // A snip that ends the jot has no line below it, so make one rather than snap back into the box
  if (dir > 0 && close.to === view.state.doc.length) {
    view.dispatch({
      changes: { from: close.to, insert: "\n" },
      selection: EditorSelection.cursor(close.to + 1),
      userEvent: "input",
      annotations: openTrailingLine.of(true),
    });
    return true;
  }
  // A snip that starts the jot has no line above it, so make one rather than land on the hidden opener
  if (dir < 0 && open.from === 0) {
    view.dispatch({
      changes: { from: 0, insert: "\n" },
      selection: EditorSelection.cursor(0),
      userEvent: "input",
      annotations: openTrailingLine.of(true),
    });
    return true;
  }
  const next = dir < 0 ? open.from - 1 : close.to + 1;
  view.dispatch({ selection: EditorSelection.cursor(next) });
  return true;
}

/** Up or Down onto a folded snip steps into its nearest code line, instead of jumping over the card. */
function enterBox(view: EditorView, dir: -1 | 1): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const line = state.doc.lineAt(sel.head);
  const target = line.number + dir;
  if (target < 1 || target > state.doc.lines) return false;
  for (const fence of parseFences(state.doc.toString())) {
    if (!isRunnableLanguage(fence.language) || !fenceSafeToFold(state.doc, fence)) continue;
    if ((dir > 0 ? fence.openLine : fence.closeLine) !== target) continue;
    const body = bodyRange(state.doc, fence);
    if (!body) return false;
    const codeLine = state.doc.lineAt(dir > 0 ? body.from : body.to);
    const column = Math.min(sel.head - line.from, codeLine.length);
    view.dispatch({ selection: EditorSelection.cursor(codeLine.from + column), scrollIntoView: true });
    return true;
  }
  return false;
}

function stopAtBoxEdge(view: EditorView, dir: -1 | 1): boolean {
  const box = editingBox(view.state);
  if (!box) return false;
  const sel = view.state.selection.main;
  if (!sel.empty) return false;
  if (dir < 0 && sel.from === box.body.from) return true;
  if (dir > 0 && sel.from === box.body.to) return true;
  return false;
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
    provide: (field) => [
      EditorView.decorations.from(field, (v) => v.decorations),
      EditorState.transactionFilter.of(keepEditInsideBox),
      EditorState.transactionFilter.of(snapSelectionIntoBox),
      Prec.high(
        keymap.of([
          { key: "ArrowUp", run: (view) => leaveBox(view, -1, "line") || enterBox(view, -1) },
          { key: "ArrowDown", run: (view) => leaveBox(view, 1, "line") || enterBox(view, 1) },
          { key: "ArrowLeft", run: (view) => leaveBox(view, -1, "char") },
          { key: "ArrowRight", run: (view) => leaveBox(view, 1, "char") },
          { key: "Backspace", run: (view) => stopAtBoxEdge(view, -1) },
          { key: "Delete", run: (view) => stopAtBoxEdge(view, 1) },
        ])
      ),
    ],
  });
}
