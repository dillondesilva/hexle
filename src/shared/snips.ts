/** Languages that stay diagrams or maths: they never get a Run control. */
const SKIP_LANGUAGES = new Set(["math", "mermaid", "excalidraw"]);

export const SNIP_RUN_TIMEOUT_MS = 10 * 60 * 1000;

export interface SnipFence {
  /** Language tag as written, or "" when the fence has none. */
  language: string;
  /** Fence body without the opening or closing line. */
  body: string;
  /** 1-based line of the opening fence in the jot body. */
  openLine: number;
  /** 1-based line of the closing fence in the jot body. */
  closeLine: number;
}

export interface SnipError {
  /** 1-based line within the fence body. Missing means show the message on the block. */
  line?: number;
  message: string;
}

export interface SnipResult {
  status: "ok" | "error";
  summary: string;
  errors: SnipError[];
  suggestions: string[];
  consequences: string[];
}

export interface SnipRequest {
  id: string;
  slug: string;
  jotPath: string;
  jotBody: string;
  language: string;
  fenceBody: string;
  openLine: number;
  startedAt: string;
}

export type SnipRunStatus = "pending" | "done" | "failed";

export interface SnipRun {
  id: string;
  status: SnipRunStatus;
  request: SnipRequest;
  result: SnipResult | null;
  /** Set when the run failed without a result file (timeout, bad JSON). */
  error?: string;
}

export interface StartSnipPayload {
  slug: string;
  language: string;
  fenceBody: string;
  openLine: number;
}

/** True when a fence should show Run: it has a language, and it isn't maths or a diagram. */
export function isRunnableLanguage(language: string): boolean {
  const tag = language.trim().toLowerCase();
  return tag.length > 0 && !SKIP_LANGUAGES.has(tag);
}

/** Key a snip result to the fence it belongs to, so an edit drops a stale overlay. */
export function snipKey(openLine: number, fenceBody: string): string {
  return `${openLine}\n${fenceBody}`;
}

/**
 * Walk a jot body and collect every fenced block. Opening-fence lines are
 * 1-based so they match the editor and the snip request.
 */
export function parseFences(markdown: string): SnipFence[] {
  const lines = markdown.split(/\r?\n/);
  const fences: SnipFence[] = [];
  let i = 0;
  while (i < lines.length) {
    const open = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (!open) {
      i++;
      continue;
    }
    const marker = open[2];
    const info = open[3].trim();
    const language = info.split(/\s+/)[0] ?? "";
    const openLine = i + 1;
    i++;
    const bodyLines: string[] = [];
    let closed = false;
    while (i < lines.length) {
      const close = /^( {0,3})(`{3,}|~{3,})\s*$/.exec(lines[i]);
      if (close && close[2][0] === marker[0] && close[2].length >= marker.length) {
        fences.push({
          language,
          body: bodyLines.join("\n"),
          openLine,
          closeLine: i + 1,
        });
        closed = true;
        i++;
        break;
      }
      bodyLines.push(lines[i]);
      i++;
    }
    if (!closed) {
      fences.push({
        language,
        body: bodyLines.join("\n"),
        openLine,
        closeLine: lines.length,
      });
    }
  }
  return fences;
}

/** Find the fence that starts on this opening line, if the saved jot still has it. */
export function fenceAt(markdown: string, openLine: number): SnipFence | null {
  return parseFences(markdown).find((fence) => fence.openLine === openLine) ?? null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

/** Read a result.json payload, dropping fields Hexle doesn't show. */
export function parseSnipResult(value: unknown): SnipResult | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.status !== "ok" && raw.status !== "error") return null;
  const errors: SnipError[] = [];
  if (Array.isArray(raw.errors)) {
    for (const item of raw.errors) {
      if (!item || typeof item !== "object") continue;
      const err = item as Record<string, unknown>;
      if (typeof err.message !== "string" || !err.message.trim()) continue;
      const line = typeof err.line === "number" && Number.isInteger(err.line) && err.line >= 1 ? err.line : undefined;
      errors.push(line ? { line, message: err.message } : { message: err.message });
    }
  }
  return {
    status: raw.status,
    summary: typeof raw.summary === "string" ? raw.summary : "",
    errors,
    suggestions: asStringArray(raw.suggestions),
    consequences: asStringArray(raw.consequences),
  };
}
