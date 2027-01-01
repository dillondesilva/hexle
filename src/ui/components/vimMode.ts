import { EditorSelection, Prec, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import { closeCompletion } from "@codemirror/autocomplete";
import { visualLeaderStep } from "@shared/commentHint";

/**
 * A small simulation of vim keys for the jot editor: normal, insert and
 * visual modes with the common motions and operators. It isn't full vim.
 */
export type VimMode = "normal" | "insert" | "visual";

const setMode = StateEffect.define<VimMode>();

/** The vim mode the editor is in; starts in normal mode, as vim does. */
export const vimModeField = StateField.define<VimMode>({
  create: () => "normal",
  update(mode, tr) {
    for (const effect of tr.effects) if (effect.is(setMode)) mode = effect.value;
    return mode;
  },
  provide: (field) => EditorView.editorAttributes.from(field, (mode) => ({ class: `cm-vim-${mode}` })),
});

/** Reads the vim mode, or null when vim keys are off. */
export function getVimMode(state: EditorState): VimMode | null {
  return state.field(vimModeField, false) ?? null;
}

/* ---------------- text helpers ---------------- */

const WORD = /[\p{L}\p{N}_]/u;
function charClass(c: string | undefined): number {
  if (c === undefined) return -1;
  if (/\s/.test(c)) return 0;
  return WORD.test(c) ? 1 : 2;
}

function wordForward(text: string, pos: number): number {
  const n = text.length;
  let i = pos;
  const c = charClass(text[i]);
  if (c > 0) while (i < n && charClass(text[i]) === c) i++;
  while (i < n && charClass(text[i]) === 0) {
    // An empty line counts as a word, as in vim
    if (text[i] === "\n" && i > pos && text[i - 1] === "\n") return i;
    i++;
  }
  return i;
}

function wordEnd(text: string, pos: number): number {
  const n = text.length;
  let i = pos + 1;
  while (i < n && charClass(text[i]) === 0) i++;
  const c = charClass(text[i]);
  while (i + 1 < n && charClass(text[i + 1]) === c) i++;
  return Math.min(i, Math.max(n - 1, 0));
}

function wordBack(text: string, pos: number): number {
  let i = pos - 1;
  while (i > 0 && charClass(text[i]) === 0) i--;
  const c = charClass(text[i]);
  while (i > 0 && charClass(text[i - 1]) === c) i--;
  return Math.max(i, 0);
}

function firstNonBlank(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
  return line.from + Math.min(indent, line.length);
}

/** Normal mode keeps the cursor on a character, not after the last one. */
function clampNormal(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  return line.length > 0 && pos >= line.to ? line.to - 1 : pos;
}

/* ---------------- motions ---------------- */

interface Target {
  pos: number;
  linewise?: boolean;
  /** The motion's end character is part of an operator's range (e, $). */
  inclusive?: boolean;
}

interface VimSession {
  keys: string;
  /** Column that j and k aim for, kept across short lines. */
  goal: number | null;
  /** Where visual mode started. */
  anchor: number;
  /** The visual-mode cursor (the selection's head is one past it). */
  anchorHead: number;
  /** Space was pressed in visual mode; the next key may be a leader command. */
  leader: boolean;
}

function vertical(state: EditorState, head: number, lines: number, session: VimSession): number {
  const line = state.doc.lineAt(head);
  const goal = session.goal ?? head - line.from;
  session.goal = goal;
  const number = Math.max(1, Math.min(state.doc.lines, line.number + lines));
  const target = state.doc.line(number);
  return target.from + Math.min(goal, Math.max(target.length - 1, 0));
}

function motion(state: EditorState, key: string, head: number, count: number | null, session: VimSession): Target | null {
  const text = state.doc.toString();
  const n = count ?? 1;
  const line = state.doc.lineAt(head);
  let pos = head;
  switch (key) {
    case "h":
    case "ArrowLeft":
    case "Backspace":
      return { pos: Math.max(line.from, head - n) };
    case "l":
    case "ArrowRight":
    case " ":
      return { pos: Math.min(line.to, head + n) };
    case "j":
    case "ArrowDown":
      return { pos: vertical(state, head, n, session), linewise: true };
    case "k":
    case "ArrowUp":
      return { pos: vertical(state, head, -n, session), linewise: true };
    case "Enter":
    case "+":
      return { pos: firstNonBlank(state, vertical(state, head, n, session)), linewise: true };
    case "-":
      return { pos: firstNonBlank(state, vertical(state, head, -n, session)), linewise: true };
    case "w":
      for (let i = 0; i < n; i++) pos = wordForward(text, pos);
      return { pos };
    case "e":
      for (let i = 0; i < n; i++) pos = wordEnd(text, pos);
      return { pos, inclusive: true };
    case "b":
      for (let i = 0; i < n; i++) pos = wordBack(text, pos);
      return { pos };
    case "0":
    case "Home":
      return { pos: line.from };
    case "^":
      return { pos: firstNonBlank(state, head) };
    case "$":
    case "End":
      return { pos: state.doc.line(Math.min(state.doc.lines, line.number + n - 1)).to, inclusive: true };
    case "G":
      return { pos: firstNonBlank(state, state.doc.line(Math.min(count ?? state.doc.lines, state.doc.lines)).from), linewise: true };
    case "gg":
      return { pos: firstNonBlank(state, state.doc.line(Math.min(count ?? 1, state.doc.lines)).from), linewise: true };
    default:
      return null;
  }
}

/* ---------------- editing ---------------- */

/** The unnamed register that y, d, c, x and p share. */
const register = { text: "", linewise: false };

function enter(view: EditorView, mode: VimMode, anchor?: number, head?: number) {
  const effects = [setMode.of(mode)];
  if (anchor === undefined) {
    view.dispatch({ effects });
    return;
  }
  view.dispatch({ effects, selection: EditorSelection.cursor(anchor), scrollIntoView: true });
  if (head !== undefined) view.dispatch({ selection: EditorSelection.range(anchor, head) });
}

function moveTo(view: EditorView, pos: number) {
  view.dispatch({ selection: EditorSelection.cursor(clampNormal(view.state, pos)), scrollIntoView: true });
}

/** Applies d, c or y to [from, to), or to whole lines when linewise. */
function operate(view: EditorView, op: string, from: number, to: number, linewise: boolean) {
  const { state } = view;
  const doc = state.doc;
  if (from > to) [from, to] = [to, from];
  if (linewise) {
    const first = doc.lineAt(from);
    const last = doc.lineAt(to);
    register.text = doc.sliceString(first.from, last.to);
    register.linewise = true;
    if (op === "y") {
      moveTo(view, Math.min(from, view.state.selection.main.head));
      return;
    }
    if (op === "c") {
      const indent = /^\s*/.exec(first.text)?.[0] ?? "";
      view.dispatch({
        changes: { from: first.from, to: last.to, insert: indent },
        selection: EditorSelection.cursor(first.from + indent.length),
        effects: setMode.of("insert"),
      });
      return;
    }
    // Take a line break with the lines so no empty line is left behind
    let delFrom = first.from;
    let delTo = last.to;
    if (last.number < doc.lines) delTo += 1;
    else if (first.number > 1) delFrom -= 1;
    view.dispatch({ changes: { from: delFrom, to: delTo } });
    // The line after the deleted ones, or the one before when the last lines went
    moveTo(view, firstNonBlank(view.state, Math.min(delFrom, view.state.doc.length)));
    return;
  }
  register.text = doc.sliceString(from, to);
  register.linewise = false;
  if (op === "y") {
    moveTo(view, from);
    return;
  }
  view.dispatch({
    changes: { from, to },
    selection: EditorSelection.cursor(from),
    effects: op === "c" ? setMode.of("insert") : [],
  });
  if (op === "d") moveTo(view, from);
}

function put(view: EditorView, before: boolean, count: number) {
  if (!register.text) return;
  const { state } = view;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const text = Array(count).fill(register.text).join(register.linewise ? "\n" : "");
  if (register.linewise) {
    const at = before ? line.from : line.to;
    const insert = before ? `${text}\n` : `\n${text}`;
    view.dispatch({ changes: { from: at, insert } });
    moveTo(view, firstNonBlank(view.state, before ? line.from : at + 1));
    return;
  }
  const at = before || line.length === 0 ? head : head + 1;
  view.dispatch({ changes: { from: at, insert: text } });
  moveTo(view, at + text.length - 1);
}

/* ---------------- keys ---------------- */

const KEY_NAMES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Enter", "Home", "End"]);

/** Parses the keys typed so far in normal or visual mode: done, waiting for more, or invalid. */
function parse(keys: string) {
  const m = /^([1-9]\d*)?([dcy])?([1-9]\d*)?(.*)$/s.exec(keys);
  if (!m) return null;
  const count = m[1] || m[3] ? (Number(m[1] ?? 1) * Number(m[3] ?? 1)) : null;
  return { count, op: m[2] ?? null, rest: m[4] };
}

function handleNormal(view: EditorView, key: string, session: VimSession, visual: boolean): boolean {
  session.keys += key;
  const parsed = parse(session.keys);
  if (!parsed) {
    session.keys = "";
    return true;
  }
  const { count } = parsed;
  let op: string | null = parsed.op;
  let rest = parsed.rest;
  // In visual mode d, c and y act on the selection straight away
  if (visual && op && rest === "") [op, rest] = [null, op];
  if (rest === "" || rest === "g" || rest === "r" || (op && rest === "g")) return true; // waiting for more keys
  session.keys = "";
  const { state } = view;
  const head = visual ? session.anchorHead : state.selection.main.head;
  const n = count ?? 1;
  if (rest !== "j" && rest !== "k" && rest !== "ArrowDown" && rest !== "ArrowUp") session.goal = null;

  // Operators: dd, cc, yy, or an operator with a motion
  if (op && !visual) {
    if (rest === op) {
      const last = Math.min(state.doc.lines, state.doc.lineAt(head).number + n - 1);
      operate(view, op, head, state.doc.line(last).from, true);
      return true;
    }
    const target = motion(state, rest === "w" && op === "c" ? "e" : rest, head, count, session);
    if (!target) return true;
    let to = target.pos;
    if (rest === "w" && op === "c") to += 1;
    else if (target.inclusive && to < state.doc.length && rest !== "$") to += 1;
    // dw at the end of a line stops at the line break, as in vim
    if (rest === "w" && op === "d" && to > state.doc.lineAt(head).to) to = state.doc.lineAt(head).to;
    operate(view, op, head, to, Boolean(target.linewise));
    return true;
  }

  if (visual) {
    const from = Math.min(session.anchor, head);
    const to = Math.max(session.anchor, head) + 1;
    const end = Math.min(to, state.doc.length);
    switch (rest) {
      case "d":
      case "x":
        operate(view, "d", from, end, false);
        enter(view, "normal");
        return true;
      case "c":
      case "s":
        operate(view, "c", from, end, false);
        return true;
      case "y":
        operate(view, "y", from, end, false);
        enter(view, "normal");
        return true;
      case "v":
        enter(view, "normal", clampNormal(state, head));
        return true;
    }
    const target = motion(state, rest, head, count, session);
    if (target) setVisual(view, session, clampNormal(state, target.pos));
    return true;
  }

  const line = state.doc.lineAt(head);
  switch (rest) {
    case "i":
      enter(view, "insert", head);
      return true;
    case "a":
      enter(view, "insert", Math.min(line.to, line.length ? head + 1 : head));
      return true;
    case "I":
      enter(view, "insert", firstNonBlank(state, head));
      return true;
    case "A":
      enter(view, "insert", line.to);
      return true;
    case "o":
    case "O": {
      const indent = /^\s*/.exec(line.text)?.[0] ?? "";
      const at = rest === "o" ? line.to : line.from;
      const insert = rest === "o" ? `\n${indent}` : `${indent}\n`;
      view.dispatch({
        changes: { from: at, insert },
        selection: EditorSelection.cursor(rest === "o" ? at + insert.length : at + indent.length),
        effects: setMode.of("insert"),
        scrollIntoView: true,
      });
      return true;
    }
    case "v":
      session.anchor = head;
      enter(view, "visual");
      setVisual(view, session, head);
      return true;
    case "x":
      if (line.length) operate(view, "d", head, Math.min(line.to, head + n), false);
      return true;
    case "X":
      if (head > line.from) operate(view, "d", Math.max(line.from, head - n), head, false);
      return true;
    case "s":
      operate(view, "c", head, Math.min(line.to, head + n), false);
      return true;
    case "S":
      operate(view, "c", head, head, true);
      return true;
    case "D":
    case "C":
      operate(view, rest === "D" ? "d" : "c", head, line.to, false);
      return true;
    case "Y":
      operate(view, "y", head, head, true);
      return true;
    case "p":
    case "P":
      put(view, rest === "P", n);
      return true;
    case "u":
      for (let i = 0; i < n; i++) undo(view);
      moveTo(view, view.state.selection.main.head);
      return true;
    case "J": {
      if (line.number >= state.doc.lines) return true;
      const next = state.doc.line(line.number + 1);
      const indent = /^\s*/.exec(next.text)?.[0].length ?? 0;
      view.dispatch({ changes: { from: line.to, to: next.from + indent, insert: " " } });
      moveTo(view, line.to);
      return true;
    }
    case "~": {
      if (!line.length) return true;
      const end = Math.min(line.to, head + n);
      const text = state.sliceDoc(head, end);
      const swapped = [...text].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join("");
      view.dispatch({ changes: { from: head, to: end, insert: swapped } });
      moveTo(view, end);
      return true;
    }
  }
  if (rest.length === 2 && rest[0] === "r") {
    if (line.length && head + n <= line.to) {
      view.dispatch({ changes: { from: head, to: head + n, insert: rest[1].repeat(n) } });
      moveTo(view, head + n - 1);
    }
    return true;
  }
  const target = motion(state, rest, head, count, session);
  if (target) moveTo(view, target.pos);
  return true;
}

/** Selects from the visual anchor to `head`, including the character under each. */
function setVisual(view: EditorView, session: VimSession, head: number) {
  session.anchorHead = head;
  const len = view.state.doc.length;
  const range =
    head >= session.anchor
      ? EditorSelection.range(session.anchor, Math.min(head + 1, len))
      : EditorSelection.range(Math.min(session.anchor + 1, len), head);
  view.dispatch({ selection: range, scrollIntoView: true });
}

const sessions = new WeakMap<EditorView, VimSession>();
function sessionFor(view: EditorView): VimSession {
  let session = sessions.get(view);
  if (!session) {
    session = { keys: "", goal: null, anchor: 0, anchorHead: 0, leader: false };
    sessions.set(view, session);
  }
  return session;
}

function vimKeymap(onComment?: () => void) {
  return keymap.of([
  {
    any(view, event) {
      const mode = view.state.field(vimModeField, false);
      if (!mode || event.isComposing) return false;
      const session = sessionFor(view);
      const escape = event.key === "Escape" || (event.ctrlKey && event.key === "[");
      if (mode === "insert") {
        if (!escape) return false;
        closeCompletion(view);
        const head = view.state.selection.main.head;
        const line = view.state.doc.lineAt(head);
        enter(view, "normal", clampNormal(view.state, head > line.from ? head - 1 : head));
        return true;
      }
      if (escape) {
        session.keys = "";
        session.leader = false;
        if (mode === "visual") enter(view, "normal", clampNormal(view.state, session.anchorHead));
        return true;
      }
      // Space is the leader in visual mode only. Normal mode keeps Space as a motion.
      if (mode === "visual" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const step = visualLeaderStep(session.leader, event.key);
        if (step === "wait") {
          session.leader = true;
          session.keys = "";
          return true;
        }
        if (step === "comment") {
          session.leader = false;
          session.keys = "";
          onComment?.();
          return true;
        }
        if (step === "cancel") session.leader = false;
      }
      if (event.ctrlKey && !event.metaKey && !event.altKey && event.key === "r") {
        redo(view);
        moveTo(view, view.state.selection.main.head);
        return true;
      }
      // Leave Mod shortcuts (save, bold, quick open…) and Tab to the rest of the editor
      if (event.ctrlKey || event.metaKey || event.altKey || event.key === "Tab") return false;
      if (event.key.length !== 1 && !KEY_NAMES.has(event.key)) return false;
      return handleNormal(view, event.key, session, mode === "visual");
    },
  },
  ]);
}

/* ---------------- block cursor ---------------- */

class EndCursor extends WidgetType {
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-vim-cursor cm-vim-cursor-end";
    span.textContent = " ";
    return span;
  }
}

const blockCursor = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      this.decorations = this.build(update.view);
    }
    build(view: EditorView): DecorationSet {
      if (view.state.field(vimModeField) !== "normal" || !view.state.selection.main.empty) return Decoration.none;
      const head = view.state.selection.main.head;
      const line = view.state.doc.lineAt(head);
      if (head < line.to) return Decoration.set([Decoration.mark({ class: "cm-vim-cursor" }).range(head, head + 1)]);
      return Decoration.set([Decoration.widget({ widget: new EndCursor(), side: 1 }).range(head)]);
    }
  },
  { decorations: (v) => v.decorations }
);

const vimTheme = EditorView.theme({
  "&.cm-vim-normal .cm-content, &.cm-vim-visual .cm-content": { caretColor: "transparent" },
  "&.cm-focused .cm-vim-cursor, &.cm-focused .cm-vim-cursor *": {
    backgroundColor: "#571e9c",
    color: "#ffffff",
    borderRadius: "1px",
  },
  ".cm-vim-cursor, .cm-vim-cursor *": { backgroundColor: "#cfd1e2", color: "#181b3a" },
  ".cm-vim-cursor-end": { display: "inline-block", width: "0.55em" },
});

/** The vim extension: mode state, keys, block cursor and its look. */
export function vimMode(onComment?: () => void): Extension {
  return [vimModeField, Prec.highest(vimKeymap(onComment)), blockCursor, vimTheme];
}
