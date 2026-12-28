/** A `$$ … $$` block. Lines are 0-based indexes. */
export interface MathBlock {
  startLine: number;
  endLine: number;
  latex: string;
  /** False when a list marker, quote marker or other text shares its lines. */
  alone: boolean;
}

/** Maths inside a line of text. `start` and `end` are columns that include the dollar signs. */
export interface MathSpan {
  line: number;
  start: number;
  end: number;
  latex: string;
}

export interface MathScan {
  blocks: MathBlock[];
  spans: MathSpan[];
  /** `$$` lines with no closing `$$`. */
  unclosed: number[];
  /** Lines of ordinary text: not in a code fence or a block. */
  textLines: number[];
}

const PREFIX = /^\s*(?:>\s?)*\s*(?:(?:[-*+]|\d+[.)])\s+)*/;
// A backtick fence can't have more backticks on its line: ```x``` is inline code
const FENCE = /^(`{3,}(?!.*`)|~{3,})/;
const QUOTE = /^\s*(?:>\s?)+/;
const LITERAL = /(`+)(?!`).*?[^`]\1(?!`)|https?:\/\/\S+/g;
// Spaces go inside both dollar signs or neither, and no digit follows, so "$5 and $10" stays text
const SPAN =
  /(?<![\\$])(?:\$\$(?!\$)((?:\\.|[^$\\])+)\$\$(?!\$)|\$((?![\s$])(?:\\.|[^$\\])*(?<!\s)|\s+(?![\s$])(?:\\.|[^$\\])*\s)\$(?![$\d]))/g;

function literalRanges(text: string): Array<[number, number]> {
  return Array.from(text.matchAll(LITERAL), (m) => [m.index, m.index + m[0].length]);
}

const overlaps = (ranges: Array<[number, number]>, start: number, end: number) =>
  ranges.some(([a, b]) => start < b && end > a);

/** Finds the equations in markdown, leaving code alone. The editor and reading view both use it. */
export function scanMath(lines: string[]): MathScan {
  const scan: MathScan = { blocks: [], spans: [], unclosed: [], textLines: [] };
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const prefix = PREFIX.exec(text)![0];
    const rest = text.slice(prefix.length);

    if (fence) {
      const close = rest.trimEnd();
      if (close.length >= fence.length && close === fence[0].repeat(close.length)) fence = null;
      continue;
    }
    const open = FENCE.exec(rest);
    if (open) {
      fence = open[1];
      continue;
    }

    if (rest.startsWith("$$")) {
      const first = rest.slice(2);
      const same = first.indexOf("$$");
      if (same < 0) {
        const quoted = prefix.includes(">");
        const body = [first];
        let end = -1;
        let after = "";
        for (let j = i + 1; j < lines.length; j++) {
          if (FENCE.test(lines[j].slice(PREFIX.exec(lines[j])![0].length))) break;
          const line = quoted ? lines[j].replace(QUOTE, "") : lines[j];
          const at = line.indexOf("$$");
          body.push(at < 0 ? line : line.slice(0, at));
          if (at >= 0) {
            end = j;
            after = line.slice(at + 2);
            break;
          }
        }
        if (end >= 0) {
          scan.blocks.push({
            startLine: i,
            endLine: end,
            latex: body.join("\n"),
            alone: !prefix.trim() && !after.trim(),
          });
          i = end;
          continue;
        }
        scan.unclosed.push(i);
      } else if (!prefix.trim() && !first.slice(same + 2).trim()) {
        scan.blocks.push({ startLine: i, endLine: i, latex: first.slice(0, same), alone: true });
        continue;
      }
    }

    scan.textLines.push(i);
    if (!text.includes("$")) continue;
    const literal = literalRanges(text);
    for (const m of text.matchAll(SPAN)) {
      const end = m.index + m[0].length;
      if (overlaps(literal, m.index, end)) continue;
      scan.spans.push({ line: i, start: m.index, end, latex: m[1] ?? m[2] });
    }
  }
  return scan;
}

/**
 * Rewrites equations into the forms remark-math accepts, which only closes a block
 * when each `$$` is on its own line. Keeps the line count, so source positions still match.
 */
export function normalizeMath(markdown: string): string {
  if (!markdown.includes("$")) return markdown;
  const lines = markdown.split(/\r?\n/);
  const { blocks, spans, unclosed, textLines } = scanMath(lines);

  // Prices: escape a dollar sign before a digit unless it opens an equation
  for (const i of textLines) {
    if (!lines[i].includes("$") || /^(?: {4}|\t)/.test(lines[i])) continue;
    const keep = literalRanges(lines[i]);
    for (const s of spans) if (s.line === i) keep.push([s.start, s.end]);
    lines[i] = lines[i].replace(/(?<![\\$])\$(?=\d)/g, (m, at: number) => (overlaps(keep, at, at + 1) ? m : "\\$"));
  }
  // An unfinished block would otherwise swallow the rest of the document
  for (const i of unclosed) lines[i] = lines[i].replace("$$", "\\$\\$");

  for (const { startLine, endLine, latex } of blocks) {
    if (startLine === endLine) continue;
    const prefix = PREFIX.exec(lines[startLine])![0];
    const last = lines[endLine];
    const opensAlone = lines[startLine].slice(prefix.length).trim() === "$$";
    if (opensAlone && last.replace(QUOTE, "").trim() === "$$") continue;
    // On one line a % comment would hide everything after it
    const joined = latex
      .split("\n")
      .map((l) => l.replace(/(?<!\\)%.*$/, "").trim())
      .filter(Boolean)
      .join(" ");
    const quote = QUOTE.exec(prefix)?.[0].trimEnd() ?? "";
    lines[startLine] = `${prefix}$$${joined}$$${last.slice(last.indexOf("$$") + 2)}`;
    for (let i = startLine + 1; i <= endLine; i++) lines[i] = quote;
  }
  return lines.join("\n");
}
