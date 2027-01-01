/** Shortcut hint shown while a jot passage is selected. */
export function commentShortcutHint(options: { mac: boolean; vimVisual: boolean }): string {
  if (options.vimVisual) return "␣c to ask agent";
  return options.mac ? "⌘⇧A to ask agent" : "Ctrl+Shift+A to ask agent";
}

/**
 * Space is the leader. In visual mode, Space then c asks to comment.
 * Any other key after Space cancels the leader and is handled as usual.
 */
export function visualLeaderStep(pending: boolean, key: string): "wait" | "comment" | "cancel" | null {
  if (!pending) return key === " " ? "wait" : null;
  if (key === "c") return "comment";
  return "cancel";
}
