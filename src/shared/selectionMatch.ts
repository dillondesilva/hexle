/** A unique span of `needle` inside a jot body. */
export interface SelectionMatch {
  from: number;
  to: number;
}

/**
 * Extra clues from the highlight, used when the same phrase appears more than once.
 * Offsets win when they still cover the passage. Otherwise occurrence and nearby
 * text pick one match, and an unresolved tie returns null.
 */
export interface SelectionHint {
  from?: number;
  to?: number;
  /** 0-based index of this highlight among the same phrase in the surrounding text. */
  occurrence?: number;
  prefix?: string;
  suffix?: string;
}

function normalizeNbsp(text: string): string {
  return text.replace(/\u00a0/g, " ");
}

function countOccurrences(haystack: string, needle: string): number[] {
  const hits: number[] = [];
  if (!needle) return hits;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) break;
    hits.push(at);
    from = at + needle.length;
  }
  return hits;
}

function collapseWithMap(body: string): { collapsed: string; map: number[] } {
  const map: number[] = [];
  let collapsed = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i] === "\u00a0" ? " " : body[i];
    if (/\s/.test(ch)) {
      if (collapsed.endsWith(" ") || collapsed.length === 0) continue;
      collapsed += " ";
      map.push(i);
    } else {
      collapsed += ch;
      map.push(i);
    }
  }
  return { collapsed, map };
}

function collapsedRange(map: number[], at: number, length: number, sourceLength: number): SelectionMatch | null {
  const from = map[at] ?? 0;
  const last = map[at + length - 1];
  const to = last === undefined ? sourceLength : last + 1;
  return from < to ? { from, to } : null;
}

function sliceMatches(body: string, from: number, to: number, needle: string): boolean {
  if (from < 0 || to > body.length || from >= to) return false;
  const slice = normalizeNbsp(body.slice(from, to));
  const text = normalizeNbsp(needle);
  if (slice === text) return true;
  return slice.replace(/\s+/g, " ").trim() === text.replace(/\s+/g, " ").trim();
}

/** Words from nearby text, ignoring markdown marks that reading view does not show. */
function contextTokens(text: string): string[] {
  return normalizeNbsp(text).match(/[A-Za-z0-9]+/g) ?? [];
}

function isSubsequence(needles: string[], haystack: string[]): boolean {
  let i = 0;
  for (const token of haystack) {
    if (token === needles[i]) i += 1;
    if (i === needles.length) return true;
  }
  return needles.length === 0;
}

function contextFits(body: string, match: SelectionMatch, hint: SelectionHint): boolean {
  const prefix = contextTokens(hint.prefix ?? "").slice(-6);
  const suffix = contextTokens(hint.suffix ?? "").slice(0, 6);
  if (prefix.length === 0 && suffix.length === 0) return true;
  const before = contextTokens(body.slice(Math.max(0, match.from - 160), match.from));
  const after = contextTokens(body.slice(match.to, Math.min(body.length, match.to + 160)));
  const prefixOk =
    prefix.length === 0 ||
    (before.length > 0 && before[before.length - 1] === prefix[prefix.length - 1] && isSubsequence(prefix, before));
  const suffixOk =
    suffix.length === 0 || (after.length > 0 && after[0] === suffix[0] && isSubsequence(suffix, after));
  return prefixOk && suffixOk;
}

function exactMatches(source: string, text: string): SelectionMatch[] {
  return countOccurrences(source, text).map((from) => ({ from, to: from + text.length }));
}

function collapsedMatches(source: string, text: string): SelectionMatch[] {
  const collapsedNeedle = text.replace(/\s+/g, " ").trim();
  if (!collapsedNeedle) return [];
  const { collapsed, map } = collapseWithMap(source);
  const matches: SelectionMatch[] = [];
  for (const at of countOccurrences(collapsed, collapsedNeedle)) {
    const range = collapsedRange(map, at, collapsedNeedle.length, source.length);
    if (range) matches.push(range);
  }
  return matches;
}

function disambiguate(body: string, matches: SelectionMatch[], hint: SelectionHint | undefined): SelectionMatch | null {
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  if (!hint) return null;

  if (typeof hint.from === "number" && typeof hint.to === "number") {
    const pinned = matches.find((match) => match.from === hint.from && match.to === hint.to);
    if (pinned) return pinned;
  }

  const hasContext = Boolean(hint.prefix || hint.suffix);
  const fitting = hasContext ? matches.filter((match) => contextFits(body, match, hint)) : matches;
  if (fitting.length === 1) return fitting[0];

  if (typeof hint.occurrence === "number" && hint.occurrence >= 0 && hint.occurrence < matches.length) {
    const candidate = matches[hint.occurrence];
    if (!hasContext || contextFits(body, candidate, hint)) return candidate;
  }
  return null;
}

/**
 * Finds `needle` in `body` when reading-view selection has to be mapped back
 * to markdown. Returns null when the passage is missing or still ambiguous.
 */
export function findSelectionInBody(body: string, needle: string, hint?: SelectionHint): SelectionMatch | null {
  const source = normalizeNbsp(body);
  const text = normalizeNbsp(needle);
  if (!text.trim()) return null;

  if (typeof hint?.from === "number" && typeof hint?.to === "number" && sliceMatches(source, hint.from, hint.to, text)) {
    return { from: hint.from, to: hint.to };
  }

  const exact = exactMatches(source, text);
  if (exact.length > 0) return disambiguate(source, exact, hint);
  return disambiguate(source, collapsedMatches(source, text), hint);
}

/** Builds a reading-view hint from the preview text before and after the highlight. */
export function hintFromSurroundingText(before: string, after: string, needle: string): SelectionHint {
  const text = normalizeNbsp(needle);
  return {
    occurrence: countOccurrences(normalizeNbsp(before), text).length,
    prefix: before.slice(-80),
    suffix: after.slice(0, 80),
  };
}
