import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import ReactMarkdown from "react-markdown";
import { normalizeMath } from "@shared/math";
import { markdownPlugins } from "@/lib/mathMarkdown";
import { JotMarkdownPre } from "@/components/SnipBlock";
import type { SnipEditorConfig } from "@/components/snipUi";
import {
  AlertCircle,
  Check,
  ClipboardList,
  FileText,
  BookOpen,
  ImagePlus,
  Loader2,
  MessageSquare,
  Paperclip,
  PenLine,
  PenTool,
} from "lucide-react";
import { countJotWords } from "@shared/wordCount";
import { linkifyJotLinks, resolveJotLink } from "@shared/links";
import type { AgentStatus, JotSummary, PlanSummary } from "@shared/types";
import { PlanStatusPill } from "@/components/LeftSidebar";
import { MarkdownEditor, type EditorSelectionRange, type MarkdownEditorHandle } from "@/components/MarkdownEditor";
import { SelectionChat, type OpenComment, type SelectionAnchor } from "@/components/SelectionChat";
import { commentRailIsNarrow } from "@/lib/commentRail";
import { findSelectionInBody, hintFromSurroundingText } from "@shared/selectionMatch";
import { commentShortcutHint } from "@shared/commentHint";
import type { VimMode } from "@/components/vimMode";
import { cn } from "@/lib/utils";
import { EquationPopover } from "@/components/EquationPopover";
import { JotHistory } from "@/components/JotHistory";
import { VisibilityButton } from "@/components/VisibilityButton";
import { jotApi } from "@/lib/api";
import { isMacPlatform, modShortcut } from "@shared/shortcutHint";

const IS_MAC = isMacPlatform(navigator.platform, navigator.userAgent);
const SAVE_SHORTCUT = modShortcut("S", { mac: IS_MAC });
const VIEW_SHORTCUT = modShortcut("E", { mac: IS_MAC });

interface JotEditorProps {
  slug: string | null;
  title: string;
  body: string;
  isDirty: boolean;
  isSaving: boolean;
  saveError: string | null;
  lastSavedAt: string | null;
  onTitleChange: (title: string) => void;
  onBodyChange: (body: string) => void;
  onSave: () => Promise<string | null>;
  onAttachToTerminal: () => Promise<void>;
  /** Bumped after a snapshot so the history list reloads. */
  historyToken?: number;
  /** Reloads the jot from disk after a restore. */
  onRestored?: () => void;
  /** Hand the jot to OpenSpec (`/hexle-plan`). Hidden when no planner is set up. */
  onPlan?: () => Promise<void>;
  /** Open the Excalidraw modal (owned by the workspace) for a new or existing diagram. */
  onNewDiagram: () => void;
  onEditDiagram: (name: string) => void;
  /** Bumped by the parent when diagram SVGs change, to bust image caches. */
  diagramVersion?: number;
  /** OpenSpec changes planned from this jot, shown at the foot of the page. */
  linkedPlans?: PlanSummary[];
  /** Opens a plan by id. */
  onOpenPlan?: (id: string) => void;
  /** All jots, for [[links]], autocomplete and the "Links to" list. */
  jots?: JotSummary[];
  /** Jots that link here. */
  backlinks?: JotSummary[];
  onOpenJot?: (slug: string) => void;
  /** Called after the jot is made public or private, to refresh the hexle list. */
  onVisibilityChange?: () => void;
  /** Run controls and results for language-tagged fences. */
  snip: SnipEditorConfig;
  /** Simulated vim keys in the body editor. */
  vim?: boolean;
  /** Default agent from Settings, used by highlight-to-chat. */
  agents?: AgentStatus | null;
  /** Top-bar hint while a passage is selected. Null when nothing is selected. */
  onCommentHint?: (hint: string | null) => void;
}

export interface JotEditorHandle {
  insertAtCursor: (snippet: string) => void;
  /** Currently selected text in the body, if any. */
  getSelection: () => string;
  /** Put the cursor back in the body (switching to edit mode). */
  focus: () => void;
}


function resolveMediaSrc(rawSrc: string | undefined, diagramVersion: number): string {
  if (!rawSrc) return "";
  const trimmed = rawSrc.trim();
  if (trimmed.startsWith("./assets/") || trimmed.startsWith("assets/")) {
    const fileName = trimmed.replace(/^\.?\/?assets\//, "");
    return `/api/files/assets/${encodeURIComponent(fileName)}`;
  }
  if (trimmed.startsWith("./diagrams/") || trimmed.startsWith("diagrams/")) {
    const fileName = trimmed.replace(/^\.?\/?diagrams\//, "");
    return `/api/files/diagrams/${encodeURIComponent(fileName)}?v=${diagramVersion}`;
  }
  // Allow only safe http(s) URLs; block javascript:, data:, etc.
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("/api/files/")) {
    return trimmed;
  }
  return "";
}

export const JotEditor = forwardRef<JotEditorHandle, JotEditorProps>(function JotEditor({
  slug,
  title,
  body,
  isDirty,
  isSaving,
  saveError,
  lastSavedAt,
  onTitleChange,
  onBodyChange,
  onSave,
  onAttachToTerminal,
  historyToken = 0,
  onRestored,
  onPlan,
  onNewDiagram,
  onEditDiagram,
  diagramVersion = 0,
  linkedPlans,
  onOpenPlan,
  jots = [],
  backlinks = [],
  onOpenJot,
  onVisibilityChange,
  snip,
  vim = false,
  agents = null,
  onCommentHint,
}, ref) {
  const [mode, setMode] = useState<"write" | "preview">("write");
  // Remount the editor when switching jots so undo cannot paste the previous body.
  // Saving a new draft (null → slug) keeps the same editor and its history.
  const [editorEpoch, setEditorEpoch] = useState(0);
  const editorSlugRef = useRef(slug);
  if (slug !== editorSlugRef.current) {
    const previous = editorSlugRef.current;
    editorSlugRef.current = slug;
    if (!(previous == null && slug != null)) {
      setEditorEpoch((n) => n + 1);
    }
  }
  const wasPreviewRef = useRef(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [justAttached, setJustAttached] = useState(false);
  const [justPlanned, setJustPlanned] = useState(false);

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLElement | null>(null);
  const pageScrollRef = useRef<HTMLDivElement | null>(null);
  const [liveSelection, setLiveSelection] = useState<EditorSelectionRange | null>(null);
  const [comments, setComments] = useState<OpenComment[]>([]);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [affordance, setAffordance] = useState<SelectionAnchor | null>(null);
  const [commentAnchors, setCommentAnchors] = useState<Record<string, SelectionAnchor>>({});
  const previewRangesRef = useRef<Record<string, Range>>({});
  const [previewSelected, setPreviewSelected] = useState(false);
  const [railNarrow, setRailNarrow] = useState(() =>
    commentRailIsNarrow(typeof window === "undefined" ? 1280 : window.innerWidth)
  );
  const commentSeq = useRef(0);

  const wordCount = useMemo(() => countJotWords(body), [body]);
  const [vimMode, setVimMode] = useState<VimMode | null>(null);

  const outgoing = useMemo(() => {
    const seen = new Set<string>();
    const resolved: JotSummary[] = [];
    const missing: string[] = [];
    for (const target of jots.find((j) => j.slug === slug)?.links ?? []) {
      const jot = resolveJotLink(target, jots);
      const key = jot ? jot.slug : `?${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (jot) resolved.push(jot);
      else missing.push(target);
    }
    return { resolved, missing };
  }, [jots, slug]);

  const renderedBody = useMemo(() => linkifyJotLinks(normalizeMath(body), jots), [body, jots]);
  const usedSnipLines = useRef(new Set<number>());
  usedSnipLines.current = new Set();

  const insertAtCursor = useCallback((snippet: string) => {
    editorRef.current?.insertAtCursor(snippet);
  }, []);

  const uploadImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) {
        setMediaError("Only image files (PNG, JPEG, WebP, GIF, SVG) can be inserted.");
        return;
      }
      setUploadingImage(true);
      setMediaError(null);
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read image file."));
          reader.readAsDataURL(file);
        });
        const uploaded = await jotApi.uploadImage(dataUrl, file.name);
        insertAtCursor(`\n${uploaded.markdownEmbed}\n`);
      } catch (err) {
        setMediaError(err instanceof Error ? err.message : "Image upload failed.");
      } finally {
        setUploadingImage(false);
      }
    },
    [insertAtCursor]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      setIsDraggingFile(false);
      // Plain-text drops (e.g. a diagram dragged from the sidebar) are inserted
      // natively by the textarea at the drop position.
      if (!e.dataTransfer.types.includes("Files") || e.defaultPrevented) return;
      e.preventDefault();
      const file = e.dataTransfer.files?.[0];
      if (file && file.type.startsWith("image/")) {
        void uploadImageFile(file);
      }
    },
    [uploadImageFile]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === "KeyE") {
        e.preventDefault();
        setMode((m) => (m === "write" ? "preview" : "write"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const anchorFromDomRect = (rect: DOMRect | null): SelectionAnchor | null => {
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    return { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right };
  };

  const refreshAnchors = useCallback(() => {
    const next: Record<string, SelectionAnchor> = {};
    if (mode === "write") {
      const mapped = editorRef.current?.getCommentRanges() ?? [];
      for (const comment of comments) {
        const range = mapped.find((item) => item.id === comment.id) ?? comment;
        const box = editorRef.current?.coordsForRange(range.from, range.to);
        if (box) next[comment.id] = box;
      }
    } else {
      for (const comment of comments) {
        const range = previewRangesRef.current[comment.id];
        const box = range ? anchorFromDomRect(range.getBoundingClientRect()) : null;
        if (box) next[comment.id] = box;
      }
    }
    setCommentAnchors(next);
    if (activeCommentId) {
      setAffordance(null);
      return;
    }
    if (mode === "write" && liveSelection) {
      setAffordance(editorRef.current?.coordsForRange(liveSelection.from, liveSelection.to) ?? null);
    } else if (mode === "preview") {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && previewRef.current?.contains(sel.anchorNode)) {
        setAffordance(anchorFromDomRect(sel.getRangeAt(0).getBoundingClientRect()));
      } else {
        setAffordance(null);
      }
    } else {
      setAffordance(null);
    }
  }, [activeCommentId, comments, liveSelection, mode]);

  useEffect(() => {
    refreshAnchors();
  }, [refreshAnchors, body]);

  useEffect(() => {
    const scroller = pageScrollRef.current;
    const onMove = () => refreshAnchors();
    window.addEventListener("resize", onMove);
    scroller?.addEventListener("scroll", onMove);
    return () => {
      window.removeEventListener("resize", onMove);
      scroller?.removeEventListener("scroll", onMove);
    };
  }, [refreshAnchors]);

  useEffect(() => {
    setComments([]);
    setActiveCommentId(null);
    setLiveSelection(null);
    setPreviewSelected(false);
    previewRangesRef.current = {};
    if (typeof CSS !== "undefined" && "highlights" in CSS) CSS.highlights.delete("jot-comment");
  }, [slug, mode]);

  useEffect(() => {
    const onResize = () => setRailNarrow(commentRailIsNarrow(window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (mode !== "preview") return;
    const sync = () => {
      const sel = window.getSelection();
      const selected = Boolean(
        sel && !sel.isCollapsed && previewRef.current?.contains(sel.anchorNode) && sel.toString().trim()
      );
      setPreviewSelected(selected);
      refreshAnchors();
    };
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, [mode, refreshAnchors]);

  useEffect(() => {
    const mac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
    const selected = mode === "write" ? Boolean(liveSelection?.text.trim()) : previewSelected;
    const hint =
      !activeCommentId && selected
        ? commentShortcutHint({ mac, vimVisual: mode === "write" && vimMode === "visual" })
        : null;
    onCommentHint?.(hint);
  }, [activeCommentId, liveSelection, mode, onCommentHint, previewSelected, vimMode]);

  useEffect(() => () => onCommentHint?.(null), [onCommentHint]);

  useEffect(() => {
    if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
    const previewRanges = comments
      .map((comment) => previewRangesRef.current[comment.id])
      .filter((range): range is Range => Boolean(range));
    if (mode !== "preview" || previewRanges.length === 0) {
      CSS.highlights.delete("jot-comment");
      return;
    }
    CSS.highlights.set("jot-comment", new Highlight(...previewRanges));
    return () => {
      CSS.highlights.delete("jot-comment");
    };
  }, [comments, mode]);

  const focusComment = useCallback((id: string) => {
    setActiveCommentId(id);
    setComments((current) => current.map((comment) => (comment.id === id ? { ...comment, collapsed: false } : comment)));
  }, []);

  const openCommentFromSelection = useCallback(() => {
    const overlaps = (from: number, to: number) =>
      comments.find((comment) => comment.from >= 0 && from < comment.to && to > comment.from);

    if (mode === "write") {
      const range = editorRef.current?.getSelectionRange() ?? liveSelection;
      if (!range || !range.text.trim()) {
        const reopen = comments.find((comment) => comment.id === activeCommentId) ?? comments.find((comment) => comment.collapsed) ?? comments[0];
        if (reopen) focusComment(reopen.id);
        return;
      }
      const existing = overlaps(range.from, range.to);
      if (existing) {
        focusComment(existing.id);
        return;
      }
      commentSeq.current += 1;
      const id = `c${commentSeq.current}`;
      setComments((current) => [...current, { id, from: range.from, to: range.to, text: range.text, collapsed: false }]);
      setActiveCommentId(id);
      return;
    }
    const sel = window.getSelection();
    const preview = previewRef.current;
    if (!sel || sel.isCollapsed || !preview?.contains(sel.anchorNode)) {
      if (activeCommentId) focusComment(activeCommentId);
      return;
    }
    const text = sel.toString();
    if (!text.trim()) return;
    const range = sel.getRangeAt(0);
    // Carry the occurrence and nearby preview text so a repeated phrase maps
    // to the highlight the writer actually selected.
    const beforeRange = range.cloneRange();
    beforeRange.selectNodeContents(preview);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    const afterRange = range.cloneRange();
    afterRange.selectNodeContents(preview);
    afterRange.setStart(range.endContainer, range.endOffset);
    const mapped = findSelectionInBody(
      body,
      text,
      hintFromSurroundingText(beforeRange.toString(), afterRange.toString(), text)
    );
    const from = mapped?.from ?? -1;
    const to = mapped?.to ?? -1;
    const existing = from >= 0 ? overlaps(from, to) : undefined;
    if (existing) {
      focusComment(existing.id);
      return;
    }
    commentSeq.current += 1;
    const id = `c${commentSeq.current}`;
    previewRangesRef.current[id] = range.cloneRange();
    setComments((current) => [
      ...current,
      {
        id,
        from,
        to,
        text: mapped ? body.slice(mapped.from, mapped.to) : text,
        collapsed: false,
      },
    ]);
    setActiveCommentId(id);
  }, [activeCommentId, body, comments, focusComment, liveSelection, mode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === "KeyA") {
        // Read the editor directly so a vim visual selection works even before React state catches up.
        const writeSelection = mode === "write" ? editorRef.current?.getSelectionRange() : null;
        if (mode === "write" && !writeSelection && !activeCommentId && comments.length === 0) return;
        e.preventDefault();
        openCommentFromSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeCommentId, comments.length, mode, openCommentFromSelection]);

  const applySuggestion = useCallback(
    (suggestion: string): string | null => {
      const comment = comments.find((item) => item.id === activeCommentId);
      if (!comment) return "The passage changed; ask again.";
      if (mode === "write") {
        // The CodeMirror mark is the source of truth. A global search could
        // rewrite a different copy of the same phrase.
        const mapped = editorRef.current?.getCommentRange(comment.id);
        if (!mapped || body.slice(mapped.from, mapped.to) !== comment.text) {
          return "The passage changed; ask again.";
        }
        editorRef.current?.replaceRange(mapped.from, mapped.to, suggestion);
      } else {
        // Reading view keeps the mapped offsets. Searching the jot again could
        // rewrite a different copy of the same phrase.
        if (comment.from < 0 || body.slice(comment.from, comment.to) !== comment.text) {
          return "Couldn't match this passage in the jot.";
        }
        // Write through the live editor so Apply can be undone after reading view.
        editorRef.current?.replaceRange(comment.from, comment.to, suggestion);
        setMode("write");
      }
      setComments((current) => current.filter((item) => item.id !== comment.id));
      setActiveCommentId(null);
      delete previewRangesRef.current[comment.id];
      return null;
    },
    [activeCommentId, body, comments, mode]
  );

  const handleOpenNewDiagram = onNewDiagram;
  const handleEditDiagram = onEditDiagram;

  useImperativeHandle(
    ref,
    () => ({
      insertAtCursor(snippet: string) {
        if (mode !== "write") setMode("write");
        insertAtCursor(snippet);
      },
      getSelection() {
        return mode === "write" ? (editorRef.current?.getSelection() ?? "") : "";
      },
      focus() {
        if (mode !== "write") setMode("write");
        window.requestAnimationFrame(() => editorRef.current?.focus());
      },
    }),
    [insertAtCursor, mode]
  );

  const resolveImage = useCallback((src: string) => resolveMediaSrc(src, diagramVersion), [diagramVersion]);

  useEffect(() => {
    if (mode === "preview") {
      wasPreviewRef.current = true;
      return;
    }
    if (!wasPreviewRef.current) return;
    wasPreviewRef.current = false;
    window.requestAnimationFrame(() => editorRef.current?.focus());
  }, [mode]);

  // Long titles wrap onto more lines instead of scrolling sideways
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);
  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    });
    observer.observe(el.parentElement ?? el);
    return () => observer.disconnect();
  }, []);

  const handlePlanClick = async () => {
    if (!onPlan) return;
    await onPlan();
    setJustPlanned(true);
    window.setTimeout(() => setJustPlanned(false), 1800);
  };

  const handleAttachClick = async () => {
    await onAttachToTerminal();
    setJustAttached(true);
    window.setTimeout(() => setJustAttached(false), 1800);
  };

  const canSave = !isSaving && (title.trim().length > 0 || body.trim().length > 0);

  const status = !slug
    ? "Draft"
    : isSaving
      ? "Saving…"
      : isDirty
        ? "Edited"
        : lastSavedAt
          ? "Saved"
          : "";

  const iconBtn =
    "inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-800 disabled:pointer-events-none disabled:opacity-40";
  const nothingToSend = (!slug && !body.trim() && !title.trim());
  const railOpen = !railNarrow && comments.some((comment) => !comment.collapsed);
  const activeComment = comments.find((comment) => comment.id === activeCommentId) ?? null;

  return (
    <div
      className="relative flex h-full flex-col bg-white"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      {/* View header: quiet icon toolbar, like Obsidian's note header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex items-center">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void uploadImageFile(file);
                e.target.value = "";
              }
            }}
          />
          <button
            type="button"
            className={iconBtn}
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingImage}
            title="Insert image (or paste / drop one)"
          >
            {uploadingImage ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          </button>
          <EquationPopover onInsert={insertAtCursor} />
          <button type="button" className={iconBtn} onClick={handleOpenNewDiagram} title="Draw an Excalidraw diagram">
            <PenTool className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            className={iconBtn}
            onClick={() => setMode(mode === "write" ? "preview" : "write")}
            title={mode === "write" ? `Reading view (${VIEW_SHORTCUT})` : `Editing view (${VIEW_SHORTCUT})`}
            aria-label="Toggle reading view"
          >
            {mode === "write" ? <BookOpen className="h-4 w-4" /> : <PenLine className="h-4 w-4" />}
          </button>
          {slug && (
            <VisibilityButton
              slug={slug}
              visibility={jots.find((j) => j.slug === slug)?.visibility ?? "private"}
              reloadToken={historyToken}
              onChanged={onVisibilityChange}
            />
          )}
          {slug && onRestored && (
            <JotHistory
              slug={slug}
              isPrivate={(jots.find((j) => j.slug === slug)?.visibility ?? "private") === "private"}
              reloadToken={historyToken}
              className={iconBtn}
              onRestored={onRestored}
              beforeRestore={
                isDirty
                  ? async () => {
                      await onSave();
                    }
                  : undefined
              }
            />
          )}
          <button
            type="button"
            className={iconBtn}
            onClick={handleAttachClick}
            disabled={nothingToSend}
            title="Attach to Claude in the terminal (/hexle-attach)"
          >
            {justAttached ? <Check className="h-4 w-4 text-emerald-600" /> : <Paperclip className="h-4 w-4" />}
          </button>
          {onPlan && (
            <button
              type="button"
              onClick={handlePlanClick}
              disabled={nothingToSend}
              title="Turn this jot into an OpenSpec change (/hexle-plan)"
              className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-hexle-800 transition-colors hover:bg-hexle-50 disabled:pointer-events-none disabled:opacity-40"
            >
              {justPlanned ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <ClipboardList className="h-3.5 w-3.5" />}
              {justPlanned ? "Planning…" : "Plan this"}
            </button>
          )}
        </div>
      </div>

      {/* The page */}
      <div ref={pageScrollRef} className="relative min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            "mx-auto flex min-h-full w-full flex-col pb-24 pt-8",
            railOpen ? "max-w-[64rem] px-6 pr-[18.5rem] sm:px-8 sm:pr-[18.5rem]" : "max-w-[46rem] px-8 sm:px-12"
          )}
        >
          <textarea
            ref={titleRef}
            rows={1}
            value={title}
            onChange={(e) => onTitleChange(e.target.value.replace(/\r?\n/g, " "))}
            onKeyDown={(e) => {
              const atEnd = e.currentTarget.selectionStart === e.currentTarget.value.length;
              if (e.key === "Enter" || (e.key === "ArrowDown" && atEnd)) {
                e.preventDefault();
                setMode("write");
                window.requestAnimationFrame(() => editorRef.current?.focus());
              }
            }}
            placeholder="Untitled"
            aria-label="Title"
            className="w-full resize-none overflow-hidden bg-transparent font-display text-[2rem] font-bold leading-tight tracking-tight text-ink-900 placeholder:text-ink-300 focus:outline-none"
          />

          {(saveError || mediaError) && (
            <div className="mt-3 flex items-center gap-2 text-xs text-red-600">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {saveError || mediaError}
              </span>
            </div>
          )}

          <div className="relative mt-5 flex-1">
            {/* Keep CodeMirror mounted in reading view so undo, the caret and vim mode survive. */}
            <div hidden={mode !== "write"}>
              <MarkdownEditor
                key={editorEpoch}
                ref={editorRef}
                value={body}
                onChange={onBodyChange}
                placeholder="Start writing. Type [[ to link a jot, paste or drop images…"
                jots={jots}
                currentSlug={slug}
                resolveImage={resolveImage}
                imageVersion={diagramVersion}
                onEditDiagram={handleEditDiagram}
                onImageFile={(file) => void uploadImageFile(file)}
                vim={vim}
                onVimModeChange={setVimMode}
                commentRanges={comments.map((comment) => ({ id: comment.id, from: comment.from, to: comment.to }))}
                onCommentMarkerClick={focusComment}
                onSelectionChange={setLiveSelection}
                onCommentRequest={openCommentFromSelection}
                active={mode === "write"}
              />
            </div>
            {mode === "preview" && body.trim() ? (
              <article
                ref={previewRef}
                onMouseUp={() => window.requestAnimationFrame(() => refreshAnchors())}
                className="jot-markdown prose prose-ink relative max-w-none prose-h1:text-[2rem] prose-h1:font-bold prose-h1:mb-6 prose-h2:text-xl prose-h2:mt-8 prose-h3:text-lg prose-headings:tracking-tight prose-code:rounded prose-code:bg-ink-100 prose-code:px-1 prose-code:py-0.5 prose-code:font-mono prose-code:text-[14px] prose-code:before:content-none prose-code:after:content-none"
              >
                <ReactMarkdown
                  {...markdownPlugins}
                  urlTransform={(url) =>
                    url.startsWith("jot:") || url.startsWith("jot-missing:") ? url : resolveMediaSrc(url, diagramVersion)
                  }
                  components={{
                    pre: ({ children }) => (
                      <JotMarkdownPre body={body} snip={snip} usedLines={usedSnipLines}>
                        {children}
                      </JotMarkdownPre>
                    ),
                    a: ({ href, children }) => {
                      if (href?.startsWith("jot:")) {
                        const target = href.slice(4);
                        return (
                          <a
                            href={`#${target}`}
                            onClick={(e) => {
                              e.preventDefault();
                              onOpenJot?.(target);
                            }}
                            className="jot-wikilink"
                          >
                            {children}
                          </a>
                        );
                      }
                      if (href?.startsWith("jot-missing:")) {
                        return (
                          <span
                            className="jot-wikilink-missing"
                            title={`No jot called “${decodeURIComponent(href.slice(12))}” yet`}
                          >
                            {children}
                          </span>
                        );
                      }
                      return href ? (
                        <a href={href} target="_blank" rel="noreferrer">
                          {children}
                        </a>
                      ) : (
                        <>{children}</>
                      );
                    },
                    img: ({ src, alt }) => {
                      const diagramMatch = src?.match(/\/api\/files\/diagrams\/([^?]+)\.svg/);
                      const diagramName = diagramMatch ? decodeURIComponent(diagramMatch[1]) : null;
                      return (
                        <span className="group relative my-4 block not-prose">
                          <img src={src} alt={alt ?? ""} className="max-w-full rounded-lg" />
                          {diagramName && (
                            <button
                              type="button"
                              onClick={() => handleEditDiagram(diagramName)}
                              className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-white/90 px-2 py-1 text-xs font-medium text-ink-600 opacity-0 shadow-sm ring-1 ring-ink-200 transition-opacity hover:text-ink-900 group-hover:opacity-100"
                            >
                              <PenTool className="h-3 w-3" />
                              Edit
                            </button>
                          )}
                        </span>
                      );
                    },
                  }}
                >
                  {renderedBody}
                </ReactMarkdown>
              </article>
            ) : mode === "preview" ? (
              <button
                type="button"
                onClick={() => setMode("write")}
                className="text-[16px] text-ink-300 hover:text-ink-500"
              >
                Nothing here yet. Click to start writing.
              </button>
            ) : null}
          </div>

          {slug && ((linkedPlans?.length ?? 0) > 0 || outgoing.resolved.length > 0 || outgoing.missing.length > 0 || backlinks.length > 0) && (
            <div className="mt-12 space-y-5 border-t border-ink-100 pt-5">
              {linkedPlans && linkedPlans.length > 0 && (
                <FooterSection title="Plans">
                  {linkedPlans.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onOpenPlan?.(p.id)}
                      className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-ink-50"
                    >
                      <ClipboardList className="h-3.5 w-3.5 shrink-0 text-ink-400" />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink-800">
                        {p.title}
                        {p.capabilities.length > 0 && (
                          <span className="ml-2 text-xs text-ink-400">
                            {p.status === "archived" ? "updated spec " : "changes spec "}
                            {p.capabilities.join(", ")}
                          </span>
                        )}
                      </span>
                      <PlanStatusPill status={p.status} />
                      <span className="w-28 shrink-0 text-right font-mono text-[10px] text-ink-400">
                        {p.status === "archived"
                          ? `shipped ${p.archivedAt ?? ""}`
                          : p.tasksTotal > 0
                            ? `${p.tasksDone}/${p.tasksTotal} tasks`
                            : p.createdAt
                              ? `since ${p.createdAt}`
                              : ""}
                      </span>
                    </button>
                  ))}
                </FooterSection>
              )}
              {(outgoing.resolved.length > 0 || outgoing.missing.length > 0) && (
                <FooterSection title="Links to">
                  <div className="flex flex-wrap gap-1.5 px-1">
                    {outgoing.resolved.map((j) => (
                      <JotChip key={j.slug} jot={j} onOpen={onOpenJot} />
                    ))}
                    {outgoing.missing.map((target) => (
                      <span
                        key={target}
                        className="inline-flex items-center rounded-md px-2 py-1 text-sm text-ink-400 line-through decoration-ink-300"
                        title="No jot with this name yet"
                      >
                        {target}
                      </span>
                    ))}
                  </div>
                </FooterSection>
              )}
              {backlinks.length > 0 && (
                <FooterSection title="Referenced by">
                  <div className="flex flex-wrap gap-1.5 px-1">
                    {backlinks.map((j) => (
                      <JotChip key={j.slug} jot={j} onOpen={onOpenJot} />
                    ))}
                  </div>
                </FooterSection>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Status bar, bottom-right like Obsidian */}
      <div className="pointer-events-none absolute bottom-2 right-3 flex items-center gap-2 rounded-md bg-white/90 px-2 py-1 text-[11px] text-ink-400">
        <span className="tabular-nums">
          {wordCount} {wordCount === 1 ? "word" : "words"}
        </span>
        {status && <span>· {status}</span>}
        {vimMode && mode === "write" && (
          <span
            className={cn(
              "font-mono font-medium uppercase tracking-wide",
              vimMode === "normal" ? "text-ink-500" : "text-hexle-600"
            )}
          >
            · {vimMode}
          </span>
        )}
        {!slug && (
          <button
            type="button"
            onClick={() => void onSave()}
            disabled={!canSave}
            className="pointer-events-auto rounded px-1.5 py-0.5 font-medium text-ink-700 hover:bg-ink-100 disabled:opacity-40"
            title={`Create jots/<title>.md (${SAVE_SHORTCUT})`}
          >
            Create {SAVE_SHORTCUT}
          </button>
        )}
      </div>

      {isDraggingFile && (
        <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-xl border-2 border-dashed border-hexle-400 bg-hexle-50/85 text-sm font-medium text-hexle-900">
          Drop image to upload into jots/assets/
        </div>
      )}

      {mode === "preview" &&
        comments.map((comment) => {
          const anchor = commentAnchors[comment.id];
          if (!anchor) return null;
          return (
            <button
              key={comment.id}
              type="button"
              className="fixed z-30 inline-flex h-5 w-5 items-center justify-center rounded-full border border-hexle-200 bg-white text-hexle-700 shadow-sm"
              style={{ top: anchor.top, left: Math.max(8, anchor.left - 22) }}
              title="Open comment"
              aria-label="Open comment"
              data-comment-marker={comment.id}
              onClick={() => focusComment(comment.id)}
            >
              <MessageSquare className="h-3 w-3" />
            </button>
          );
        })}

      <SelectionChat
        affordance={affordance}
        comments={comments}
        activeId={activeCommentId}
        anchors={commentAnchors}
        pageRef={pageScrollRef}
        title={title}
        body={body}
        agents={agents}
        canApply={Boolean(
          activeComment &&
            (mode === "write"
              ? (() => {
                  const mapped = editorRef.current?.getCommentRange(activeComment.id);
                  return Boolean(mapped && body.slice(mapped.from, mapped.to) === activeComment.text);
                })()
              : activeComment.from >= 0 && body.slice(activeComment.from, activeComment.to) === activeComment.text)
        )}
        onAsk={openCommentFromSelection}
        onFocus={focusComment}
        onCollapse={(id) => {
          setComments((current) => current.map((comment) => (comment.id === id ? { ...comment, collapsed: true } : comment)));
          setActiveCommentId((current) => (current === id ? null : current));
        }}
        onClose={() => {
          if (!activeCommentId) return;
          setComments((current) =>
            current.map((comment) => (comment.id === activeCommentId ? { ...comment, collapsed: true } : comment))
          );
          setActiveCommentId(null);
          window.requestAnimationFrame(() => editorRef.current?.focus());
        }}
        onApply={applySuggestion}
      />
    </div>
  );
});

function FooterSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 px-1 text-[11px] font-medium uppercase tracking-wider text-ink-400">{title}</div>
      {children}
    </div>
  );
}

function JotChip({ jot, onOpen }: { jot: JotSummary; onOpen?: (slug: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(jot.slug)}
      className="inline-flex items-center gap-1.5 rounded-md bg-ink-50 px-2 py-1 text-sm text-ink-700 ring-1 ring-ink-200/70 transition-colors hover:bg-ink-100 hover:text-ink-900"
    >
      <FileText className="h-3.5 w-3.5 text-ink-400" />
      {jot.title}
    </button>
  );
}
