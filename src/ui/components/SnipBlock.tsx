import { isValidElement, type ReactNode } from "react";
import { Pause, Play, X } from "lucide-react";
import { isRunnableLanguage, parseFences, snipKey } from "@shared/snips";
import { HighlightedCode } from "@/components/CodeView";
import type { SnipEditorConfig, SnipFenceRef, SnipOverlay } from "@/components/snipUi";

const iconBtn =
  "inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:opacity-40";

function ResultPanel({
  overlay,
  fence,
  onClear,
}: {
  overlay: SnipOverlay;
  fence: SnipFenceRef;
  onClear: (fence: SnipFenceRef) => void;
}) {
  if (overlay.running) {
    return <p className="border-t border-ink-200 px-3 py-2 text-xs text-ink-500">Running this snip…</p>;
  }
  const failed = Boolean(overlay.message) || overlay.result?.status === "error" || (overlay.result?.errors.length ?? 0) > 0;
  const title = overlay.message
    ? "Couldn't run this snip"
    : overlay.result?.status === "ok" && (overlay.result.errors.length ?? 0) === 0
      ? "Ran successfully"
      : "Snip result";
  return (
    <div className="border-t border-ink-200 px-3 py-2 text-xs">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className={failed ? "font-medium text-red-700" : "font-medium text-ink-700"}>{title}</p>
        <button
          type="button"
          className={`${iconBtn} text-ink-400 hover:bg-ink-100 hover:text-ink-800`}
          title="Clear this result"
          aria-label="Clear this result"
          onClick={() => onClear(fence)}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {overlay.message ? <p className="text-red-600">{overlay.message}</p> : null}
      {overlay.result?.summary ? <p className="text-ink-600">{overlay.result.summary}</p> : null}
      {overlay.result?.errors.map((err, i) => (
        <p key={`${err.line ?? "x"}-${i}`} className="font-mono text-[12px] text-red-700">
          {err.line ? `Line ${err.line}: ${err.message}` : err.message}
        </p>
      ))}
      {overlay.result?.suggestions.map((item) => (
        <p key={item} className="text-ink-500">
          Suggestion: {item}
        </p>
      ))}
      {overlay.result?.consequences.map((item) => (
        <p key={item} className="text-ink-500">
          Consequence: {item}
        </p>
      ))}
    </div>
  );
}

/** Reading-view fence: Run on language-tagged blocks, with the latest snip result. */
export function JotMarkdownPre({
  children,
  body,
  snip,
  usedLines,
}: {
  children?: ReactNode;
  body: string;
  snip: SnipEditorConfig;
  usedLines: { current: Set<number> };
}) {
  const props = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : null;
  const language = /language-(\S+)/.exec(props?.className ?? "")?.[1] ?? "";
  const code = String(props?.children ?? "").replace(/\n$/, "");
  const fences = parseFences(body);
  const fence =
    fences.find(
      (item) => !usedLines.current.has(item.openLine) && item.language === language && item.body === code
    ) ??
    fences.find((item) => !usedLines.current.has(item.openLine) && item.body === code) ??
    null;
  if (fence) usedLines.current.add(fence.openLine);
  const runnable = Boolean(fence && isRunnableLanguage(fence.language));
  const overlay = fence && runnable ? snip.overlays[snipKey(fence.openLine, fence.body)] : undefined;
  const highlight = new Set(
    (overlay?.result?.errors ?? []).map((err) => err.line).filter((line): line is number => typeof line === "number")
  );
  const ref = fence ? { language: fence.language, fenceBody: fence.body, openLine: fence.openLine } : null;

  if (!runnable || !fence || !ref) {
    return (
      <pre className="not-prose my-5 overflow-x-auto rounded-lg border border-ink-200 bg-ink-50 px-4 py-3">
        <HighlightedCode code={code} language={language} highlightLines={highlight} />
      </pre>
    );
  }

  return (
    <div className="not-prose my-5 overflow-hidden rounded-lg border border-ink-200 bg-ink-50">
      <div className="flex items-center justify-between gap-2 border-b border-ink-200 px-3 py-1">
        <span className="font-mono text-[11px] text-ink-500">{fence.language}</span>
        {overlay?.running ? (
          <button
            type="button"
            className={`${iconBtn} text-[#9f1239] hover:bg-[#ffe4e6]`}
            title="Pause this snip"
            aria-label="Pause this snip"
            onClick={() => snip.onPause()}
          >
            <Pause className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            className={`${iconBtn} text-hexle-700 hover:bg-hexle-50`}
            disabled={snip.running}
            title={snip.running ? "A snip is already running on this jot" : "Run this block with your agent"}
            aria-label="Run this block"
            onClick={() => snip.onRun(ref)}
          >
            <Play className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="max-h-[22rem] overflow-auto overscroll-contain px-4 py-3">
        <HighlightedCode code={code} language={language} highlightLines={highlight} />
      </div>
      {overlay && <ResultPanel overlay={overlay} fence={ref} onClear={snip.onClear} />}
    </div>
  );
}
