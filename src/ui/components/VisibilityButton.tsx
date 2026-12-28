import { useEffect, useState } from "react";
import { Globe, Loader2, Lock } from "lucide-react";
import type { JotVisibility, JotVisibilityState } from "@shared/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { jotApi } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Private / Public pill in the jot's header. Jots are private by default and
 * stay out of git; making one public lets the next snapshot commit it. Once a
 * public jot is committed it can't be made private again.
 */
export function VisibilityButton({
  slug,
  visibility,
  reloadToken,
  onChanged,
}: {
  slug: string;
  /** From the jot list, so the pill follows edits made outside jot too. */
  visibility: JotVisibility;
  /** Bumped after a snapshot, when a public jot may have just been committed. */
  reloadToken: number;
  onChanged?: (visibility: JotVisibility) => void;
}) {
  const [state, setState] = useState<JotVisibilityState | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void jotApi
      .jotVisibility(slug)
      .then((s) => !cancelled && setState(s))
      .catch(() => !cancelled && setState(null));
    return () => {
      cancelled = true;
    };
  }, [slug, visibility, reloadToken]);

  const current = state?.visibility ?? visibility;
  const locked = state ? !state.canChange : false;
  const isPublic = current === "public";

  const change = async (next: JotVisibility) => {
    setBusy(true);
    setError(null);
    try {
      const s = await jotApi.setJotVisibility(slug, next);
      setState(s);
      onChanged?.(s.visibility);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the jot's visibility.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), setError(null))}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={isPublic ? "Public jot" : "Private jot"}
          title={
            isPublic
              ? locked
                ? "Public and committed to git"
                : "Public: the next snapshot commits it"
              : "Private: kept out of git"
          }
          className={cn(
            "mr-1 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors",
            isPublic ? "text-sky-700 hover:bg-sky-50" : "text-stone-500 hover:bg-stone-100"
          )}
        >
          {isPublic ? <Globe className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          {isPublic ? "Public" : "Private"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3 text-sm">
        {!isPublic ? (
          <>
            <div>
              <div className="font-medium text-stone-900">This jot is private</div>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                It stays on this computer and out of git, with the diagrams and images only it uses. Snapshots and{" "}
                <span className="font-mono">git add</span> leave it alone.
              </p>
            </div>
            <p className="rounded-md bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900">
              Making it public lets the next snapshot commit it to the repository. Once it's committed, it can't be
              made private again.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void change("public")}
                className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                Make public
              </button>
            </div>
          </>
        ) : locked ? (
          <div>
            <div className="font-medium text-stone-900">This jot is public</div>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              It's been committed to the repository, so it's part of its history and can't be made private again.
            </p>
          </div>
        ) : (
          <>
            <div>
              <div className="font-medium text-stone-900">This jot is public</div>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                The next snapshot commits it to the repository, and from then on it stays public. Until then you can
                still make it private.
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void change("private")}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
                Make private
              </button>
            </div>
          </>
        )}
        {error && <p className="text-xs text-red-700">{error}</p>}
      </PopoverContent>
    </Popover>
  );
}
