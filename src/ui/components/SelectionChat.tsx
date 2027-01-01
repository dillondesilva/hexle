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
  /** Returns an error message when the jot must stay unchanged. */
  onApply: (suggestion: string) => string | null;
}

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
          from: comment.from >= 0 ? comment.from : undefined,
          to: comment.to >= 0 ? comment.to : undefined,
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

  const cardWidth = 300;
  const cardStyle = anchor ? placeCard(anchor, cardWidth, 280) : undefined;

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
          className="fixed z-40 flex w-[300px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-lg border border-ink-200 bg-white shadow-md"
          style={cardStyle}
          role="dialog"
          aria-label="Comment on selection"
        >
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
            <div className="truncate text-[11px] text-ink-400">{agentName}</div>
            <button
              type="button"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-800"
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

          <div ref={threadRef} className="max-h-44 space-y-1.5 overflow-y-auto px-2.5 pb-1.5">
            {messages.length === 0 && !pending && !missing && (
              <p className="text-xs leading-relaxed text-ink-400">Ask about this passage.</p>
            )}
            {missing && messages.length === 0 && (
              <p className="text-xs leading-relaxed text-hexle-800">{missing}</p>
            )}
            {messages.map((message, i) => (
              <div
                key={`${message.role}-${i}`}
                className={cn(
                  "rounded-md px-2 py-1 text-xs leading-relaxed",
                  message.role === "user" ? "bg-ink-50 text-ink-800" : "text-ink-700"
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
              <div className="rounded-md bg-hexle-50/80 px-2 py-1.5">
                <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-ink-800">
                  {suggestion}
                </pre>
                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!canApply}
                    onClick={() => {
                      const problem = onApply(suggestion);
                      if (problem) setError(problem);
                    }}
                    className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-hexle-800 hover:bg-white disabled:opacity-40"
                    title={canApply ? "Replace the highlighted text" : "Couldn't match this passage in the jot"}
                  >
                    <Check className="h-3 w-3" />
                    Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => setSuggestion(null)}
                    className="inline-flex h-6 items-center rounded-md px-1.5 text-[11px] font-medium text-ink-400 hover:text-ink-800"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-ink-100 px-2 py-1.5">
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              disabled={pending}
              placeholder={missing ? "Install an agent to chat" : "Comment…"}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
              className="w-full resize-none bg-transparent px-1 py-1 text-xs text-ink-800 placeholder:text-ink-300 focus:outline-none"
            />
          </div>
        </div>
      )}
    </>
  );
}
