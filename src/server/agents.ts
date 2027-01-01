import fs from "node:fs";
import path from "node:path";
import {
  AGENT_NAMES,
  MODEL_KEYS,
  type AgentKind,
  type AgentSetting,
  type AgentStatus,
  type JotConfig,
} from "../shared/types.js";

/** Finds an executable on PATH (and the usual install folders the desktop app's PATH may miss). */
export function findOnPath(command: string): string | null {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  const dirs = [
    ...(process.env.PATH ?? "").split(path.delimiter),
    path.join(home, ".local", "bin"),
    path.join(home, ".opencode", "bin"),
    path.join(home, ".claude", "local"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ].filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, command + ext);
      try {
        if (fs.statSync(file).isFile()) return file;
      } catch {
        // not here
      }
    }
  }
  return null;
}

/** Cursor's CLI agent: installed as `agent`, and as `cursor-agent` by older installs. */
export function findCursorAgent(): string | null {
  return findOnPath("agent") ?? findOnPath("cursor-agent");
}

/** The command that starts the Cursor agent in a terminal (`agent`, or `cursor-agent` on older installs). */
export function cursorAgentCommand(): string {
  return findOnPath("agent") ? "agent" : findOnPath("cursor-agent") ? "cursor-agent" : "agent";
}

export function getAgentStatus(
  setting: AgentSetting,
  models: Partial<Pick<JotConfig, "opencodeModel" | "cursorModel">> = {}
): AgentStatus {
  const claude = { installed: Boolean(findOnPath("claude")) };
  const opencode = { installed: Boolean(findOnPath("opencode")) };
  const cursor = { installed: Boolean(findCursorAgent()) };
  // "auto": the first installed of Claude Code, OpenCode and Cursor, else Claude Code
  const active: AgentKind =
    setting !== "auto"
      ? setting
      : claude.installed
        ? "claude"
        : opencode.installed
          ? "opencode"
          : cursor.installed
            ? "cursor"
            : "claude";
  const model = active === "claude" ? "" : (models[MODEL_KEYS[active]] ?? "");
  return { active, setting, claude, opencode, cursor, ...(model ? { model } : {}) };
}

export const AGENT_LABEL: Record<AgentKind, string> = AGENT_NAMES;

/** True when the resolved agent CLI is on PATH. */
export function agentCliInstalled(status: AgentStatus): boolean {
  if (status.active === "opencode") return status.opencode.installed;
  if (status.active === "cursor") return status.cursor.installed;
  return status.claude.installed;
}

/** Why highlight-to-chat can't run, or null when the active agent is installed. */
export function missingAgentMessage(status: AgentStatus): string | null {
  if (agentCliInstalled(status)) return null;
  const name = AGENT_NAMES[status.active];
  if (status.active === "opencode") {
    return `${name} isn't installed. Install it with \`npm i -g opencode-ai\`, or pick another agent in Settings.`;
  }
  if (status.active === "cursor") {
    return `${name}'s agent CLI isn't installed. Install it with \`curl https://cursor.com/install -fsS | bash\`, then sign in with \`agent login\`, or pick another agent in Settings.`;
  }
  return `${name} isn't installed. Install Claude Code, or pick another agent in Settings.`;
}
