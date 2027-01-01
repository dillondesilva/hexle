/** 1-based line range of a body offset span. */
export function lineRangeForOffsets(body: string, from: number, to: number): { startLine: number; endLine: number } {
  const start = Math.max(0, Math.min(from, body.length));
  const end = Math.max(start, Math.min(to, body.length));
  const startLine = body.slice(0, start).split("\n").length;
  const endLine = body.slice(0, Math.max(start, end === start ? start : end - 1)).split("\n").length;
  return { startLine, endLine };
}

function quotePassage(passage: string): string {
  return passage
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
}

/**
 * Prompt prefilled in the agent terminal. Ends with a blank line so the
 * cursor sits after the quote and the user can type their request.
 */
export function formatAgentAskPrompt(input: {
  path: string;
  startLine?: number;
  endLine?: number;
  passage: string;
}): string {
  const range =
    input.startLine != null && input.endLine != null
      ? input.startLine === input.endLine
        ? ` (line ${input.startLine})`
        : ` (lines ${input.startLine}-${input.endLine})`
      : "";
  return `${input.path}${range}\n\n${quotePassage(input.passage)}\n\n`;
}
