import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HexleLogo } from "@/components/brand/HexleLogo";
import {
  PanelLeft,
  Settings,
  Terminal as TerminalIcon,
} from "lucide-react";
import {
  type DiagramSummary,
  type JotConfigResponse,
  type JotSummary,
  type PlanArtifact,
  type AgentStatus,
  type PlannerStatus,
  type PlanSummary,
  type SpecSummary,
} from "@shared/types";
import { extractReferencedDiagrams } from "@shared/wordCount";
import { resolveJotLink } from "@shared/links";
import { isRunnableLanguage, parseFences, snipKey } from "@shared/snips";
import { jotApi, JotSaveConflictError } from "@/lib/api";
import { formatAgentAskPrompt } from "@shared/agentAsk";
import { saveThenHandoff } from "@/lib/agentHandoff";
import { agentCliInstalled, type SnipFenceRef, type SnipOverlay } from "@/components/snipUi";
import { isNarrowViewport, useDragResize, useLayoutState } from "@/lib/layout";
import {
  readPendingJotSave,
  readUnsavedDraft,
  shouldRestorePendingJot,
  writePendingJotSave,
  writeUnsavedDraft,
} from "@/lib/sessionDraft";
import { createSaveChain } from "@/lib/saveChain";
import {
  adoptKeptConflict,
  claimTabId,
  clearKeptConflict,
  clearKeptConflictsForSlug,
  getTabId,
  isTabAlive,
  keptConflictIsStale,
  listRestorableKeptConflicts,
  pickKeptConflict,
  releaseTab,
  touchTab,
  writeKeptConflict,
} from "@/lib/keptConflict";
import { isMacPlatform, modShortcut } from "@shared/shortcutHint";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { LeftSidebar, type WorkspaceView } from "@/components/LeftSidebar";
import { JotEditor, type JotEditorHandle } from "@/components/JotEditor";
import { PlanEditor } from "@/components/PlanEditor";
import { DiagramsPanel, diagramEmbed } from "@/components/DiagramsPanel";
import { ExcalidrawModal } from "@/components/ExcalidrawModal";
import { CodePeek } from "@/components/CodePeek";
import { QuickOpen } from "@/components/QuickOpen";
import { onOpenFileRequest, type OpenFileRequest } from "@/lib/code";
import { SettingsDialog } from "@/components/SettingsDialog";
import { OnboardingDialog } from "@/components/OnboardingDialog";
import { SnapshotButton } from "@/components/SnapshotButton";
import { TerminalTabs, type TerminalTabsHandle } from "@/components/TerminalTabs";
import { cn } from "@/lib/utils";

/** Set when running inside the jot desktop app (`?desktop=darwin|win32|linux`). */
const DESKTOP_PLATFORM = new URLSearchParams(window.location.search).get("desktop");

function slugifyPlanName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

const IS_MAC = isMacPlatform(navigator.platform, navigator.userAgent);
const SIDEBAR_SHORTCUT = modShortcut("\\", { mac: IS_MAC });
const TERMINAL_SHORTCUT = modShortcut("\\", { mac: IS_MAC, shift: true });

export function App() {
  const [config, setConfig] = useState<JotConfigResponse | null>(null);
  const [jots, setJots] = useState<JotSummary[]>([]);
  const [diagrams, setDiagrams] = useState<DiagramSummary[]>([]);
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [specs, setSpecs] = useState<SpecSummary[]>([]);
  const [planner, setPlanner] = useState<PlannerStatus | null>(null);
  const [agents, setAgents] = useState<AgentStatus | null>(null);
  const [initializingPlanner, setInitializingPlanner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [view, setView] = useState<WorkspaceView>({ kind: "jot", slug: null });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const [diagramVersion, setDiagramVersion] = useState(0);
  const [planReloadToken, setPlanReloadToken] = useState(0);
  const [diagramModal, setDiagramModal] = useState<{ open: boolean; name: string | null }>({
    open: false,
    name: null,
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** ⌘P file finder, and the file being peeked at over the centre pane. */
  const [quickOpen, setQuickOpen] = useState(false);
  const [peek, setPeek] = useState<OpenFileRequest | null>(null);
  /** Bumped after a snapshot so the jot history list reloads. */
  const [historyToken, setHistoryToken] = useState(0);
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [newPlanName, setNewPlanName] = useState("");
  const [newPlanError, setNewPlanError] = useState<string | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [commentHint, setCommentHint] = useState<string | null>(null);

  const { layout, update, toggle, resize, viewportWidth } = useLayoutState();
  const terminalRef = useRef<TerminalTabsHandle | null>(null);
  /** Terminals start the first time the Terminal tab is shown, then keep running. */
  const [terminalsStarted, setTerminalsStarted] = useState(false);
  const editorRef = useRef<JotEditorHandle | null>(null);
  const [snipBySlug, setSnipBySlug] = useState<
    Record<string, { overlays: Record<string, SnipOverlay>; runningKey: string | null; runId: string | null }>
  >({});
  /** Set when Pause lands before POST /api/snips returns a run id. */
  const snipPauseRequested = useRef(false);

  const activeSlug = view.kind === "jot" ? view.slug : null;
  const plannerReady = Boolean(planner && planner.planner !== "none" && planner.initialized);

  // Refs so watcher callbacks see current state without resubscribing
  const stateRef = useRef({ view, isDirty });
  stateRef.current = { view, isDirty };
  const draftRef = useRef({ title, body });
  draftRef.current = { title, body };
  const slugRef = useRef(activeSlug);
  slugRef.current = activeSlug;
  const lastSavedAtRef = useRef(lastSavedAt);
  lastSavedAtRef.current = lastSavedAt;
  const lastSavedTitleRef = useRef(title);
  const lastSavedBodyRef = useRef(body);
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  /** Serializes saves so a second Ctrl+S waits for the first create to finish. */
  const enqueueSaveRef = useRef(createSaveChain());
  const handleSaveRef = useRef<() => Promise<string | null>>(async () => null);
  const unloadFlushedRef = useRef(false);
  /** After a conflict, the next explicit save from this tab may overwrite. */
  const forceOverwriteRef = useRef(false);
  const conflictHoldRef = useRef(false);
  const conflictPromptRef = useRef(false);

  /* ---------------- data loading ---------------- */

  const refreshJots = useCallback(async () => {
    const list = await jotApi.listJots();
    setJots(list);
    return list;
  }, []);

  const refreshDiagrams = useCallback(async () => {
    setDiagrams(await jotApi.listDiagrams());
  }, []);

  const refreshPlans = useCallback(async () => {
    try {
      const res = await jotApi.getPlans();
      setPlanner(res.status);
      setPlans(res.plans);
      setSpecs(res.specs);
      return res;
    } catch {
      return null;
    }
  }, []);

  const closeLeftIfNarrow = useCallback(() => {
    if (isNarrowViewport()) update({ leftOpen: false });
  }, [update]);

  const syncJotUrl = useCallback((slug: string | null) => {
    const url = new URL(window.location.href);
    url.searchParams.delete("title");
    if (slug) {
      url.searchParams.set("slug", slug);
      url.searchParams.delete("mode");
    } else {
      url.searchParams.delete("slug");
      url.searchParams.set("mode", "new");
    }
    window.history.replaceState(null, "", url);
  }, []);

  const loadJot = useCallback(async (slug: string) => {
    setSaveError(null);
    forceOverwriteRef.current = false;
    conflictHoldRef.current = false;
    conflictPromptRef.current = false;
    let doc;
    try {
      doc = await jotApi.getJot(slug);
    } catch (err) {
      const kept = pickKeptConflict(slug, { slug, title: "", body: "" });
      if (kept) {
        const recreate = window.confirm(
          "This jot was deleted. Restore your kept edits? Cancel leaves the jot deleted."
        );
        if (recreate) {
          const saved = await jotApi.saveJot({ title: kept.title, body: kept.body });
          clearKeptConflict(slug, kept.tabId);
          await loadJot(saved.slug);
          return;
        }
        // Declining must not leave any stash for a later jot with the same slug
        clearKeptConflictsForSlug(slug);
      }
      throw err;
    }
    const kept = pickKeptConflict(doc.slug, doc);
    const restoreKept = Boolean(kept);
    const pending = readPendingJotSave();
    const restorePending = !restoreKept && shouldRestorePendingJot(pending, doc);
    const restored = restoreKept ? kept : restorePending ? pending : null;
    setView({ kind: "jot", slug: doc.slug });
    setTitle(restored ? restored.title : doc.title);
    setBody(restored ? restored.body : doc.body);
    setIsDirty(Boolean(restored));
    setLastSavedAt(doc.updatedAt);
    lastSavedAtRef.current = doc.updatedAt;
    lastSavedTitleRef.current = doc.title;
    lastSavedBodyRef.current = doc.body;
    slugRef.current = doc.slug;
    writeUnsavedDraft(null);
    if (restoreKept && kept) {
      const adopted = kept.tabId === getTabId() ? kept : adoptKeptConflict(kept);
      forceOverwriteRef.current = false;
      conflictHoldRef.current = true;
      setSaveError("This jot changed in another tab or on disk.");
      writePendingJotSave({
        slug: doc.slug,
        title: adopted.title,
        body: adopted.body,
        expectedUpdatedAt: doc.updatedAt,
      });
    } else if (!restorePending) {
      writePendingJotSave(null);
    }
    syncJotUrl(doc.slug);
    if (restoreKept && kept) {
      conflictPromptRef.current = true;
      const remaining = listRestorableKeptConflicts(doc.slug, doc).filter(
        (draft) => draft.tabId === getTabId() || !isTabAlive(draft.tabId)
      ).length;
      const stale = keptConflictIsStale(kept, doc);
      const loadLatest = window.confirm(
        (stale
          ? "This jot was saved again after these kept edits.\n\n"
          : "This jot changed in another tab or on disk.\n\n") +
          (remaining > 1 ? `${remaining} kept copies are waiting. This is the newest.\n\n` : "") +
          "OK loads the latest version and discards your unsaved edits here.\nCancel keeps your edits; save again to overwrite."
      );
      if (loadLatest) {
        clearKeptConflict(doc.slug);
        writePendingJotSave(null);
        forceOverwriteRef.current = false;
        conflictHoldRef.current = false;
        conflictPromptRef.current = false;
        setTitle(doc.title);
        setBody(doc.body);
        setIsDirty(false);
        setSaveError(null);
        if (pickKeptConflict(doc.slug, doc)) await loadJot(doc.slug);
      }
    }
  }, [syncJotUrl]);

  const startNewJot = useCallback((initialTitle = "", draft?: { title: string; body: string }) => {
    setView({ kind: "jot", slug: null });
    setTitle(draft?.title ?? initialTitle);
    setBody(draft?.body ?? "");
    setIsDirty(Boolean(draft && (draft.title || draft.body)));
    setSaveError(null);
    setLastSavedAt(null);
    lastSavedAtRef.current = null;
    lastSavedTitleRef.current = draft?.title ?? initialTitle;
    lastSavedBodyRef.current = draft?.body ?? "";
    slugRef.current = null;
    forceOverwriteRef.current = false;
    conflictHoldRef.current = false;
    writePendingJotSave(null);
    if (draft) writeUnsavedDraft(draft);
    else writeUnsavedDraft(initialTitle ? { title: initialTitle, body: "" } : null);
    syncJotUrl(null);
  }, [syncJotUrl]);

  /** Guard against losing unsaved edits when switching documents. */
  const confirmLeave = useCallback(async () => {
    if (view.kind !== "jot") return true; // PlanEditor flushes its own edits on unmount
    if (!isDirty) return true;
    if (view.slug) {
      const slug = view.slug;
      // Kept-after-conflict edits stay off disk until the user explicitly saves
      if (conflictHoldRef.current) {
        writeKeptConflict({
          slug,
          title,
          body,
          updatedAt: lastSavedAtRef.current ?? undefined,
        });
        writePendingJotSave({
          slug,
          title,
          body,
          expectedUpdatedAt: lastSavedAtRef.current,
        });
        return true;
      }
      writePendingJotSave({
        slug,
        title,
        body,
        expectedUpdatedAt: lastSavedAtRef.current,
      });
      try {
        const savedSlug = await enqueueSaveRef.current(async () => {
          const saved = await jotApi.saveJot({
            slug,
            title,
            body,
            expectedUpdatedAt: lastSavedAtRef.current ?? undefined,
            expectedTitle: lastSavedTitleRef.current,
            expectedBody: lastSavedBodyRef.current,
          });
          lastSavedAtRef.current = saved.updatedAt;
          lastSavedTitleRef.current = saved.title;
          lastSavedBodyRef.current = saved.body;
          writePendingJotSave(null);
          void refreshJots();
          return saved.slug;
        });
        return Boolean(savedSlug);
      } catch (err) {
        if (err instanceof JotSaveConflictError) {
          setSaveError("This jot changed in another tab or on disk.");
          const loadLatest = window.confirm(
            "This jot changed in another tab or on disk.\n\nOK loads the latest version and discards your unsaved edits here.\nCancel keeps your edits; save again to overwrite."
          );
          if (loadLatest) {
            writePendingJotSave(null);
            clearKeptConflict(slug);
            await loadJot(slug);
            return true;
          }
          if (err.jot) {
            lastSavedAtRef.current = err.jot.updatedAt;
            lastSavedTitleRef.current = err.jot.title;
            lastSavedBodyRef.current = err.jot.body;
            setLastSavedAt(err.jot.updatedAt);
          }
          forceOverwriteRef.current = false;
          conflictHoldRef.current = true;
          writeKeptConflict({
            slug,
            title,
            body,
            updatedAt: err.jot?.updatedAt ?? lastSavedAtRef.current ?? undefined,
          });
          return false;
        }
        setSaveError(err instanceof Error ? err.message : "Failed to save jot.");
        return false;
      }
    }
    const discard = window.confirm("Discard this unsaved draft?");
    if (discard) writeUnsavedDraft(null);
    return discard;
  }, [view, isDirty, body, title, refreshJots, loadJot]);

  const openJot = useCallback(
    (slug: string) => {
      if (view.kind === "jot" && view.slug === slug) return;
      void confirmLeave().then((ok) => {
        if (ok) void loadJot(slug);
      });
    },
    [view, confirmLeave, loadJot]
  );

  const openPlan = useCallback(
    (plan: PlanSummary, artifactPath?: string) => {
      const path =
        artifactPath ??
        plan.artifacts.find((a) => a.kind === "proposal")?.path ??
        plan.artifacts[0]?.path ??
        `changes/${plan.name}/proposal.md`;
      if (view.kind === "plan" && view.name === plan.id && view.path === path) return;
      void confirmLeave().then((ok) => {
        if (!ok) return;
        // Plan views are keyed by id, so an archived change and a new one of the same name stay apart
        setView({ kind: "plan", name: plan.id, path });
      });
    },
    [view, confirmLeave]
  );

  const openSpec = useCallback(
    (spec: SpecSummary) => {
      void confirmLeave().then((ok) => {
        if (ok) setView({ kind: "spec", name: spec.name, path: spec.path });
      });
    },
    [confirmLeave]
  );

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        await claimTabId();
        const [cfg, list, diags] = await Promise.all([
          jotApi.getConfig(),
          jotApi.listJots(),
          jotApi.listDiagrams(),
        ]);
        if (cancelled) return;
        setConfig(cfg);
        setJots(list);
        setDiagrams(diags);
        if (!cfg.effective.onboardingComplete) setOnboardingOpen(true);
        void refreshPlans();

        const params = new URLSearchParams(window.location.search);
        const mode = params.get("mode");
        const initialTitle = params.get("title") ?? "";
        const requestedSlug = params.get("slug");
        const storedDraft = readUnsavedDraft();

        if (mode === "new") {
          if (storedDraft && !initialTitle) startNewJot("", storedDraft);
          else startNewJot(initialTitle);
        } else if (requestedSlug) {
          try {
            await loadJot(requestedSlug);
          } catch {
            startNewJot();
          }
        } else if (storedDraft && (storedDraft.title || storedDraft.body)) {
          startNewJot("", storedDraft);
        } else if (list.length > 0) {
          await loadJot(list[0].slug);
        } else {
          startNewJot();
        }
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : "Could not connect to the Hexle server.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [loadJot, startNewJot, refreshPlans]);

  // Live file watcher: Claude, OpenSpec and git can all change files under us
  useEffect(() => {
    return jotApi.subscribeWorkspaceEvents((events) => {
      const scopes = new Set(events.map((e) => e.scope));
      if (scopes.has("jots")) {
        void refreshJots();
        const { view: v, isDirty: dirty } = stateRef.current;
        if (v.kind === "jot" && v.slug && !dirty && events.some((e) => e.path === `${v.slug}.md`)) {
          void jotApi
            .getJot(v.slug)
            .then((doc) => {
              if (stateRef.current.isDirty) return;
              // Our own autosave also fires this event. The file on disk has trailing
              // whitespace trimmed, so only reload for a real outside change, or the
              // space or newline just typed at the end would vanish.
              const draft = draftRef.current;
              if (doc.title.trim() === draft.title.trim() && doc.body.trimEnd() === draft.body.trimEnd()) return;
              setTitle(doc.title);
              setBody(doc.body);
              setLastSavedAt(doc.updatedAt);
              lastSavedAtRef.current = doc.updatedAt;
              lastSavedTitleRef.current = doc.title;
              lastSavedBodyRef.current = doc.body;
            })
            .catch(() => undefined);
        }
      }
      if (scopes.has("diagrams")) {
        void refreshDiagrams();
        setDiagramVersion((v) => v + 1);
      }
      if (scopes.has("plans") || scopes.has("jots")) {
        void refreshPlans();
      }
      if (scopes.has("plans")) {
        setPlanReloadToken((t) => t + 1);
      }
    });
  }, [refreshJots, refreshDiagrams, refreshPlans]);

  /* ---------------- jot actions ---------------- */

  const handleSave = useCallback(async (options?: { explicit?: boolean }): Promise<string | null> => {
    const run = async (): Promise<string | null> => {
      setIsSaving(true);
      setSaveError(null);
      const snapshot = { ...draftRef.current };
      const slug = slugRef.current;
      try {
        const saved = await jotApi.saveJot({
          slug: slug ?? undefined,
          ...snapshot,
          expectedUpdatedAt: slug ? lastSavedAtRef.current ?? undefined : undefined,
          expectedTitle: slug ? lastSavedTitleRef.current : undefined,
          expectedBody: slug ? lastSavedBodyRef.current : undefined,
        });
        forceOverwriteRef.current = false;
        conflictHoldRef.current = false;
        conflictPromptRef.current = false;
        slugRef.current = saved.slug;
        lastSavedAtRef.current = saved.updatedAt;
        lastSavedTitleRef.current = saved.title;
        lastSavedBodyRef.current = saved.body;
        setView({ kind: "jot", slug: saved.slug });
        setLastSavedAt(saved.updatedAt);
        writeUnsavedDraft(null);
        writePendingJotSave(null);
        if (options?.explicit) clearKeptConflict(saved.slug);
        syncJotUrl(saved.slug);
        // Keep the editor's own text: the server's copy is trimmed, and adopting it
        // would undo trailing spaces or newlines. Stay dirty if typing continued.
        const latest = draftRef.current;
        if (latest.title === snapshot.title && latest.body === snapshot.body) {
          setIsDirty(false);
        }
        await refreshJots();
        return saved.slug;
      } catch (err) {
        if (err instanceof JotSaveConflictError) {
          setSaveError("This jot changed in another tab or on disk.");
          if (!conflictPromptRef.current) {
            conflictPromptRef.current = true;
            const loadLatest = window.confirm(
              "This jot changed in another tab or on disk.\n\nOK loads the latest version and discards your unsaved edits here.\nCancel keeps your edits; save again to overwrite."
            );
            if (loadLatest && slug) {
              writePendingJotSave(null);
              clearKeptConflict(slug);
              await loadJot(slug);
            } else {
              // Keep this tab's edits; autosave stays paused until the user saves
              if (err.jot) {
                lastSavedAtRef.current = err.jot.updatedAt;
                lastSavedTitleRef.current = err.jot.title;
                lastSavedBodyRef.current = err.jot.body;
                setLastSavedAt(err.jot.updatedAt);
              }
              forceOverwriteRef.current = false;
              conflictHoldRef.current = true;
              if (slug) {
                writeKeptConflict({
                  slug,
                  title: draftRef.current.title,
                  body: draftRef.current.body,
                  updatedAt: err.jot?.updatedAt ?? lastSavedAtRef.current ?? undefined,
                });
              }
            }
          }
          return null;
        }
        setSaveError(err instanceof Error ? err.message : "Failed to save jot.");
        return null;
      } finally {
        setIsSaving(false);
      }
    };
    return enqueueSaveRef.current(run);
  }, [loadJot, refreshJots, syncJotUrl]);
  handleSaveRef.current = handleSave;

  const refreshAgents = useCallback(async () => {
    try {
      setAgents(await jotApi.getAgents());
    } catch {
      // older server: keep defaults
    }
  }, []);
  useEffect(() => {
    void refreshAgents();
  }, [refreshAgents]);

  const handleDelete = useCallback(
    async (slugToDelete: string) => {
      await jotApi.deleteJot(slugToDelete);
      clearKeptConflictsForSlug(slugToDelete);
      const list = await refreshJots();
      if (slugToDelete === activeSlug) {
        if (list.length > 0) await loadJot(list[0].slug);
        else startNewJot();
      }
    },
    [activeSlug, loadJot, refreshJots, startNewJot]
  );

  const ensureSavedSlug = useCallback(async (): Promise<string | null> => {
    if (activeSlug && !isDirty) return activeSlug;
    return handleSave();
  }, [activeSlug, isDirty, handleSave]);

  // Autosave existing jots shortly after typing stops (new drafts are created with Mod+S)
  useEffect(() => {
    if (view.kind !== "jot" || !view.slug || !isDirty || isSaving || conflictHoldRef.current) return;
    const timer = window.setTimeout(() => {
      if (!conflictHoldRef.current) void handleSave();
    }, 700);
    return () => window.clearTimeout(timer);
  }, [view, isDirty, isSaving, title, body, handleSave]);

  // Keep a reload from dropping the last keystrokes or an unsaved new draft
  useEffect(() => {
    // Boot starts as an empty draft; don't wipe sessionStorage before restore
    if (loading) return;
    if (view.kind !== "jot") return;
    if (!view.slug) {
      if (isDirty) writeUnsavedDraft({ title, body });
      else writeUnsavedDraft(null);
      return;
    }
    if (isDirty) {
      writePendingJotSave({
        slug: view.slug,
        title,
        body,
        expectedUpdatedAt: lastSavedAt,
      });
      if (conflictHoldRef.current) {
        writeKeptConflict({
          slug: view.slug,
          title,
          body,
          updatedAt: lastSavedAt ?? undefined,
        });
      }
    } else {
      writePendingJotSave(null);
    }
  }, [loading, view, isDirty, title, body, lastSavedAt]);

  useEffect(() => {
    const persistPending = () => {
      const slug = slugRef.current;
      const dirty = dirtyRef.current;
      const draft = draftRef.current;
      if (!dirty) return;
      if (!slug) {
        writeUnsavedDraft(draft);
        return;
      }
      writePendingJotSave({
        slug,
        title: draft.title,
        body: draft.body,
        expectedUpdatedAt: lastSavedAtRef.current,
      });
      if (conflictHoldRef.current) {
        writeKeptConflict({
          slug,
          title: draft.title,
          body: draft.body,
          updatedAt: lastSavedAtRef.current ?? undefined,
        });
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      persistPending();
      if ((!slugRef.current && dirtyRef.current) || conflictHoldRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const onPageHide = () => {
      releaseTab();
      persistPending();
      if (unloadFlushedRef.current) return;
      unloadFlushedRef.current = true;
      const slug = slugRef.current;
      const draft = draftRef.current;
      if (!dirtyRef.current || !slug || conflictHoldRef.current) return;
      jotApi.saveJotKeepalive({
        slug,
        title: draft.title,
        body: draft.body,
        expectedUpdatedAt: lastSavedAtRef.current ?? undefined,
        expectedTitle: lastSavedTitleRef.current,
        expectedBody: lastSavedBodyRef.current,
      });
    };
    const onPageShow = () => {
      unloadFlushedRef.current = false;
      touchTab();
    };
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return;
      persistPending();
      // The page is still alive, so a normal save can update lastSavedAt
      if (slugRef.current && dirtyRef.current && !conflictHoldRef.current) {
        void handleSaveRef.current();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    touchTab();
    const timer = window.setInterval(() => touchTab(), 1500);
    return () => {
      window.clearInterval(timer);
      releaseTab();
    };
  }, []);

  const showTerminals = useCallback(() => {
    update({ rightOpen: true });
    setTerminalsStarted(true);
  }, [update]);

  /** Runs an agent command in the active terminal tab, once the terminals are on screen. */
  const withTerminals = useCallback(
    (run: (terminals: TerminalTabsHandle) => void) => {
      showTerminals();
      let tries = 0;
      const attempt = () => {
        if (terminalRef.current) run(terminalRef.current);
        else if (tries++ < 40) window.setTimeout(attempt, 50);
      };
      // Let the sidebar open (and xterm fit) before typing into it
      window.setTimeout(attempt, 60);
    },
    [showTerminals]
  );

  const runInTerminal = useCallback(
    (command: string) => withTerminals((terminals) => terminals.runAgentCommand(command)),
    [withTerminals]
  );

  /** Apply: build the plan in its own worktree and branch, with the agent opening a PR when done. */
  const applyPlan = useCallback(
    async (name: string) => {
      try {
        const wt = await jotApi.applyPlan(name);
        withTerminals((terminals) => terminals.runInFolder(wt.projectDir, name, wt.command));
        void refreshPlans();
      } catch (err) {
        window.alert(err instanceof Error ? err.message : "Couldn't start building the plan.");
      }
    },
    [withTerminals, refreshPlans]
  );

  /** Archive: for a plan built in a worktree, only once its PR is merged; then the worktree goes too. */
  const archivePlan = useCallback(
    async (name: string) => {
      const plan = plans.find((p) => p.name === name && p.status !== "archived");
      if (plan?.worktree) {
        const ok = window.confirm(
          `Archive "${name}"?\n\nDo this once its pull request (branch ${plan.worktree.branch}) is merged and pulled into this checkout. ` +
            `Hexle will remove its worktree, keeping the branch, then archive the change here.`
        );
        if (!ok) return;
        try {
          await jotApi.removePlanWorktree(name);
        } catch (err) {
          window.alert(err instanceof Error ? err.message : "Couldn't remove the plan's worktree.");
          return;
        }
        void refreshPlans();
      }
      runInTerminal(`/openspec-archive-change ${name}`);
    },
    [plans, refreshPlans, runInTerminal]
  );

  const toggleTerminals = useCallback(() => {
    if (layout.rightOpen) update({ rightOpen: false });
    else showTerminals();
  }, [layout.rightOpen, showTerminals, update]);

  useEffect(() => {
    if (layout.rightOpen) setTerminalsStarted(true);
  }, [layout.rightOpen]);

  const handleAttachToTerminal = useCallback(async () => {
    const slug = await ensureSavedSlug();
    if (slug) runInTerminal(`/hexle-attach ${slug}`);
  }, [ensureSavedSlug, runInTerminal]);

  const handleAskAgent = useCallback(
    async (ask: { path: string; startLine?: number; endLine?: number; passage: string }) => {
      await saveThenHandoff(
        () => handleSave(),
        (slug) => {
          const prompt = formatAgentAskPrompt({ ...ask, path: `jots/${slug}.md` });
          withTerminals((terminals) => terminals.prefillAgent(prompt));
        }
      );
    },
    [handleSave, withTerminals]
  );

  const handlePlanJot = useCallback(async () => {
    const slug = await ensureSavedSlug();
    if (slug) runInTerminal(`/hexle-plan ${slug}`);
  }, [ensureSavedSlug, runInTerminal]);

  const snipSlug = activeSlug ?? "";
  const snipState = snipBySlug[snipSlug] ?? { overlays: {}, runningKey: null, runId: null };

  const patchSnip = useCallback(
    (
      slug: string,
      patch: (current: { overlays: Record<string, SnipOverlay>; runningKey: string | null; runId: string | null }) => {
        overlays: Record<string, SnipOverlay>;
        runningKey: string | null;
        runId: string | null;
      }
    ) => {
      setSnipBySlug((prev) => {
        const current = prev[slug] ?? { overlays: {}, runningKey: null, runId: null };
        return { ...prev, [slug]: patch(current) };
      });
    },
    []
  );

  const handleRunSnip = useCallback(
    async (fence: SnipFenceRef) => {
      const key = snipKey(fence.openLine, fence.fenceBody);
      let status = agents;
      if (!status) {
        try {
          status = await jotApi.getAgents();
          setAgents(status);
        } catch {
          status = null;
        }
      }
      if (!agentCliInstalled(status)) {
        patchSnip(snipSlug, (current) => ({
          ...current,
          overlays: {
            ...current.overlays,
            [key]: { running: false, result: null, message: "An agent is required to run a snip." },
          },
        }));
        return;
      }
      const slug = await ensureSavedSlug();
      if (!slug) return;
      snipPauseRequested.current = false;
      patchSnip(slug, (current) => ({
        overlays: { ...current.overlays, [key]: { running: true, result: null } },
        runningKey: key,
        runId: null,
      }));
      try {
        const run = await jotApi.startSnip({
          slug,
          language: fence.language,
          fenceBody: fence.fenceBody,
          openLine: fence.openLine,
        });
        if (snipPauseRequested.current) {
          try {
            await jotApi.cancelSnip(run.id);
          } catch {
            // the run may already have finished
          }
          terminalRef.current?.pauseSnip();
          return;
        }
        patchSnip(slug, (current) => ({ ...current, runId: run.id, runningKey: key }));
        withTerminals((terminals) => terminals.runSnipCommand(`/hexle-snip ${run.id}`));
        window.setTimeout(() => editorRef.current?.focus(), 120);
      } catch (err) {
        if (snipPauseRequested.current) return;
        patchSnip(slug, (current) => ({
          overlays: {
            ...current.overlays,
            [key]: {
              running: false,
              result: null,
              message: err instanceof Error ? err.message : "Couldn't start the snip run.",
            },
          },
          runningKey: null,
          runId: null,
        }));
      }
    },
    [agents, ensureSavedSlug, patchSnip, snipSlug, withTerminals]
  );

  const handlePauseSnip = useCallback(async () => {
    const slug = snipSlug;
    const current = snipBySlug[slug];
    if (!slug || !current?.runningKey) return;
    const key = current.runningKey;
    const runId = current.runId;
    snipPauseRequested.current = true;
    patchSnip(slug, (state) => {
      const overlays = { ...state.overlays };
      delete overlays[key];
      return { overlays, runningKey: null, runId: null };
    });
    terminalRef.current?.pauseSnip();
    if (!runId) return;
    try {
      await jotApi.cancelSnip(runId);
    } catch {
      // a finished run can stay as it is; the overlay is already gone
    }
  }, [patchSnip, snipBySlug, snipSlug]);

  const handleClearSnip = useCallback(
    (fence: SnipFenceRef) => {
      const key = snipKey(fence.openLine, fence.fenceBody);
      patchSnip(snipSlug, (current) => {
        const overlays = { ...current.overlays };
        delete overlays[key];
        return { ...current, overlays };
      });
    },
    [patchSnip, snipSlug]
  );

  useEffect(() => {
    const slug = activeSlug;
    if (!slug) return;
    const runId = snipBySlug[slug]?.runId;
    const runningKey = snipBySlug[slug]?.runningKey;
    if (!runId || !runningKey) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const run = await jotApi.getSnip(runId);
        if (cancelled || run.status === "pending") return;
        if (run.error === "Paused.") {
          patchSnip(slug, (current) => {
            const overlays = { ...current.overlays };
            delete overlays[runningKey];
            return { overlays, runningKey: null, runId: null };
          });
          return;
        }
        patchSnip(slug, (current) => ({
          overlays: {
            ...current.overlays,
            [runningKey]:
              run.status === "done"
                ? { running: false, result: run.result }
                : { running: false, result: null, message: run.error || "The snip run did not report back. Check the Snip tab." },
          },
          runningKey: null,
          runId: null,
        }));
      } catch {
        // keep polling; a dropped request shouldn't clear a live run
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeSlug, patchSnip, snipBySlug]);

  useEffect(() => {
    if (!activeSlug) return;
    const valid = new Set(
      parseFences(body)
        .filter((fence) => isRunnableLanguage(fence.language))
        .map((fence) => snipKey(fence.openLine, fence.body))
    );
    patchSnip(activeSlug, (current) => {
      const overlays = Object.fromEntries(Object.entries(current.overlays).filter(([key]) => valid.has(key)));
      const runningKey = current.runningKey && valid.has(current.runningKey) ? current.runningKey : null;
      return {
        overlays,
        runningKey,
        runId: runningKey ? current.runId : null,
      };
    });
  }, [activeSlug, body, patchSnip]);

  const snipConfig = useMemo(
    () => ({
      overlays: snipState.overlays,
      running: Boolean(snipState.runningKey),
      onRun: (fence: SnipFenceRef) => void handleRunSnip(fence),
      onPause: () => void handlePauseSnip(),
      onClear: (fence: SnipFenceRef) => handleClearSnip(fence),
    }),
    [handleClearSnip, handlePauseSnip, handleRunSnip, snipState.overlays, snipState.runningKey]
  );

  /* ---------------- planner actions ---------------- */

  const finishOnboarding = useCallback(
    async (startWriting: boolean) => {
      setOnboardingOpen(false);
      try {
        const next = await jotApi.updateConfig({ onboardingComplete: true }, "system");
        setConfig(next);
      } catch {
        // The studio stays usable; the tour can show again next launch if the save failed
      }
      if (startWriting) {
        startNewJot();
        window.setTimeout(() => editorRef.current?.focus(), 50);
      }
    },
    [startNewJot]
  );

  const handleInitPlanner = useCallback(async () => {
    setInitializingPlanner(true);
    try {
      const res = await jotApi.initPlanner();
      setPlanner(res.status);
      setPlans(res.plans);
      setSpecs(res.specs);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "OpenSpec setup failed.");
    } finally {
      setInitializingPlanner(false);
    }
  }, []);

  const handleCreatePlan = useCallback(async () => {
    const name = slugifyPlanName(newPlanName);
    if (!name) {
      setNewPlanError("Give the change a name, e.g. add-rate-limiter.");
      return;
    }
    try {
      const plan = await jotApi.createPlan(name);
      await refreshPlans();
      setNewPlanOpen(false);
      setNewPlanName("");
      setNewPlanError(null);
      openPlan(plan);
    } catch (err) {
      setNewPlanError(err instanceof Error ? err.message : "Could not create plan.");
    }
  }, [newPlanName, refreshPlans, openPlan]);

  /* ---------------- keyboard shortcuts ---------------- */

  /** The right sidebar, to tell whether a terminal has focus. */
  const terminalsAsideRef = useRef<HTMLElement | null>(null);
  /** Where the cursor was in the document before jumping to a terminal. */
  const lastDocFocusRef = useRef<HTMLElement | null>(null);
  const jotsRef = useRef(jots);
  jotsRef.current = jots;

  useEffect(() => {
    const terminalHasFocus = () => {
      const active = document.activeElement;
      return Boolean(active && terminalsAsideRef.current?.contains(active));
    };
    /** Back to the document, with the cursor where it was. */
    const focusDocument = () => {
      const last = lastDocFocusRef.current;
      if (last && last.isConnected) last.focus();
      else editorRef.current?.focus();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      // Ctrl (also on macOS) so they never clash with the browser's own tab shortcuts
      if (e.ctrlKey && !e.metaKey && e.code === "Backquote") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          withTerminals((terminals) => terminals.newTab());
        } else if (terminalHasFocus()) {
          focusDocument();
        } else {
          const active = document.activeElement;
          lastDocFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
          withTerminals((terminals) => terminals.focus());
        }
        return;
      }
      // Ctrl+Shift+[ / ]: previous / next terminal tab, or jot, depending on where you are
      if (e.ctrlKey && !e.metaKey && e.shiftKey && (e.code === "BracketLeft" || e.code === "BracketRight")) {
        e.preventDefault();
        e.stopPropagation();
        const direction = e.code === "BracketLeft" ? -1 : 1;
        if (terminalHasFocus()) {
          terminalRef.current?.cycle(direction);
          return;
        }
        const list = jotsRef.current;
        if (list.length === 0) return;
        const current = stateRef.current.view;
        const index = current.kind === "jot" && current.slug ? list.findIndex((j) => j.slug === current.slug) : -1;
        const next =
          index < 0 ? list[direction === 1 ? 0 : list.length - 1] : list[(index + direction + list.length) % list.length];
        void Promise.resolve(openJot(next.slug)).then(() => window.setTimeout(() => editorRef.current?.focus(), 150));
        return;
      }
      // Ctrl+Shift+1…9: jump to terminal tab N
      if (e.ctrlKey && !e.metaKey && e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
        e.preventDefault();
        e.stopPropagation();
        const index = Number(e.code.slice(5)) - 1;
        withTerminals((terminals) => {
          terminals.select(index);
          terminals.focus();
        });
        return;
      }
      // Mod+P: find a file in the project. Ctrl+P stays the shell's in a terminal (except on macOS, where it's ⌘P)
      if (e.code === "KeyP" && !e.shiftKey && !e.altKey && (IS_MAC ? e.metaKey : e.ctrlKey && !terminalHasFocus())) {
        e.preventDefault();
        e.stopPropagation();
        setQuickOpen(true);
        return;
      }
      if (mod && e.code === "Backslash") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) toggleTerminals();
        else toggle("leftOpen");
        return;
      }
      if (mod && e.key.toLowerCase() === "s" && stateRef.current.view.kind === "jot") {
        e.preventDefault();
        conflictHoldRef.current = false;
        conflictPromptRef.current = false;
        void handleSave({ explicit: true });
      }
    };
    // Capture phase so shortcuts still work while xterm has focus
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [handleSave, toggle, update, toggleTerminals, withTerminals, openJot]);

  // Paths clicked in a terminal (or picked in ⌘P) open in the peek
  useEffect(() => onOpenFileRequest((request) => setPeek(request)), []);
  // Opening another jot or plan puts the peek away
  const viewKey = view.kind === "jot" ? `jot:${view.slug ?? ""}` : `${view.kind}:${view.name}:${view.path}`;
  useEffect(() => setPeek(null), [viewKey]);

  /* ---------------- resize handles ---------------- */

  const dragLeft = useDragResize("x", (start, delta) => resize("leftWidth", start + delta));
  const dragRight = useDragResize("x", (start, delta) => resize("rightWidth", start - delta));

  /* ---------------- derived ---------------- */

  const liveDiagrams = useMemo(() => extractReferencedDiagrams(body), [body]);
  const linkedPlans = useMemo(() => {
    if (view.kind !== "jot" || !view.slug) return [];
    const slug = view.slug;
    const fromFrontmatter = jots.find((j) => j.slug === slug)?.plans ?? [];
    return plans.filter((p) => p.sourceJots.includes(slug) || fromFrontmatter.includes(p.name));
  }, [view, jots, plans]);
  /** Jots whose [[links]] point at the open jot. */
  const backlinks = useMemo(() => {
    if (view.kind !== "jot" || !view.slug) return [];
    const slug = view.slug;
    return jots.filter((j) => j.slug !== slug && j.links.some((target) => resolveJotLink(target, jots)?.slug === slug));
  }, [view, jots]);
  const activePlan = view.kind === "plan" ? plans.find((p) => p.id === view.name) : undefined;
  const activeSpec = view.kind === "spec" ? specs.find((s) => s.name === view.name) : undefined;

  const breadcrumb =
    view.kind === "jot"
      ? view.slug
        ? `jots / ${view.slug}.md`
        : "jots / new draft"
      : `openspec / ${view.path.split("/").join(" / ")}`;

  const desktopPlatform = DESKTOP_PLATFORM;

  const headerBtn =
    "rounded-md p-1.5 text-ink-400 transition-colors hover:bg-ink-200/60 hover:text-ink-800";

  if (bootError) {
    return (
      <div className="flex h-full items-center justify-center bg-ink-50 p-6">
        <div className="max-w-md space-y-2 rounded-2xl border border-ink-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-base font-semibold text-ink-900">Hexle server unavailable</h1>
          <p className="text-sm text-ink-500">{bootError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-white text-ink-900">
      {/* Top bar: just the pane toggles and where you are */}
      <header
        className={cn(
          "flex h-10 shrink-0 items-center justify-between gap-2 border-b border-ink-200/70 bg-ink-50 px-2",
          // Desktop app: the bar doubles as the window's title bar
          desktopPlatform && "select-none [-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag]",
          desktopPlatform === "darwin" && "pl-[78px]"
        )}
      >
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={() => toggle("leftOpen")}
            className={cn(headerBtn, layout.leftOpen && "text-ink-800")}
            title={`Toggle sidebar (${SIDEBAR_SHORTCUT})`}
            aria-label="Toggle left sidebar"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <HexleLogo className="pl-1 pr-1.5 text-[13px]" markClassName="h-4" />
          <span className="h-4 w-px shrink-0 bg-ink-200" aria-hidden="true" />
          <span className="truncate pl-1.5 text-xs text-ink-400">{breadcrumb}</span>
          {commentHint && (
            <span className="shrink-0 pl-2 text-[11px] text-ink-400" aria-live="polite">
              {commentHint}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <SnapshotButton className={headerBtn} onSnapshot={() => setHistoryToken((n) => n + 1)} />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={headerBtn}
            title="Settings"
            aria-label="Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toggleTerminals}
            className={cn(headerBtn, layout.rightOpen && "text-ink-800")}
            title={`Show or hide the agent terminals (${TERMINAL_SHORTCUT}). Ctrl+\` jumps between the document and the terminal`}
            aria-label="Toggle terminal"
          >
            <TerminalIcon className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* Narrow-screen backdrop for overlay sidebars */}
        {(layout.leftOpen || layout.rightOpen) && (
          <div
            className="absolute inset-0 z-20 bg-ink-900/20 lg:hidden"
            onClick={() => update({ leftOpen: false, rightOpen: false })}
          />
        )}

        {/* Left sidebar */}
        {layout.leftOpen && (
          <>
            <aside
              style={{ width: Math.min(layout.leftWidth, viewportWidth) }}
              className="z-30 h-full shrink-0 border-r border-ink-200/70 bg-ink-50 max-lg:absolute max-lg:left-0 max-lg:top-0 max-lg:shadow-2xl"
            >
              <LeftSidebar
                jots={jots}
                plans={plans}
                specs={specs}
                planner={planner}
                view={view}
                onSelectJot={(slug) => {
                  openJot(slug);
                  closeLeftIfNarrow();
                }}
                onNewJot={() => {
                  void confirmLeave().then((ok) => {
                    if (!ok) return;
                    startNewJot();
                    closeLeftIfNarrow();
                  });
                }}
                onDeleteJot={(s) => void handleDelete(s)}
                onSelectPlan={(p) => {
                  openPlan(p);
                  closeLeftIfNarrow();
                }}
                onNewPlan={() => {
                  setNewPlanError(null);
                  setNewPlanOpen(true);
                }}
                onSelectSpec={(spec) => {
                  openSpec(spec);
                  closeLeftIfNarrow();
                }}
                onInitPlanner={() => void handleInitPlanner()}
                initializingPlanner={initializingPlanner}
                diagramCount={diagrams.length}
                onNewDiagram={() => setDiagramModal({ open: true, name: null })}
                renderDiagrams={(q) => (
                  <DiagramsPanel
                    embedded
                    diagrams={q ? diagrams.filter((d) => d.name.toLowerCase().includes(q)) : diagrams}
                    jots={jots}
                    activeJotDiagrams={view.kind === "jot" ? liveDiagrams : []}
                    canInsert={view.kind === "jot"}
                    version={diagramVersion}
                    onOpen={(name) => setDiagramModal({ open: true, name })}
                    onInsert={(name) => editorRef.current?.insertAtCursor(`\n${diagramEmbed(name)}\n`)}
                    onNew={() => setDiagramModal({ open: true, name: null })}
                    onSelectJot={openJot}
                  />
                )}
              />
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={(e) => dragLeft(e, layout.leftWidth)}
              className="-ml-0.5 hidden w-1 shrink-0 cursor-col-resize transition-colors hover:bg-hexle-400 lg:block"
            />
          </>
        )}

        {/* Centre: the document */}
        <main className="relative flex min-w-0 flex-1 flex-col">
          {peek && (
            <CodePeek
              request={peek}
              backTo={view.kind === "jot" ? (title.trim() || view.slug || "new jot") : view.name}
              onClose={() => {
                setPeek(null);
                window.setTimeout(() => editorRef.current?.focus(), 0);
              }}
            />
          )}
          <div className="min-h-0 flex-1">
            {loading ? (
              <div className="flex h-full items-center justify-center text-sm text-ink-400">
                Loading workspace…
              </div>
            ) : view.kind === "jot" ? (
              <JotEditor
                ref={editorRef}
                slug={activeSlug}
                title={title}
                body={body}
                isDirty={isDirty}
                isSaving={isSaving}
                saveError={saveError}
                lastSavedAt={lastSavedAt}
                diagramVersion={diagramVersion}
                onTitleChange={(next) => {
                  setTitle(next);
                  setIsDirty(true);
                  if (!activeSlug) writeUnsavedDraft({ title: next, body });
                }}
                onBodyChange={(next) => {
                  setBody(next);
                  setIsDirty(true);
                  if (!activeSlug) writeUnsavedDraft({ title, body: next });
                }}
                onSave={() => handleSave({ explicit: true })}
                onAskAgent={handleAskAgent}
                onAttachToTerminal={handleAttachToTerminal}
                historyToken={historyToken}
                onVisibilityChange={() => void refreshJots()}
                onRestored={() => {
                  if (activeSlug) void loadJot(activeSlug);
                  setHistoryToken((n) => n + 1);
                }}
                onPlan={plannerReady ? handlePlanJot : undefined}
                onNewDiagram={() => setDiagramModal({ open: true, name: null })}
                onEditDiagram={(name) => setDiagramModal({ open: true, name })}
                jots={jots}
                linkedPlans={linkedPlans}
                backlinks={backlinks}
                onOpenJot={openJot}
                onOpenPlan={(id) => {
                  const plan = plans.find((p) => p.id === id);
                  if (plan) openPlan(plan);
                }}
                snip={snipConfig}
                vim={config?.effective.vimMode ?? false}
                onCommentHint={setCommentHint}
              />
            ) : (
              <PlanEditor
                key={`${view.kind}:${view.name}:${view.path}`}
                kind={view.kind}
                name={activePlan?.name ?? view.name}
                path={view.path}
                title={view.kind === "plan" ? (activePlan?.title ?? view.name) : (activeSpec?.title ?? view.name)}
                plan={activePlan}
                reloadToken={planReloadToken}
                onSelectArtifact={(a: PlanArtifact) => activePlan && openPlan(activePlan, a.path)}
                onSaved={() => void refreshPlans()}
                sourceJots={
                  activePlan
                    ? jots
                        .filter((j) => activePlan.sourceJots.includes(j.slug) || j.plans.includes(activePlan.name))
                        .map((j) => ({ slug: j.slug, title: j.title || j.slug }))
                    : []
                }
                onOpenJot={openJot}
                shapedBy={
                  view.kind === "spec"
                    ? plans
                        .filter((p) => p.capabilities.includes(view.name))
                        .sort((a, b) => (b.archivedAt ?? "9999").localeCompare(a.archivedAt ?? "9999"))
                        .map((p) => ({
                          plan: p,
                          jots: jots
                            .filter((j) => p.sourceJots.includes(j.slug) || j.plans.includes(p.name))
                            .map((j) => ({ slug: j.slug, title: j.title || j.slug })),
                        }))
                    : undefined
                }
                onOpenPlan={(id) => {
                  const plan = plans.find((p) => p.id === id);
                  if (plan) openPlan(plan);
                }}
                onApply={(name) => void applyPlan(name)}
                onArchive={(name) => void archivePlan(name)}
              />
            )}
          </div>

        </main>

        {/* Right sidebar: agent terminals. Stays mounted while closed, so they keep running */}
        <>
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={(e) => dragRight(e, layout.rightWidth)}
              className={cn(
                "-mr-0.5 hidden w-1 shrink-0 cursor-col-resize transition-colors hover:bg-hexle-400",
                layout.rightOpen && "lg:block"
              )}
            />
            <aside
              ref={terminalsAsideRef}
              style={{ width: Math.min(layout.rightWidth, viewportWidth) }}
              className={cn("z-30 flex h-full shrink-0 flex-col border-l border-night-800 bg-[#10122a] max-lg:absolute max-lg:right-0 max-lg:top-0 max-lg:shadow-2xl", !layout.rightOpen && "hidden")}
            >
              {/* Agent terminals: each tab is a running shell, kept alive while the sidebar is closed */}
              {terminalsStarted && (
                <TerminalTabs
                  ref={terminalRef}
                  projectRoot={config?.projectRoot}
                  agent={agents?.active}
                  visible={layout.rightOpen}
                />
              )}
            </aside>
        </>
      </div>

      <ExcalidrawModal
        open={diagramModal.open}
        editingDiagramName={diagramModal.name}
        onOpenChange={(open) => setDiagramModal((m) => ({ ...m, open }))}
        onSaved={() => {
          setDiagramVersion((v) => v + 1);
          void refreshDiagrams();
        }}
        onCreatedAndClosed={({ markdownEmbed }) => {
          if (view.kind === "jot") editorRef.current?.insertAtCursor(`\n${markdownEmbed}\n`);
        }}
      />

      <QuickOpen open={quickOpen} onOpenChange={setQuickOpen} onPick={(path) => setPeek({ path })} />

      <SettingsDialog
        open={settingsOpen}
        config={config}
        onOpenChange={setSettingsOpen}
        onConfigUpdated={(next) => {
          setConfig(next);
          void refreshPlans();
          void refreshAgents();
        }}
        agents={agents}
      />

      <OnboardingDialog
        open={onboardingOpen && !loading}
        agents={agents}
        planner={planner}
        onSkip={() => void finishOnboarding(false)}
        onComplete={() => void finishOnboarding(true)}
      />

      <Dialog open={newPlanOpen} onOpenChange={setNewPlanOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New OpenSpec change</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreatePlan();
            }}
          >
            <p className="text-sm text-ink-500">
              Creates <code className="font-mono text-xs">openspec/changes/&lt;name&gt;/</code> with a
              proposal and task list you can edit here. To draft one from a jot, use{" "}
              <span className="font-medium text-ink-700">Plan this →</span> instead.
            </p>
            <Input
              autoFocus
              value={newPlanName}
              onChange={(e) => setNewPlanName(e.target.value)}
              placeholder="add-rate-limiter"
              className="font-mono"
            />
            {newPlanName && (
              <p className="font-mono text-[11px] text-ink-400">
                openspec/changes/{slugifyPlanName(newPlanName) || "…"}/
              </p>
            )}
            {newPlanError && <p className="text-xs text-red-600">{newPlanError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setNewPlanOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Create change
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
