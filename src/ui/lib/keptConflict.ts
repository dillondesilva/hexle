const STORAGE_KEY = "hexle.keptConflict.v2";
const TAB_KEY = "hexle.tabId";
const ALIVE_KEY = "hexle.tabAlive.v1";
const ALIVE_MS = 4000;
const CHANNEL = "hexle-tab";

export interface KeptConflictDraft {
  slug: string;
  tabId: string;
  title: string;
  body: string;
  savedAt: number;
  /** File version this stash was kept against. Missing on older entries. */
  updatedAt?: string;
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
    typeof draft.savedAt === "number" &&
    (draft.updatedAt === undefined || typeof draft.updatedAt === "string")
  );
}

function stashKey(slug: string, tabId: string): string {
  return `${slug}::${tabId}`;
}

function readAlive(): Record<string, number> {
  try {
    const raw = localStorage.getItem(ALIVE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAlive(all: Record<string, number>): void {
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(ALIVE_KEY);
    else localStorage.setItem(ALIVE_KEY, JSON.stringify(all));
  } catch {
    // Private mode can block storage
  }
}

/** Mark this tab as open so another tab does not adopt its stash. */
export function touchTab(tabId = getTabId(), now = Date.now()): void {
  const all = readAlive();
  all[tabId] = now;
  writeAlive(all);
}

/** Drop the heartbeat when this tab closes, so its stash can be adopted. */
export function releaseTab(tabId = getTabId()): void {
  const all = readAlive();
  delete all[tabId];
  writeAlive(all);
}

/** A tab is alive while its heartbeat is recent. Missing means it is gone. */
export function isTabAlive(tabId: string, now = Date.now(), alive = readAlive()): boolean {
  const seen = alive[tabId];
  return typeof seen === "number" && now - seen < ALIVE_MS;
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

/**
 * Duplicate Tab copies sessionStorage, so two live tabs can share an id.
 * If another open tab already answers for this id, take a new one.
 */
export async function claimTabId(): Promise<string> {
  const current = getTabId();
  if (typeof BroadcastChannel === "undefined") {
    touchTab(current);
    return current;
  }
  const taken = await new Promise<boolean>((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const timer = window.setTimeout(() => {
      channel.close();
      resolve(false);
    }, 80);
    channel.onmessage = (event: MessageEvent<{ type?: string; tabId?: string }>) => {
      if (event.data?.type === "here" && event.data.tabId === current) {
        window.clearTimeout(timer);
        channel.close();
        resolve(true);
      }
    };
    channel.postMessage({ type: "who", tabId: current });
  });
  if (taken) {
    const next = crypto.randomUUID();
    sessionStorage.setItem(TAB_KEY, next);
    touchTab(next);
    listenForTabClaims(next);
    return next;
  }
  touchTab(current);
  listenForTabClaims(current);
  return current;
}

let listening = false;

function listenForTabClaims(tabId: string): void {
  if (listening || typeof BroadcastChannel === "undefined") return;
  listening = true;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<{ type?: string; tabId?: string }>) => {
    if (event.data?.type === "who" && event.data.tabId === tabId) {
      channel.postMessage({ type: "here", tabId });
    }
  };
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

export function writeKeptConflict(
  draft: Omit<KeptConflictDraft, "tabId" | "savedAt"> & { tabId?: string; savedAt?: number }
): void {
  const tabId = draft.tabId ?? getTabId();
  const all = readAll();
  all[stashKey(draft.slug, tabId)] = {
    slug: draft.slug,
    tabId,
    title: draft.title,
    body: draft.body,
    savedAt: draft.savedAt ?? Date.now(),
    ...(draft.updatedAt ? { updatedAt: draft.updatedAt } : {}),
  };
  writeAll(all);
}

/**
 * Take another tab's stash for this tab and delete the source entry,
 * so resolving it here cannot leave an orphan that comes back later.
 */
export function adoptKeptConflict(draft: KeptConflictDraft, tabId = getTabId()): KeptConflictDraft {
  const all = readAll();
  if (draft.tabId !== tabId) delete all[stashKey(draft.slug, draft.tabId)];
  const adopted: KeptConflictDraft = {
    slug: draft.slug,
    tabId,
    title: draft.title,
    body: draft.body,
    savedAt: draft.savedAt,
    ...(draft.updatedAt ? { updatedAt: draft.updatedAt } : {}),
  };
  all[stashKey(draft.slug, tabId)] = adopted;
  writeAll(all);
  return adopted;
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

/** Stashes for this jot whose text still differs from disk, newest first. */
export function listRestorableKeptConflicts(
  slug: string,
  doc: { slug: string; title: string; body: string }
): KeptConflictDraft[] {
  return listKeptConflicts(slug).filter((draft) => shouldRestoreKeptConflict(draft, doc));
}

/**
 * Prefer this tab's stash. Otherwise take the newest stash whose owner tab is gone.
 * A live tab keeps its own kept edits.
 */
export function pickKeptConflict(
  slug: string,
  doc: { slug: string; title: string; body: string },
  tabId = getTabId(),
  now = Date.now()
): KeptConflictDraft | null {
  const own = readAll()[stashKey(slug, tabId)];
  if (shouldRestoreKeptConflict(isDraft(own) ? own : null, doc)) return own;
  return (
    listRestorableKeptConflicts(slug, doc).find((draft) => draft.tabId === tabId || !isTabAlive(draft.tabId, now)) ??
    null
  );
}

/**
 * A stash kept against an older file version must be shown again.
 * It must not be treated as already resolved just because this tab saved later.
 */
export function keptConflictIsStale(
  draft: KeptConflictDraft,
  doc: { updatedAt: string }
): boolean {
  return Boolean(draft.updatedAt && draft.updatedAt !== doc.updatedAt);
}
