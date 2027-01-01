import { useEffect, useRef, useState } from "react";
import { Check, Loader2, MessageSquarePlus, X } from "lucide-react";
import { AGENT_NAMES, type AgentStatus } from "@shared/types";
import type { CommentChatMessage, CommentChatReply } from "@shared/commentChat";
import { jotApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { agentCliInstalled } from "@/components/snipUi";

export interface SelectionAnchor {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export interface OpenComment {
  from: number;
  to: number;
  text: string;
}

interface SelectionChatProps {
  /** Viewport box of the current selection, when the Ask button should show. */
  affordance: SelectionAnchor | null;
  /** Viewport box of the highlighted passage, when the chat is open. */
  anchor: SelectionAnchor | null;
  comment: OpenComment | null;
  title: string;
  body: string;
  agents: AgentStatus | null;
  canApply: boolean;
  onAsk: () => void;
  onClose: () => void;
  onApply: (suggestion: string) => void;
}

const QUICK = [
  { id: "rewrite", label: "Rewrite", prompt: "Rewrite the highlighted text more clearly, keeping the meaning." },
  { id: "expand", label: "Expand", prompt: "Expand the highlighted text with a bit more detail." },
  { id: "tighten", label: "Tighten", prompt: "Tighten the highlighted text. Cut filler and keep the point." },
] as const;

function missingAgentCopy(agents: AgentStatus | null): string | null {
  if (!agents) return null;
  if (agentCliInstalled(agents)) return null;
  const name = AGENT_NAMES[agents.active];
  if (agents.active === "opencode") {
    return `${name} isn't installed. Install it, or pick another agent in Settings.`;
  }
  if (agents.active === "cursor") {
    return `${name}'s agent CLI isn't installed. Install it and sign in, or pick another agent in Settings.`;
  }
  return `${name} isn't installed. Install Claude Code, or pick another agent in Settings.`;
}

function placeCard(anchor: SelectionAnchor, width: number, height: number): { top: number; left: number } {
  const gap = 12;
  const pad = 12;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const top = Math.min(Math.max(pad, anchor.top), Math.max(pad, vh - height - pad));
  // Sit in the margin beside the highlight so the passage stays readable.
  if (anchor.right + gap + width <= vw - pad) {
    return { top, left: anchor.right + gap };
  }
  // Keep the card in the document pane, not over the sidebar.
  if (anchor.left - gap - width >= 280) {
    return { top, left: anchor.left - gap - width };
  }
  let below = anchor.bottom + gap;
  if (below + height > vh - pad) below = Math.max(pad, anchor.top - height - gap);
  return { top: below, left: Math.min(Math.max(pad, anchor.left), vw - width - pad) };
}

function placeAsk(anchor: SelectionAnchor): { top: number; left: number } {
  const pad = 12;
  const width = 76;
  const height = 32;
  // Sit just after the highlight so the selected words stay visible.
  let left = anchor.right + 8;
  let top = anchor.bottom - height;
  if (left + width > window.innerWidth - pad) {
    left = Math.min(Math.max(pad, anchor.left), window.innerWidth - width - pad);
    top = anchor.top - height - 6;
    if (top < pad) top = Math.min(anchor.bottom + 6, window.innerHeight - height - pad);
  }
  return {
    top: Math.min(Math.max(pad, top), window.innerHeight - height - pad),
    left: Math.min(Math.max(pad, left), window.innerWidth - width - pad),
  };
}

/** Floating Ask button and the comment chat anchored to a highlighted passage. */
export function SelectionChat({
  affordance,
  anchor,
  comment,
  title,
  body,
  agents,
  canApply,
  onAsk,
  onClose,
  onApply,
}: SelectionChatProps) {
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<CommentChatMessage[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const missing = missingAgentCopy(agents);
  const agentName = agents ? AGENT_NAMES[agents.active] : "your agent";

  useEffect(() => {
    setDraft("");
    setMessages([]);
    setPending(false);
    setError(null);
    setSuggestion(null);
    abortRef.current?.abort();
    abortRef.current = null;
    if (comment) window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [comment?.from, comment?.to, comment?.text]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [messages, pending, suggestion, error]);

  useEffect(() => {
    if (!comment) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        abortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [comment, onClose]);

  const send = async (prompt: string) => {
    const text = prompt.trim();
    if (!text || pending || !comment) return;
    if (missing) {
      setError(missing);
      return;
    }
    const nextMessages: CommentChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(nextMessages);
    setDraft("");
    setPending(true);
    setError(null);
    setSuggestion(null);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      const result: CommentChatReply = await jotApi.commentChat(
        {
          title,
          body,
          selection: comment.text,
          messages: nextMessages,
        },
        abort.signal
      );
      if (abort.signal.aborted) return;
      setMessages([...nextMessages, { role: "assistant", content: result.reply }]);
      setSuggestion(result.suggestion);
    } catch (err) {
      if (abort.signal.aborted) return;
      setError(err instanceof Error ? err.message : "The agent couldn't answer.");
    } finally {
      if (abortRef.current === abort) abortRef.current = null;
      setPending(false);
    }
  };

  const askStyle = affordance ? placeAsk(affordance) : undefined;

  const cardWidth = 340;
  const cardStyle = anchor ? placeCard(anchor, cardWidth, 360) : undefined;

  return (
    <>
      {affordance && !comment && askStyle && (
        <button
          type="button"
          className="fixed z-40 inline-flex h-8 items-center gap-1.5 rounded-full border border-ink-200 bg-white px-2.5 text-xs font-medium text-ink-700 shadow-md hover:border-hexle-300 hover:text-hexle-800"
          style={askStyle}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onAsk}
          title="Ask your agent about this selection"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 text-hexle-600" />
          Ask
        </button>
      )}

      {comment && cardStyle && (
        <div
          className="fixed z-40 flex w-[340px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-ink-200 bg-white shadow-lg"
          style={cardStyle}
          role="dialog"
          aria-label="Comment on selection"
        >
          <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-3 py-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-ink-800">Comment</div>
              <div className="truncate text-[11px] text-ink-400">{agentName}</div>
            </div>
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-800"
              onClick={() => {
                abortRef.current?.abort();
                onClose();
              }}
              title="Close"
              aria-label="Close comment"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="border-b border-ink-100 bg-hexle-50/70 px-3 py-2">
            <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-ink-400">Highlighted</div>
            <p className="line-clamp-3 text-xs leading-relaxed text-ink-700">{comment.text}</p>
          </div>

          <div ref={threadRef} className="max-h-52 space-y-2 overflow-y-auto px-3 py-2">
            {messages.length === 0 && !pending && !missing && (
              <p className="text-xs leading-relaxed text-ink-500">
                Ask {agentName} to rewrite, expand, or tighten this passage, or ask a question about it.
              </p>
            )}
            {missing && messages.length === 0 && (
              <p className="text-xs leading-relaxed text-hexle-800">{missing}</p>
            )}
            {messages.map((message, i) => (
              <div
                key={`${message.role}-${i}`}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 text-xs leading-relaxed",
                  message.role === "user" ? "bg-ink-50 text-ink-800" : "bg-white text-ink-700 ring-1 ring-ink-100"
                )}
              >
                {message.content}
              </div>
            ))}
            {pending && (
              <div className="flex items-center gap-1.5 text-xs text-ink-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {agentName} is thinking…
              </div>
            )}
            {error && <p className="text-xs leading-relaxed text-red-600">{error}</p>}
            {suggestion && (
              <div className="rounded-lg border border-hexle-200 bg-hexle-50/80 p-2">
                <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-hexle-700">Suggested edit</div>
                <pre className="max-h-28 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-ink-800">
                  {suggestion}
                </pre>
                <div className="mt-2 flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canApply}
                    onClick={() => onApply(suggestion)}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-hexle-700 px-2 text-xs font-medium text-white hover:bg-hexle-800 disabled:opacity-40"
                    title={canApply ? "Replace the highlighted text" : "Couldn't match this passage in the jot"}
                  >
                    <Check className="h-3 w-3" />
                    Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => setSuggestion(null)}
                    className="inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-ink-500 hover:bg-white hover:text-ink-800"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-ink-100 px-3 py-2">
            <div className="mb-1.5 flex flex-wrap gap-1">
              {QUICK.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={pending || Boolean(missing)}
                  onClick={() => void send(item.prompt)}
                  className="rounded-md bg-ink-50 px-2 py-0.5 text-[11px] font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900 disabled:opacity-40"
                >
                  {item.label}
                </button>
              ))}
            </div>
            <textarea
              ref={inputRef}
              rows={2}
              value={draft}
              disabled={pending}
              placeholder={missing ? "Install an agent to chat" : "Ask about this passage…"}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
              className="w-full resize-none rounded-md border border-ink-200 bg-white px-2 py-1.5 text-xs text-ink-800 placeholder:text-ink-300 focus:border-hexle-300 focus:outline-none"
            />
            <div className="mt-1.5 flex justify-end">
              <button
                type="button"
                disabled={pending || !draft.trim() || Boolean(missing)}
                onClick={() => void send(draft)}
                className="inline-flex h-7 items-center rounded-md bg-ink-900 px-2.5 text-xs font-medium text-white hover:bg-ink-800 disabled:opacity-40"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Finds `needle` in `haystack`. Used when reading-view selection has to be mapped back to markdown. */
export function findSelectionInBody(body: string, needle: string): { from: number; to: number } | null {
  const text = needle.replace(/\u00a0/g, " ");
  if (!text.trim()) return null;
  const first = body.indexOf(text);
  if (first >= 0) return { from: first, to: first + text.length };

  const collapsedNeedle = text.replace(/\s+/g, " ").trim();
  if (!collapsedNeedle) return null;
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
  const at = collapsed.indexOf(collapsedNeedle);
  if (at < 0) return null;
  const from = map[at] ?? 0;
  const last = map[at + collapsedNeedle.length - 1];
  const to = last === undefined ? body.length : last + 1;
  return from < to ? { from, to } : null;
}
