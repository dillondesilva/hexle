import { useEffect, useRef, useState, type RefObject } from "react";
import { Check, Loader2, MessageSquare, MessageSquarePlus, X } from "lucide-react";
import { AGENT_NAMES, type AgentStatus } from "@shared/types";
import type { CommentChatMessage, CommentChatReply } from "@shared/commentChat";
import { jotApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { agentCliInstalled } from "@/components/snipUi";
import { commentRailIsNarrow, stackCommentCards } from "@/lib/commentRail";

export interface SelectionAnchor {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export interface OpenComment {
  id: string;
  from: number;
  to: number;
  text: string;
  collapsed: boolean;
}

interface ThreadState {
  draft: string;
  messages: CommentChatMessage[];
  pending: boolean;
  error: string | null;
  suggestion: string | null;
}

interface SelectionChatProps {
  /** Viewport box of the current selection, when the Ask button should show. */
  affordance: SelectionAnchor | null;
  comments: OpenComment[];
  activeId: string | null;
  /** Viewport boxes of each commented passage, keyed by thread id. */
  anchors: Record<string, SelectionAnchor>;
  /** The scrolling page, used to place cards in the rail. */
  pageRef: RefObject<HTMLElement | null>;
  title: string;
  body: string;
  agents: AgentStatus | null;
  canApply: boolean;
  onAsk: () => void;
  onFocus: (id: string) => void;
  onCollapse: (id: string) => void;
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

function placeAsk(anchor: SelectionAnchor): { top: number; left: number } {
  const pad = 12;
  const width = 76;
  const height = 32;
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

function emptyThread(): ThreadState {
  return { draft: "", messages: [], pending: false, error: null, suggestion: null };
}

function ThreadCard({
  comment,
  active,
  title,
  body,
  agents,
  canApply,
  thread,
  onThread,
  onFocus,
  onCollapse,
  onApply,
}: {
  comment: OpenComment;
  active: boolean;
  title: string;
  body: string;
  agents: AgentStatus | null;
  canApply: boolean;
  thread: ThreadState;
  onThread: (next: ThreadState) => void;
  onFocus: () => void;
  onCollapse: () => void;
  onApply: (suggestion: string) => string | null;
}) {
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const missing = missingAgentCopy(agents);
  const agentName = agents ? AGENT_NAMES[agents.active] : "your agent";

  useEffect(() => {
    if (active) window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [active, comment.id]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [thread.messages, thread.pending, thread.suggestion, thread.error]);

  const send = async (prompt: string) => {
    const text = prompt.trim();
    if (!text || thread.pending) return;
    if (missing) {
      onThread({ ...thread, error: missing });
      return;
    }
    const nextMessages: CommentChatMessage[] = [...thread.messages, { role: "user", content: text }];
    onThread({ ...thread, messages: nextMessages, draft: "", pending: true, error: null, suggestion: null });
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
      onThread({
        ...thread,
        messages: [...nextMessages, { role: "assistant", content: result.reply }],
        draft: "",
        pending: false,
        error: null,
        suggestion: result.suggestion,
      });
    } catch (err) {
      if (abort.signal.aborted) return;
      onThread({
        ...thread,
        messages: nextMessages,
        draft: "",
        pending: false,
        error: err instanceof Error ? err.message : "The agent couldn't answer.",
        suggestion: null,
      });
    } finally {
      if (abortRef.current === abort) abortRef.current = null;
    }
  };

  return (
    <div
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-lg border bg-white shadow-sm",
        active ? "border-hexle-300" : "border-ink-200"
      )}
      role="dialog"
      aria-label="Comment on selection"
      onMouseDown={onFocus}
    >
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
        <div className="truncate text-[11px] text-ink-400">{agentName}</div>
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-800"
          onClick={(e) => {
            e.stopPropagation();
            abortRef.current?.abort();
            onCollapse();
          }}
          title="Collapse"
          aria-label="Collapse comment"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div ref={threadRef} className="max-h-44 space-y-1.5 overflow-y-auto px-2.5 pb-1.5">
        {thread.messages.length === 0 && !thread.pending && !missing && (
          <p className="text-xs leading-relaxed text-ink-400">Ask about this passage.</p>
        )}
        {missing && thread.messages.length === 0 && (
          <p className="text-xs leading-relaxed text-hexle-800">{missing}</p>
        )}
        {thread.messages.map((message, i) => (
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
        {thread.pending && (
          <div className="flex items-center gap-1.5 text-xs text-ink-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {agentName} is thinking…
          </div>
        )}
        {thread.error && <p className="text-xs leading-relaxed text-red-600">{thread.error}</p>}
        {thread.suggestion && (
          <div className="rounded-md bg-hexle-50/80 px-2 py-1.5">
            <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-ink-800">
              {thread.suggestion}
            </pre>
            <div className="mt-1.5 flex items-center gap-1">
              <button
                type="button"
                disabled={!canApply}
                onClick={() => {
                  const problem = onApply(thread.suggestion!);
                  if (problem) onThread({ ...thread, error: problem });
                }}
                className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-hexle-800 hover:bg-white disabled:opacity-40"
                title={canApply ? "Replace the highlighted text" : "Couldn't match this passage in the jot"}
              >
                <Check className="h-3 w-3" />
                Apply
              </button>
              <button
                type="button"
                onClick={() => onThread({ ...thread, suggestion: null })}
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
          value={thread.draft}
          disabled={thread.pending}
          placeholder={missing ? "Install an agent to chat" : "Comment…"}
          onChange={(e) => onThread({ ...thread, draft: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(thread.draft);
            }
          }}
          className="w-full resize-none bg-transparent px-1 py-1 text-xs text-ink-800 placeholder:text-ink-300 focus:outline-none"
        />
      </div>
    </div>
  );
}

/** Ask button, right-hand comment rail, and the narrow-window bottom sheet. */
export function SelectionChat({
  affordance,
  comments,
  activeId,
  anchors,
  pageRef,
  title,
  body,
  agents,
  canApply,
  onAsk,
  onFocus,
  onCollapse,
  onClose,
  onApply,
}: SelectionChatProps) {
  const [threads, setThreads] = useState<Record<string, ThreadState>>({});
  const [narrow, setNarrow] = useState(() => commentRailIsNarrow(typeof window === "undefined" ? 1280 : window.innerWidth));
  const [cardTops, setCardTops] = useState<Record<string, number>>({});
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const railRef = useRef<HTMLDivElement | null>(null);

  const openComments = comments.filter((comment) => !comment.collapsed);
  const railOpen = openComments.length > 0 && !narrow;
  const sheetComment = narrow ? comments.find((comment) => comment.id === activeId && !comment.collapsed) ?? null : null;

  useEffect(() => {
    const onResize = () => setNarrow(commentRailIsNarrow(window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    setThreads((current) => {
      const next: Record<string, ThreadState> = {};
      for (const comment of comments) next[comment.id] = current[comment.id] ?? emptyThread();
      return next;
    });
  }, [comments]);

  useEffect(() => {
    if (!activeId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeId, onClose]);

  useEffect(() => {
    if (!railOpen) return;
    const page = pageRef.current;
    const rail = railRef.current;
    if (!page || !rail) return;
    const layout = () => {
      const railBox = rail.getBoundingClientRect();
      const measured = openComments.map((comment) => {
        const node = cardRefs.current[comment.id];
        const height = node?.offsetHeight ?? 160;
        const anchor = anchors[comment.id];
        const top = anchor ? anchor.top - railBox.top : 0;
        return { id: comment.id, top, height };
      });
      const stacked = stackCommentCards(measured);
      const next: Record<string, number> = {};
      for (const card of stacked) next[card.id] = card.top;
      setCardTops(next);
    };
    layout();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(layout);
    observer?.observe(rail);
    for (const comment of openComments) {
      const node = cardRefs.current[comment.id];
      if (node) observer?.observe(node);
    }
    page.addEventListener("scroll", layout);
    window.addEventListener("resize", layout);
    return () => {
      observer?.disconnect();
      page.removeEventListener("scroll", layout);
      window.removeEventListener("resize", layout);
    };
  }, [anchors, openComments, pageRef, railOpen]);

  const askStyle = affordance ? placeAsk(affordance) : undefined;
  const threadOf = (id: string) => threads[id] ?? emptyThread();

  return (
    <>
      {affordance && !activeId && askStyle && (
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

      {railOpen && (
        <div
          ref={railRef}
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-[17.5rem] pr-3 pt-8"
          data-comment-rail=""
        >
          {openComments.map((comment) => (
            <div
              key={comment.id}
              ref={(node) => {
                cardRefs.current[comment.id] = node;
              }}
              className="pointer-events-auto absolute right-3 w-[16.5rem]"
              style={{ top: cardTops[comment.id] ?? 0 }}
            >
              <ThreadCard
                comment={comment}
                active={comment.id === activeId}
                title={title}
                body={body}
                agents={agents}
                canApply={canApply && comment.id === activeId}
                thread={threadOf(comment.id)}
                onThread={(next) => setThreads((current) => ({ ...current, [comment.id]: next }))}
                onFocus={() => onFocus(comment.id)}
                onCollapse={() => onCollapse(comment.id)}
                onApply={onApply}
              />
            </div>
          ))}
        </div>
      )}

      {sheetComment && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-200 bg-white p-3 shadow-[0_-8px_24px_rgb(0_0_0/0.08)]" data-comment-sheet="">
          <ThreadCard
            comment={sheetComment}
            active
            title={title}
            body={body}
            agents={agents}
            canApply={canApply}
            thread={threadOf(sheetComment.id)}
            onThread={(next) => setThreads((current) => ({ ...current, [sheetComment.id]: next }))}
            onFocus={() => onFocus(sheetComment.id)}
            onCollapse={() => onCollapse(sheetComment.id)}
            onApply={onApply}
          />
        </div>
      )}

      {comments.some((comment) => comment.collapsed) && (
        <div className="sr-only">
          {comments
            .filter((comment) => comment.collapsed)
            .map((comment) => (
              <button key={comment.id} type="button" onClick={() => onFocus(comment.id)}>
                <MessageSquare className="h-3 w-3" />
                Open comment
              </button>
            ))}
        </div>
      )}
    </>
  );
}
