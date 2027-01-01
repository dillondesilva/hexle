const STORAGE_KEY = "hexle.keptConflict.v2";
const TAB_KEY = "hexle.tabId";

export interface KeptConflictDraft {
  slug: string;
  tabId: string;
  title: string;
  body: string;
  savedAt: number;
}

function readAll(): Record<string, KeptConflictDraft> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, KeptConflictDraft>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, KeptConflictDraft>): void {
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Private mode can block storage; the in-memory editor still holds the edits
  }
}

function isDraft(value: unknown): value is KeptConflictDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as KeptConflictDraft;
  return (
    typeof draft.slug === "string" &&
    typeof draft.tabId === "string" &&
    typeof draft.title === "string" &&
    typeof draft.body === "string" &&
    typeof draft.savedAt === "number"
  );
}

function stashKey(slug: string, tabId: string): string {
  return `${slug}::${tabId}`;
}

/** Stable for this tab across reloads; a new tab gets a new id. */
export function getTabId(): string {
  try {
    const existing = sessionStorage.getItem(TAB_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    sessionStorage.setItem(TAB_KEY, id);
    return id;
  } catch {
    return "tab";
  }
}

export function listKeptConflicts(slug: string): KeptConflictDraft[] {
  return Object.values(readAll())
    .filter((draft) => isDraft(draft) && draft.slug === slug)
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** This tab's kept draft, or the newest kept draft for the jot after a tab close. */
export function readKeptConflict(slug: string, tabId = getTabId()): KeptConflictDraft | null {
  const all = readAll();
  const own = all[stashKey(slug, tabId)];
  if (isDraft(own)) return own;
  return listKeptConflicts(slug)[0] ?? null;
}

export function writeKeptConflict(draft: Omit<KeptConflictDraft, "tabId" | "savedAt"> & { tabId?: string }): void {
  const tabId = draft.tabId ?? getTabId();
  const all = readAll();
  all[stashKey(draft.slug, tabId)] = {
    slug: draft.slug,
    tabId,
    title: draft.title,
    body: draft.body,
    savedAt: Date.now(),
  };
  writeAll(all);
}

/** Clears only this tab's stash. Other tabs keep theirs. */
export function clearKeptConflict(slug: string, tabId = getTabId()): void {
  const all = readAll();
  delete all[stashKey(slug, tabId)];
  writeAll(all);
}

/** Used when this browser deletes the jot, so a later create does not revive the conflict. */
export function clearKeptConflictsForSlug(slug: string): void {
  const all = readAll();
  for (const key of Object.keys(all)) {
    if (all[key]?.slug === slug) delete all[key];
  }
  writeAll(all);
}

/**
 * After a conflict the file is newer, so a normal pending copy is dropped.
 * Restore a kept draft when it still differs from what is on disk.
 */
export function shouldRestoreKeptConflict(
  draft: KeptConflictDraft | null,
  doc: { slug: string; title: string; body: string }
): draft is KeptConflictDraft {
  return Boolean(
    draft &&
      draft.slug === doc.slug &&
      (draft.title !== doc.title || draft.body !== doc.body)
  );
}

/** Prefer this tab's stash; otherwise the newest stash for the jot. */
export function pickKeptConflict(
  slug: string,
  doc: { slug: string; title: string; body: string },
  tabId = getTabId()
): KeptConflictDraft | null {
  const own = readAll()[stashKey(slug, tabId)];
  if (shouldRestoreKeptConflict(isDraft(own) ? own : null, doc)) return own;
  return listKeptConflicts(slug).find((draft) => shouldRestoreKeptConflict(draft, doc)) ?? null;
}
