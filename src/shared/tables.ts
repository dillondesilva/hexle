/** Column alignment from a GFM delimiter cell. `null` is the default (left). */
export type TableAlign = "left" | "center" | "right" | null;

/** One cell in a markdown table, with document offsets of its trimmed text. */
export interface MarkdownTableCell {
  /** Trimmed source, with `\|` still escaped. */
  raw: string;
  /** Display text: `\|` becomes `|`. */
  text: string;
  from: number;
  to: number;
}

/** A GFM table found in a jot body. Lines are 1-based. */
export interface MarkdownTable {
  startLine: number;
  endLine: number;
  from: number;
  to: number;
  align: TableAlign[];
  header: MarkdownTableCell[];
  rows: MarkdownTableCell[][];
}

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const ATX = /^ {0,3}#{1,6}(?:\s|$)/;
const HR = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const QUOTE = /^ {0,3}>/;
const DELIM_CELL = /^:?-+:?$/;

interface LineInfo {
  text: string;
  from: number;
  to: number;
}

function splitLines(markdown: string): LineInfo[] {
  const lines: LineInfo[] = [];
  let from = 0;
  const parts = markdown.split("\n");
  for (let i = 0; i < parts.length; i++) {
    const text = parts[i];
    const to = from + text.length;
    lines.push({ text, from, to });
    from = to + 1;
  }
  return lines;
}

function indentWidth(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

function isFenceClose(line: string, marker: string): boolean {
  const close = /^( {0,3})(`{3,}|~{3,})\s*$/.exec(line);
  return Boolean(close && close[2][0] === marker[0] && close[2].length >= marker.length);
}

/** True when `index` is a pipe that splits cells, not an escaped `\|`. */
function isSplitPipe(line: string, index: number): boolean {
  if (line[index] !== "|") return false;
  let slashes = 0;
  for (let i = index - 1; i >= 0 && line[i] === "\\"; i--) slashes++;
  return slashes % 2 === 0;
}

function hasSplitPipe(line: string): boolean {
  for (let i = 0; i < line.length; i++) if (isSplitPipe(line, i)) return true;
  return false;
}

function unescapeCell(raw: string): string {
  return raw.replace(/\\\|/g, "|");
}

function trimRange(line: string, start: number, end: number): { start: number; end: number } {
  while (start < end && (line[start] === " " || line[start] === "\t")) start++;
  while (end > start && (line[end - 1] === " " || line[end - 1] === "\t")) end--;
  return { start, end };
}

/**
 * Split a GFM table row into cells. Leading and trailing pipes are optional.
 * Returns null when the line is not a table row.
 */
export function splitTableRow(line: string, lineFrom = 0): MarkdownTableCell[] | null {
  if (indentWidth(line) >= 4) return null;
  if (!hasSplitPipe(line)) return null;

  const cells: MarkdownTableCell[] = [];
  let start = 0;
  const push = (from: number, to: number) => {
    const trimmed = trimRange(line, from, to);
    const raw = line.slice(trimmed.start, trimmed.end);
    cells.push({
      raw,
      text: unescapeCell(raw),
      from: lineFrom + trimmed.start,
      to: lineFrom + trimmed.end,
    });
  };

  for (let i = 0; i < line.length; i++) {
    if (!isSplitPipe(line, i)) continue;
    push(start, i);
    start = i + 1;
  }
  push(start, line.length);

  if (cells.length > 0 && cells[0].raw === "" && /^\s*\|/.test(line)) cells.shift();
  if (cells.length > 0 && cells[cells.length - 1].raw === "" && /\|[ \t]*$/.test(line)) cells.pop();
  return cells.length > 0 ? cells : null;
}

/** Alignment marked on a delimiter cell, or undefined when the cell is not a delimiter. */
export function parseDelimiterAlign(cell: string): TableAlign | undefined {
  const trimmed = cell.trim();
  if (!DELIM_CELL.test(trimmed)) return undefined;
  const left = trimmed.startsWith(":");
  const right = trimmed.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

function parseDelimiterRow(line: string): TableAlign[] | null {
  const cells = splitTableRow(line);
  if (!cells) return null;
  const align: TableAlign[] = [];
  for (const cell of cells) {
    const value = parseDelimiterAlign(cell.raw);
    if (value === undefined) return null;
    align.push(value);
  }
  return align;
}

function looksLikeTableInterrupt(line: string): boolean {
  if (!line.trim()) return true;
  if (indentWidth(line) >= 4) return true;
  if (FENCE.test(line) || ATX.test(line) || HR.test(line) || QUOTE.test(line)) return true;
  return false;
}

function padRow(cells: MarkdownTableCell[], width: number, line: LineInfo): MarkdownTableCell[] {
  if (cells.length >= width) return cells.slice(0, width);
  const padded = cells.slice();
  while (padded.length < width) {
    padded.push({ raw: "", text: "", from: line.to, to: line.to });
  }
  return padded;
}

/**
 * Finds GFM tables in markdown. Fenced code, indented code and malformed
 * tables (missing or mismatched delimiter rows) are left out.
 */
export function parseMarkdownTables(markdown: string): MarkdownTable[] {
  const lines = splitLines(markdown);
  const tables: MarkdownTable[] = [];
  let fence: string | null = null;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (fence) {
      if (isFenceClose(line.text, fence)) fence = null;
      i++;
      continue;
    }
    const open = FENCE.exec(line.text);
    if (open) {
      fence = open[2];
      i++;
      continue;
    }

    if (i + 1 >= lines.length) break;
    const header = splitTableRow(line.text, line.from);
    const align = parseDelimiterRow(lines[i + 1].text);
    if (!header || !align || header.length !== align.length) {
      i++;
      continue;
    }

    const rows: MarkdownTableCell[][] = [];
    let end = i + 1;
    for (let j = i + 2; j < lines.length; j++) {
      const body = lines[j];
      if (looksLikeTableInterrupt(body.text)) break;
      const cells = splitTableRow(body.text, body.from);
      if (!cells) break;
      rows.push(padRow(cells, header.length, body));
      end = j;
    }

    tables.push({
      startLine: i + 1,
      endLine: end + 1,
      from: line.from,
      to: lines[end].to,
      align,
      header,
      rows,
    });
    i = end + 1;
  }

  return tables;
}

/** True when the selection or caret sits on the table, including its edges. */
export function tableTouchesRange(table: MarkdownTable, from: number, to: number): boolean {
  return from <= table.to && to >= table.from;
}

/** Inline markup inside a table cell, ready to turn into DOM. */
export type TableInline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "em"; text: string; children: TableInline[] }
  | { type: "strong"; text: string; children: TableInline[] }
  | { type: "del"; text: string; children: TableInline[] }
  | { type: "link"; text: string; children: TableInline[] };

const ASCII_PUNCT = /[!-\/:-@\[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;

function isSpace(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function isPunct(ch: string | undefined): boolean {
  return ch !== undefined && ASCII_PUNCT.test(ch);
}

function isWord(ch: string | undefined): boolean {
  return ch !== undefined && WORD.test(ch);
}

function pushText(tokens: TableInline[], text: string) {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last?.type === "text") last.text += text;
  else tokens.push({ type: "text", text });
}

function canOpen(source: string, at: number, len: number, mark: "*" | "_"): boolean {
  const before = source[at - 1];
  const after = source[at + len];
  if (isSpace(after)) return false;
  const left = !isSpace(after) && (!isPunct(after) || isSpace(before) || isPunct(before));
  const right = !isSpace(before) && (!isPunct(before) || isSpace(after) || isPunct(after));
  if (mark === "*") return left;
  return left && (!right || isPunct(before)) && !isWord(before);
}

function canClose(source: string, at: number, len: number, mark: "*" | "_"): boolean {
  const before = source[at - 1];
  const after = source[at + len];
  if (isSpace(before)) return false;
  const left = !isSpace(after) && (!isPunct(after) || isSpace(before) || isPunct(before));
  const right = !isSpace(before) && (!isPunct(before) || isSpace(after) || isPunct(after));
  if (mark === "*") return right;
  return right && (!left || isPunct(after)) && !isWord(after);
}

function skipCode(source: string, i: number): number {
  if (source[i] !== "`") return i;
  const end = source.indexOf("`", i + 1);
  return end > i ? end + 1 : i;
}

function findCloser(source: string, from: number, mark: string, len: number): number {
  for (let i = from; i < source.length; i++) {
    if (source[i] === "\\" && i + 1 < source.length && ASCII_PUNCT.test(source[i + 1])) {
      i++;
      continue;
    }
    if (source[i] === "`") {
      const next = skipCode(source, i);
      if (next !== i) {
        i = next - 1;
        continue;
      }
    }
    if (source.startsWith(mark.repeat(len), i) && canClose(source, i, len, mark as "*" | "_")) {
      const prevSame = source[i - 1] === mark;
      const nextSame = source[i + len] === mark;
      if (!prevSame && !nextSame) return i;
    }
  }
  return -1;
}

function findDelimCloser(source: string, from: number, delim: string): number {
  for (let i = from; i < source.length; i++) {
    if (source[i] === "\\" && i + 1 < source.length && ASCII_PUNCT.test(source[i + 1])) {
      i++;
      continue;
    }
    if (source[i] === "`") {
      const next = skipCode(source, i);
      if (next !== i) {
        i = next - 1;
        continue;
      }
    }
    if (source.startsWith(delim, i) && !isSpace(source[i - 1])) return i;
  }
  return -1;
}

/**
 * Parses a table cell's inline markdown with GFM emphasis rules: `_` does
 * not open or close inside a word, and `*` needs a non-space neighbour.
 */
export function parseTableCellInline(source: string): TableInline[] {
  const tokens: TableInline[] = [];
  let i = 0;
  while (i < source.length) {
    if (source[i] === "\\" && i + 1 < source.length && ASCII_PUNCT.test(source[i + 1])) {
      pushText(tokens, source[i + 1]);
      i += 2;
      continue;
    }
    if (source[i] === "`") {
      const end = source.indexOf("`", i + 1);
      if (end > i + 1) {
        tokens.push({ type: "code", text: source.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (source.startsWith("~~", i) && !isSpace(source[i + 2])) {
      const end = findDelimCloser(source, i + 2, "~~");
      if (end > i + 2) {
        const inner = source.slice(i + 2, end);
        tokens.push({ type: "del", text: inner, children: parseTableCellInline(inner) });
        i = end + 2;
        continue;
      }
    }
    const strongMark = source.startsWith("**", i) ? "*" : source.startsWith("__", i) ? "_" : null;
    if (strongMark && canOpen(source, i, 2, strongMark)) {
      const end = findCloser(source, i + 2, strongMark, 2);
      if (end > i + 2) {
        const inner = source.slice(i + 2, end);
        tokens.push({ type: "strong", text: inner, children: parseTableCellInline(inner) });
        i = end + 2;
        continue;
      }
    }
    const emMark: "*" | "_" | null = source[i] === "*" ? "*" : source[i] === "_" ? "_" : null;
    if (emMark && source[i + 1] !== emMark && canOpen(source, i, 1, emMark)) {
      const end = findCloser(source, i + 1, emMark, 1);
      if (end > i + 1) {
        const inner = source.slice(i + 1, end);
        tokens.push({ type: "em", text: inner, children: parseTableCellInline(inner) });
        i = end + 1;
        continue;
      }
    }
    if (source[i] === "[") {
      const close = source.indexOf("]", i + 1);
      if (close > i && source[close + 1] === "(") {
        const hrefEnd = source.indexOf(")", close + 2);
        if (hrefEnd > close + 2) {
          const inner = source.slice(i + 1, close);
          tokens.push({ type: "link", text: inner, children: parseTableCellInline(inner) });
          i = hrefEnd + 1;
          continue;
        }
      }
    }
    pushText(tokens, source[i]);
    i++;
  }
  return tokens;
}
