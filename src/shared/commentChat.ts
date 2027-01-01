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
  const jsonText = extractJsonObject(unfenced) ?? extractJsonObject(trimmed);
  if (jsonText) {
    try {
      const parsed = JSON.parse(jsonText) as { reply?: unknown; suggestion?: unknown };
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

function extractJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}
