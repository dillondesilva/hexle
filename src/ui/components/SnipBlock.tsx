import { isValidElement, type ReactNode } from "react";
import { isRunnableLanguage, parseFences, snipKey } from "@shared/snips";
import { HighlightedCode } from "@/components/CodeView";
import type { SnipEditorConfig, SnipFenceRef, SnipOverlay } from "@/components/snipUi";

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
    return <p className="mt-2 text-xs text-ink-500">Running this snip…</p>;
  }
  const failed = Boolean(overlay.message) || overlay.result?.status === "error" || (overlay.result?.errors.length ?? 0) > 0;
  const title = overlay.message
    ? "Couldn't run this snip"
    : overlay.result?.status === "ok" && (overlay.result.errors.length ?? 0) === 0
      ? "Ran successfully"
      : "Snip result";
  return (
    <div className="mt-2 rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-xs">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className={failed ? "font-medium text-red-700" : "font-medium text-ink-700"}>{title}</p>
        <button
          type="button"
          className="rounded-md px-2 py-0.5 text-xs font-medium text-hexle-700 hover:bg-hexle-50"
          title="Clear this result"
          onClick={() => onClear(fence)}
        >
          Clear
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

  return (
    <div className="not-prose my-5">
      <div className="overflow-x-auto rounded-lg border border-ink-200 bg-ink-50 px-4 py-3">
        {runnable && fence && ref && (
          <div className="mb-2 flex justify-end">
            {overlay?.running ? (
              <button
                type="button"
                className="rounded-md px-2 py-0.5 text-xs font-medium text-hexle-700 hover:bg-hexle-50"
                title="Pause this snip"
                onClick={() => snip.onPause()}
              >
                Pause
              </button>
            ) : (
              <button
                type="button"
                className="rounded-md px-2 py-0.5 text-xs font-medium text-hexle-700 hover:bg-hexle-50 disabled:opacity-40"
                disabled={snip.running}
                title={snip.running ? "A snip is already running on this jot" : "Run this block with your agent"}
                onClick={() => snip.onRun(ref)}
              >
                Run
              </button>
            )}
          </div>
        )}
        <HighlightedCode code={code} language={language} highlightLines={highlight} />
      </div>
      {overlay && ref && <ResultPanel overlay={overlay} fence={ref} onClear={snip.onClear} />}
    </div>
  );
}
