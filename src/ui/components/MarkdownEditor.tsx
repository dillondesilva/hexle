import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Annotation, Compartment, EditorState, StateEffect, StateField, Transaction, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  keymap,
  placeholder as placeholderExt,
  type DecorationSet,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { autocompletion, completionKeymap, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { tags } from "@lezer/highlight";
import type { JotSummary } from "@shared/types";
import { mathPreview } from "./mathPreview";
import { tablePreview } from "./tablePreview";
import { markdownFormatKeymap } from "./markdownFormat";
import { codeBlockPreview } from "./codeBlockPreview";
import { trailingLine } from "./trailingLine";
import { getVimMode, vimMode, type VimMode } from "./vimMode";
import {
  commentRangeField,
  setCommentMarkerClick,
  setCommentRanges,
  type CommentRange,
} from "./commentHighlight";
import "katex/dist/katex.min.css";

const NO_COMMENT_RANGES: CommentRange[] = [];

export type { CommentRange };

export interface EditorSelectionRange {
  from: number;
  to: number;
  text: string;
}

export interface MarkdownEditorHandle {
  insertAtCursor: (snippet: string) => void;
  getSelection: () => string;
  /** The current non-empty selection, with document offsets. */
  getSelectionRange: () => EditorSelectionRange | null;
  /** Viewport box of a document range, for anchoring the comment chat. */
  coordsForRange: (from: number, to: number) => { top: number; left: number; bottom: number; right: number } | null;
  /** A highlighted comment range, after later edits have been mapped through. */
  getCommentRange: (id?: string) => CommentRange | null;
  /** Every highlighted comment range, after later edits have been mapped through. */
  getCommentRanges: () => CommentRange[];
  /** Replaces a document range (used when a suggested edit is applied). */
  replaceRange: (from: number, to: number, insert: string) => void;
  focus: () => void;
}

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Jots offered by [[ autocomplete. */
  jots: JotSummary[];
  currentSlug: string | null;
  /** Turns a markdown image path into a URL the browser can load ("" to skip). */
  resolveImage: (src: string) => string;
  /** Bumped when diagrams change, to refresh previews. */
  imageVersion: number;
  onEditDiagram: (name: string) => void;
  onImageFile: (file: File) => void;
  /** Simulated vim keys (Settings → Vim keys). */
  vim?: boolean;
  /** Told the vim mode as it changes (null when vim keys are off). */
  onVimModeChange?: (mode: VimMode | null) => void;
  /** Passages kept highlighted while comment threads exist. */
  commentRanges?: CommentRange[];
  /** Opens or focuses a thread from its gutter marker. */
  onCommentMarkerClick?: (id: string) => void;
  /** Fires when the editor selection changes, including when it becomes empty. */
  onSelectionChange?: (selection: EditorSelectionRange | null) => void;
  /** Visual-mode leader command: open a comment on the current selection. */
  onCommentRequest?: () => void;
  /** When false, the editor stays mounted but ignores typing (reading view). */
  active?: boolean;
}

/* ---------------- image and diagram previews ---------------- */

const IMAGE_REGEX = /!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

class ImagePreviewWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly diagram: string | null,
    readonly onEditDiagram: (name: string) => void
  ) {
    super();
  }

  eq(other: ImagePreviewWidget) {
    return other.src === this.src && other.alt === this.alt && other.diagram === this.diagram;
  }

  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-jot-preview";
    const img = document.createElement("img");
    img.src = this.src;
    img.alt = this.alt;
    img.draggable = false;
    img.onerror = () => {
      wrap.classList.add("cm-jot-preview-broken");
      view.requestMeasure();
    };
    // The image's height is only known once it loads; remeasure so arrow keys stay on the right line
    img.onload = () => view.requestMeasure();
    wrap.appendChild(img);
    if (this.diagram) {
      const name = this.diagram;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cm-jot-preview-edit";
      button.textContent = "Edit diagram";
      button.onmousedown = (e) => e.preventDefault();
      button.onclick = () => this.onEditDiagram(name);
      wrap.appendChild(button);
    }
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

interface PreviewConfig {
  resolveImage: (src: string) => string;
  onEditDiagram: (name: string) => void;
  version: number;
}

function buildPreviews(state: EditorState, config: PreviewConfig): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const doc = state.doc;
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    if (!line.text.includes("![")) continue;
    IMAGE_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = IMAGE_REGEX.exec(line.text))) {
      const url = config.resolveImage(match[2]);
      if (!url) continue;
      const diagram = url.match(/\/api\/files\/diagrams\/([^?]+)\.svg/);
      decorations.push(
        Decoration.widget({
          widget: new ImagePreviewWidget(
            url,
            match[1],
            diagram ? decodeURIComponent(diagram[1]) : null,
            config.onEditDiagram
          ),
          block: true,
          side: 1,
        }).range(line.to)
      );
    }
  }
  return Decoration.set(decorations, true);
}

const setPreviewConfig = StateEffect.define<PreviewConfig>();

function previewField(initial: PreviewConfig) {
  return StateField.define<{ config: PreviewConfig; decorations: DecorationSet }>({
    create: (state) => ({ config: initial, decorations: buildPreviews(state, initial) }),
    update(value, tr) {
      let config = value.config;
      for (const effect of tr.effects) if (effect.is(setPreviewConfig)) config = effect.value;
      if (config === value.config && !tr.docChanged) return value;
      return { config, decorations: buildPreviews(tr.state, config) };
    },
    provide: (field) => EditorView.decorations.from(field, (v) => v.decorations),
  });
}

/* ---------------- look ---------------- */

const editorTheme = EditorView.theme({
  "&": { fontSize: "16px", color: "#262a55", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.75rem", overflow: "visible" },
  ".cm-content": { padding: "0", minHeight: "50vh", caretColor: "#262a55" },
  ".cm-line": { padding: "0" },
  ".cm-placeholder": { color: "#cfd1e2" },
  ".cm-cursor": { borderLeftColor: "#262a55" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "#fde68a99 !important" },
  ".cm-jot-comment-range": { backgroundColor: "#efe6ff", borderRadius: "2px" },
  ".cm-tooltip": { border: "1px solid #e4e5f0", borderRadius: "8px", overflow: "hidden", boxShadow: "0 8px 24px rgb(0 0 0 / 0.08)" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "inherit", maxHeight: "16rem" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "4px 10px !important", lineHeight: "1.4" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "#f1f2f8", color: "#181b3a" },
  ".cm-completionDetail": { marginLeft: "8px", fontStyle: "normal", fontFamily: "ui-monospace, monospace", fontSize: "11px", color: "#a0a4c0" },
});

/** Headings use the brand's heading face, as in reading view. */
const HEADING_FONT = '"Space Grotesk Variable", "Space Grotesk", -apple-system, BlinkMacSystemFont, sans-serif';

const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.5em", fontWeight: "700", fontFamily: HEADING_FONT },
  { tag: tags.heading2, fontSize: "1.25em", fontWeight: "700", fontFamily: HEADING_FONT },
  { tag: tags.heading3, fontSize: "1.1em", fontWeight: "600", fontFamily: HEADING_FONT },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: "600", fontFamily: HEADING_FONT },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "#571e9c" },
  { tag: tags.url, color: "#a0a4c0" },
  { tag: tags.monospace, fontFamily: "ui-monospace, monospace", fontSize: "0.9em", backgroundColor: "#f1f2f8", borderRadius: "3px" },
  { tag: tags.quote, color: "#535985", fontStyle: "italic" },
  { tag: [tags.processingInstruction, tags.meta, tags.punctuation], color: "#a0a4c0" },
]);

/** Changes the editor makes to match `value`, so they don't echo back through onChange. */
const External = Annotation.define<boolean>();

/** Loads text from outside the editor and starts a fresh undo history. */
function loadExternalDoc(view: EditorView, value: string, historyCompartment: Compartment) {
  const current = view.state.doc.toString();
  if (current === value) return;
  const head = Math.min(view.state.selection.main.head, value.length);
  view.dispatch({
    changes: { from: 0, to: current.length, insert: value },
    selection: { anchor: head },
    annotations: [External.of(true), Transaction.addToHistory.of(false)],
  });
  // Drop mapped undo steps so Ctrl+Z cannot restore a jot or file we just left
  view.dispatch({ effects: historyCompartment.reconfigure([]) });
  view.dispatch({ effects: historyCompartment.reconfigure(history()) });
}

/* ---------------- component ---------------- */

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(function MarkdownEditor(
  {
    value,
    onChange,
    placeholder,
    jots,
    currentSlug,
    resolveImage,
    imageVersion,
    onEditDiagram,
    onImageFile,
    vim = false,
    onVimModeChange,
    commentRanges = NO_COMMENT_RANGES,
    onCommentMarkerClick,
    onSelectionChange,
    onCommentRequest,
    active = true,
  },
  ref
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  // Vim keys are swapped in and out without rebuilding the editor
  const vimCompartment = useRef(new Compartment());
  const historyCompartment = useRef(new Compartment());
  const editableCompartment = useRef(new Compartment());
  // Latest props for callbacks created once with the editor
  const latest = useRef({
    onChange,
    jots,
    currentSlug,
    onImageFile,
    onEditDiagram,
    onVimModeChange,
    onSelectionChange,
    onCommentRequest,
    onCommentMarkerClick,
  });
  latest.current = {
    onChange,
    jots,
    currentSlug,
    onImageFile,
    onEditDiagram,
    onVimModeChange,
    onSelectionChange,
    onCommentRequest,
    onCommentMarkerClick,
  };
  const lastMode = useRef<VimMode | null>(null);
  // Parent from/to stay at the original selection; the field maps through later edits
  const openedComment = useRef("");
  const reportMode = (state: EditorState) => {
    const mode = getVimMode(state);
    if (mode === lastMode.current) return;
    lastMode.current = mode;
    latest.current.onVimModeChange?.(mode);
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const jotCompletions = (context: CompletionContext): CompletionResult | null => {
      const match = context.matchBefore(/\[\[[^[\]\n|]*/);
      if (!match) return null;
      const options = latest.current.jots
        .filter((j) => j.slug !== latest.current.currentSlug)
        .map((j) => ({
          label: j.title || j.slug,
          detail: j.slug,
          apply: (view: EditorView, _c: unknown, from: number, to: number) => {
            const closing = view.state.sliceDoc(to, to + 2) === "]]" ? 2 : 0;
            const insert = `${j.slug}]]`;
            view.dispatch({
              changes: { from, to: to + closing, insert },
              selection: { anchor: from + insert.length },
            });
          },
        }));
      return {
        from: match.from + 2,
        options,
        filter: true,
        validFor: /^[^[\]\n|]*$/,
      };
    };

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          vimCompartment.current.of(vim ? vimMode(() => latest.current.onCommentRequest?.()) : []),
          historyCompartment.current.of(history()),
          editableCompartment.current.of(EditorView.editable.of(active)),
          EditorView.lineWrapping,
          markdown({ base: markdownLanguage }),
          syntaxHighlighting(markdownHighlight),
          editorTheme,
          placeholderExt(placeholder ?? ""),
          autocompletion({ override: [jotCompletions], icons: false, activateOnTyping: true }),
          keymap.of(markdownFormatKeymap),
          trailingLine(),
          keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          mathPreview,
          commentRangeField,
          tablePreview,
          codeBlockPreview,
          previewField({ resolveImage, onEditDiagram: (n) => latest.current.onEditDiagram(n), version: imageVersion }),
          EditorView.contentAttributes.of({ spellcheck: "true", "aria-label": "Jot body" }),
          EditorView.domEventHandlers({
            paste(event) {
              for (const item of Array.from(event.clipboardData?.items ?? [])) {
                const file = item.type.startsWith("image/") ? item.getAsFile() : null;
                if (file) {
                  event.preventDefault();
                  latest.current.onImageFile(file);
                  return true;
                }
              }
              return false;
            },
            drop(event) {
              const file = event.dataTransfer?.files?.[0];
              if (!file) return false;
              // Images are uploaded; CodeMirror would otherwise paste a file's raw bytes as text
              event.preventDefault();
              if (file.type.startsWith("image/")) latest.current.onImageFile(file);
              return true;
            },
          }),
          EditorView.updateListener.of((update) => {
            reportMode(update.state);
            if (update.selectionSet || update.docChanged) {
              const { from, to } = update.state.selection.main;
              latest.current.onSelectionChange?.(
                from === to ? null : { from, to, text: update.state.sliceDoc(from, to) }
              );
            }
            if (!update.docChanged) return;
            if (update.transactions.some((tr) => tr.annotation(External))) return;
            latest.current.onChange(update.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    reportMode(view.state);
    return () => {
      latest.current.onVimModeChange?.(null);
      view.destroy();
      viewRef.current = null;
    };
    // The editor is created once; later prop changes are applied below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow `value` when it changes from outside (another jot opened, file changed on disk)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    loadExternalDoc(view, value, historyCompartment.current);
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: editableCompartment.current.reconfigure(EditorView.editable.of(active)) });
    if (active) view.requestMeasure();
  }, [active]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: setPreviewConfig.of({
        resolveImage,
        onEditDiagram: (n) => latest.current.onEditDiagram(n),
        version: imageVersion,
      }),
    });
  }, [resolveImage, imageVersion]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: vimCompartment.current.reconfigure(vim ? vimMode(() => latest.current.onCommentRequest?.()) : []),
    });
    reportMode(view.state);
  }, [vim]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: setCommentMarkerClick.of((id) => latest.current.onCommentMarkerClick?.(id)),
    });
  }, [onCommentMarkerClick]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const key = commentRanges.map((range) => range.id).join("|");
    if (key === openedComment.current) return;
    openedComment.current = key;
    // Keep mapped offsets for threads that are already open, so a new comment
    // does not snap an older highlight back to stale from/to values.
    const existing = view.state.field(commentRangeField, false)?.ranges ?? [];
    const next = commentRanges.map((range) => existing.find((item) => item.id === range.id) ?? range);
    view.dispatch({ effects: setCommentRanges.of(next) });
  }, [commentRanges]);

  useImperativeHandle(
    ref,
    () => ({
      insertAtCursor(snippet: string) {
        const view = viewRef.current;
        if (!view) return;
        // Reading view hides the caret, so inserts still append as they used to.
        const editable = view.state.facet(EditorView.editable);
        const from = editable ? view.state.selection.main.from : view.state.doc.length;
        const to = editable ? view.state.selection.main.to : view.state.doc.length;
        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: { anchor: from + snippet.length },
          scrollIntoView: true,
        });
        if (editable) view.focus();
      },
      getSelection() {
        const view = viewRef.current;
        if (!view) return "";
        const { from, to } = view.state.selection.main;
        return view.state.sliceDoc(from, to);
      },
      getSelectionRange() {
        const view = viewRef.current;
        if (!view) return null;
        const { from, to } = view.state.selection.main;
        if (from === to) return null;
        return { from, to, text: view.state.sliceDoc(from, to) };
      },
      coordsForRange(from: number, to: number) {
        const view = viewRef.current;
        if (!view) return null;
        const start = view.coordsAtPos(from);
        const end = view.coordsAtPos(to);
        if (!start && !end) return null;
        const a = start ?? end!;
        const b = end ?? start!;
        return {
          top: Math.min(a.top, b.top),
          left: Math.min(a.left, b.left),
          bottom: Math.max(a.bottom, b.bottom),
          right: Math.max(a.right, b.right),
        };
      },
      getCommentRange(id?: string) {
        const ranges = viewRef.current?.state.field(commentRangeField, false)?.ranges ?? [];
        if (id) return ranges.find((range) => range.id === id) ?? null;
        return ranges[0] ?? null;
      },
      getCommentRanges() {
        return viewRef.current?.state.field(commentRangeField, false)?.ranges ?? [];
      },
      replaceRange(from: number, to: number, insert: string) {
        const view = viewRef.current;
        if (!view) return;
        const max = view.state.doc.length;
        const start = Math.max(0, Math.min(from, max));
        const end = Math.max(start, Math.min(to, max));
        view.dispatch({
          changes: { from: start, to: end, insert },
          selection: { anchor: start + insert.length },
          scrollIntoView: true,
        });
        if (view.state.facet(EditorView.editable)) view.focus();
      },
      focus() {
        const view = viewRef.current;
        if (!view) return;
        view.requestMeasure();
        view.focus();
      },
    }),
    []
  );

  return <div ref={hostRef} className="jot-cm" />;
});
