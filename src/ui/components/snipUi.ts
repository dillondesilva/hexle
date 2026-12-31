import type { SnipResult } from "@shared/snips";

/** What the jot view shows on one snip: a run in flight, a finished result, or a local error. */
export interface SnipOverlay {
  running: boolean;
  result: SnipResult | null;
  /** Agent missing, start failure, or timeout. Shown on the block, not as a code error. */
  message?: string;
}

export interface SnipFenceRef {
  language: string;
  fenceBody: string;
  openLine: number;
}

export interface SnipEditorConfig {
  overlays: Record<string, SnipOverlay>;
  running: boolean;
  onRun: (fence: SnipFenceRef) => void;
  onPause: () => void;
  onClear: (fence: SnipFenceRef) => void;
}

/** True when the configured agent CLI is actually on PATH. */
export function agentCliInstalled(agents: {
  active: "claude" | "opencode" | "cursor";
  claude: { installed: boolean };
  opencode: { installed: boolean };
  cursor: { installed: boolean };
} | null): boolean {
  if (!agents) return false;
  if (agents.active === "opencode") return agents.opencode.installed;
  if (agents.active === "cursor") return agents.cursor.installed;
  return agents.claude.installed;
}
