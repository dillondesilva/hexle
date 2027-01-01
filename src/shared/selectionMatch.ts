/** A unique span of `needle` inside a jot body. */
export interface SelectionMatch {
  from: number;
  to: number;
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

/**
 * Finds `needle` in `body` when reading-view selection has to be mapped back
 * to markdown. Returns null when the passage is missing or appears more than once.
 */
export function findSelectionInBody(body: string, needle: string): SelectionMatch | null {
  const source = normalizeNbsp(body);
  const text = normalizeNbsp(needle);
  if (!text.trim()) return null;

  const exact = countOccurrences(source, text);
  if (exact.length === 1) return { from: exact[0], to: exact[0] + text.length };
  if (exact.length > 1) return null;

  const collapsedNeedle = text.replace(/\s+/g, " ").trim();
  if (!collapsedNeedle) return null;
  const { collapsed, map } = collapseWithMap(source);
  const loose = countOccurrences(collapsed, collapsedNeedle);
  if (loose.length !== 1) return null;
  const at = loose[0];
  const from = map[at] ?? 0;
  const last = map[at + collapsedNeedle.length - 1];
  const to = last === undefined ? source.length : last + 1;
  return from < to ? { from, to } : null;
}
