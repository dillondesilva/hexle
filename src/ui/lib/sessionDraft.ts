const DRAFT_KEY = "hexle.unsavedDraft.v1";
const PENDING_KEY = "hexle.pendingJotSave.v1";

export interface UnsavedDraft {
  title: string;
  body: string;
}

export interface PendingJotSave {
  slug: string;
  title: string;
  body: string;
  expectedUpdatedAt: string | null;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode can block storage; the in-memory editor still works
  }
}

/** Unsaved new jot, kept so a reload can restore it. */
export function readUnsavedDraft(): UnsavedDraft | null {
  const draft = readJson<UnsavedDraft>(DRAFT_KEY);
  if (!draft || typeof draft.title !== "string" || typeof draft.body !== "string") return null;
  return draft;
}

export function writeUnsavedDraft(draft: UnsavedDraft | null): void {
  writeJson(DRAFT_KEY, draft);
}

/** Last dirty edit of an existing jot, restored if a reload beat the save. */
export function readPendingJotSave(): PendingJotSave | null {
  const pending = readJson<PendingJotSave>(PENDING_KEY);
  if (!pending || typeof pending.slug !== "string" || typeof pending.title !== "string" || typeof pending.body !== "string") {
    return null;
  }
  if (pending.expectedUpdatedAt !== null && typeof pending.expectedUpdatedAt !== "string") return null;
  return pending;
}

/** Restore a pending edit only when it still belongs to this unchanged jot. */
export function shouldRestorePendingJot(
  pending: PendingJotSave | null,
  doc: { slug: string; title: string; body: string; updatedAt: string }
): pending is PendingJotSave {
  return Boolean(
    pending &&
      pending.slug === doc.slug &&
      pending.expectedUpdatedAt === doc.updatedAt &&
      (pending.title !== doc.title || pending.body !== doc.body)
  );
}

export function writePendingJotSave(pending: PendingJotSave | null): void {
  writeJson(PENDING_KEY, pending);
}
