import { MessageSquarePlus } from "lucide-react";

export interface SelectionAnchor {
  top: number;
  left: number;
  bottom: number;
  right: number;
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

/** Mouse path for the same agent handoff as the comment shortcut. */
export function AskAgentButton({ anchor, onAsk }: { anchor: SelectionAnchor; onAsk: () => void }) {
  const style = placeAsk(anchor);
  return (
    <button
      type="button"
      className="fixed z-40 inline-flex h-8 items-center gap-1.5 rounded-full border border-ink-200 bg-white px-2.5 text-xs font-medium text-ink-700 shadow-md hover:border-hexle-300 hover:text-hexle-800"
      style={style}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onAsk}
      title="Ask your agent about this selection"
    >
      <MessageSquarePlus className="h-3.5 w-3.5 text-hexle-600" />
      Ask
    </button>
  );
}
