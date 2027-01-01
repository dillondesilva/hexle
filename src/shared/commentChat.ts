/** A turn in a highlight-to-chat thread. */
export interface CommentChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** What the jot editor sends when you ask the agent about a selection. */
export interface CommentChatRequest {
  title?: string;
  /** The jot body around the selection, for context. */
  body: string;
  selection: string;
  /** Start offset of the selection in `body`, when the editor knows it. */
  from?: number;
  /** End offset of the selection in `body`, when the editor knows it. */
  to?: number;
  messages: CommentChatMessage[];
}

/** The agent's answer: a comment, and optionally replacement markdown. */
export interface CommentChatReply {
  reply: string;
  /** Replacement for the selected text, or null when the agent is only answering. */
  suggestion: string | null;
}

const FENCE = /^```(?:json|markdown|md)?\s*\n([\s\S]*?)\n```$/;

/** Pulls `{reply, suggestion}` out of an agent answer, or treats the text as a plain reply. */
export function parseCommentReply(raw: string): CommentChatReply {
  const trimmed = raw.trim();
  const unfenced = trimmed.match(FENCE)?.[1]?.trim() ?? trimmed;
  // Only treat the answer as JSON when the whole payload is an object, so prose
  // that happens to contain braces stays a plain reply.
  if (unfenced.startsWith("{") && unfenced.endsWith("}")) {
    try {
      const parsed = JSON.parse(unfenced) as { reply?: unknown; suggestion?: unknown };
      const reply = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
      const suggestion =
        typeof parsed.suggestion === "string" && parsed.suggestion.trim() ? parsed.suggestion : null;
      if (reply || suggestion) {
        return { reply: reply || "Here's a suggested edit.", suggestion };
      }
    } catch {
      // fall through to the plain-text reply
    }
  }
  return { reply: trimmed, suggestion: null };
}
