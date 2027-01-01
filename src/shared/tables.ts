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
