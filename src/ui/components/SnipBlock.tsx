import { isValidElement, type ReactNode } from "react";
import { isRunnableLanguage, parseFences, snipKey } from "@shared/snips";
import { HighlightedCode } from "@/components/CodeView";
import type { SnipEditorConfig, SnipOverlay } from "@/components/snipUi";

function ResultPanel({ overlay }: { overlay: SnipOverlay }) {
  if (overlay.running) {
    return <p className="mt-2 text-xs text-ink-500">Running this snip…</p>;
  }
  if (overlay.message) {
    return <p className="mt-2 text-xs text-red-600">{overlay.message}</p>;
  }
  const result = overlay.result;
  if (!result) return null;
  return (
    <div className="mt-2 space-y-1 text-xs">
      {result.status === "ok" && result.errors.length === 0 ? (
        <p className="text-ink-600">{result.summary || "Ran successfully."}</p>
      ) : result.summary ? (
        <p className={result.errors.length > 0 ? "text-ink-600" : "text-red-600"}>{result.summary}</p>
      ) : null}
      {result.errors.map((err, i) => (
        <p key={`${err.line ?? "x"}-${i}`} className="font-mono text-[12px] text-red-700">
          {err.line ? `Line ${err.line}: ${err.message}` : err.message}
        </p>
      ))}
      {result.suggestions.map((item) => (
        <p key={item} className="text-ink-500">
          Suggestion: {item}
        </p>
      ))}
      {result.consequences.map((item) => (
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

  return (
    <div className="not-prose my-5">
      <div className="overflow-x-auto rounded-lg border border-ink-200 bg-ink-50 px-4 py-3">
        {runnable && fence && (
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              className="rounded-md px-2 py-0.5 text-xs font-medium text-hexle-700 hover:bg-hexle-50 disabled:opacity-40"
              disabled={snip.running}
              title={snip.running ? "A snip is already running on this jot" : "Run this block with your agent"}
              onClick={() => snip.onRun({ language: fence.language, fenceBody: fence.body, openLine: fence.openLine })}
            >
              {overlay?.running ? "Running…" : "Run"}
            </button>
          </div>
        )}
        <HighlightedCode code={code} language={language} highlightLines={highlight} />
      </div>
      {overlay && <ResultPanel overlay={overlay} />}
    </div>
  );
}
