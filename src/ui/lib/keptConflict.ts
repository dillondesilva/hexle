const STORAGE_KEY = "hexle.keptConflict.v1";

export interface KeptConflictDraft {
  slug: string;
  title: string;
  body: string;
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
  return typeof draft.slug === "string" && typeof draft.title === "string" && typeof draft.body === "string";
}

/** Kept-after-conflict edits, stored per slug so a closed tab can restore them. */
export function readKeptConflict(slug: string): KeptConflictDraft | null {
  const draft = readAll()[slug];
  return isDraft(draft) && draft.slug === slug ? draft : null;
}

export function writeKeptConflict(draft: KeptConflictDraft | null, slug = draft?.slug): void {
  if (!slug) return;
  const all = readAll();
  if (!draft) delete all[slug];
  else all[slug] = draft;
  writeAll(all);
}

/**
 * After a conflict the file is newer, so a normal pending copy is dropped.
 * Restore the kept draft when it still differs from what is on disk.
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
