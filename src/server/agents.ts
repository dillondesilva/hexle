import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  parseCommentReply,
  type CommentChatReply,
  type CommentChatRequest,
} from "../shared/commentChat.js";
import { findSelectionInBody } from "../shared/selectionMatch.js";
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

/** Environment for a spawned agent CLI: the desktop app runs Hexle under Electron, which the CLIs mustn't inherit. */
function agentEnv(): Record<string, string> {
  const env = { ...process.env } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

/** The last few lines of an agent's stderr, without colour codes. */
function stderrTail(stderr: string): string {
  return stderr.replace(/\x1b\[[0-9;]*m/g, "").trim().split("\n").slice(-3).join(" ");
}

/** How long a highlight-to-chat CLI may run before Hexle kills it. */
export const COMMENT_CHAT_TIMEOUT_MS = 120_000;

/**
 * Runs an agent CLI that prints one JSON object per line, calling `onEvent` for each.
 * Resolves when it exits cleanly (or was aborted) and rejects otherwise.
 */
function runJsonLines<T>(
  name: string,
  bin: string,
  args: string[],
  options: {
    cwd: string;
    env: Record<string, string>;
    stdin: string;
    signal: AbortSignal;
    onEvent: (event: T) => void;
  }
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let buffer = "";
    let stderr = "";
    let timedOut = false;
    const onAbort = () => child.kill("SIGTERM");
    options.signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 2000).unref();
    }, COMMENT_CHAT_TIMEOUT_MS);

    child.stdin.on("error", () => undefined);
    child.stdin.end(options.stdin);

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("{")) continue;
        let event: T;
        try {
          event = JSON.parse(line) as T;
        } catch {
          continue; // not an event line
        }
        options.onEvent(event);
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
      const leftover = buffer.trim();
      if (leftover.startsWith("{")) {
        try {
          options.onEvent(JSON.parse(leftover) as T);
        } catch {
          // ignore a trailing non-event line
        }
      }
      if (timedOut) return reject(new Error("The agent took too long."));
      if (options.signal.aborted || code === 0) return resolve();
      reject(new Error(stderrTail(stderr) || `${name} exited with code ${code}.`));
    });
  });
}

/* ---------------- OpenCode ---------------- */

/** One line of `opencode run --format json`. */
interface OpenCodeEvent {
  type: "text" | "tool_use" | "step_start" | "step_finish" | "reasoning" | "error";
  part?: { id?: string; type?: string; text?: string };
  error?: { name?: string; data?: { message?: string } };
}

function openCodeErrorMessage(event: OpenCodeEvent): string {
  const name = event.error?.name;
  const message = event.error?.data?.message;
  const cleanName = name && name !== "undefined" && name !== "UnknownError" ? name : "";
  if (message) return message.replace(/^undefined:\s*/, "");
  return cleanName || "OpenCode reported an error.";
}

/** Runs one OpenCode turn and resolves with the assistant text. */
async function runOpenCode(options: {
  cwd: string;
  prompt: string;
  model?: string;
  signal: AbortSignal;
}): Promise<string> {
  const bin = findOnPath("opencode");
  if (!bin) {
    throw new Error("OpenCode isn't installed. Install it with `npm i -g opencode-ai`, or switch Hexle's agent in Settings.");
  }
  const args = ["run", "--format", "json", "--dir", options.cwd];
  if (options.model) args.push("--model", options.model);

  const env = agentEnv();
  // Deny every tool, including reads and MCP, so a comment request cannot act on the workspace.
  env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
    tools: { "*": false },
    permission: {
      "*": "deny",
      edit: "deny",
      bash: "deny",
      shell: "deny",
      read: "deny",
      grep: "deny",
      glob: "deny",
      list: "deny",
      webfetch: "deny",
      websearch: "deny",
      task: "deny",
      subagent: "deny",
    },
    permissions: [{ action: "*", resource: "*", effect: "deny" }],
  });

  const parts = new Map<string, string>();
  let fallback = "";
  let failure: string | null = null;
  try {
    await runJsonLines<OpenCodeEvent>("OpenCode", bin, args, {
      cwd: options.cwd,
      env,
      stdin: options.prompt,
      signal: options.signal,
      onEvent: (event) => {
        if (event.type === "text" && event.part?.text) {
          if (event.part.id) parts.set(event.part.id, event.part.text);
          else fallback = event.part.text;
        } else if (event.type === "error") {
          failure = openCodeErrorMessage(event);
        }
      },
    });
  } catch (err) {
    if (failure) throw new Error(failure);
    throw err;
  }
  if (failure) throw new Error(failure);
  const text = [...parts.values()].join("") || fallback;
  if (!text.trim() && !options.signal.aborted) throw new Error("OpenCode didn't write anything.");
  return text;
}

/* ---------------- Cursor ---------------- */

/** One line of `agent --print --output-format stream-json`. */
interface CursorEvent {
  type: string;
  message?: { role?: string; content?: Array<{ type?: string; text?: string }> };
  is_error?: boolean;
  result?: string;
  error?: string | { message?: string };
}

function cursorText(event: CursorEvent): string {
  return (event.message?.content ?? [])
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("");
}

function cursorErrorMessage(event: CursorEvent): string {
  if (typeof event.error === "string" && event.error) return event.error;
  if (typeof event.error === "object" && event.error?.message) return event.error.message;
  if (typeof event.result === "string" && event.result.trim()) return event.result.trim();
  return "Cursor reported an error.";
}

/** Runs one Cursor agent turn in ask mode (read-only) and resolves with the assistant text. */
async function runCursor(options: {
  cwd: string;
  prompt: string;
  model?: string;
  signal: AbortSignal;
}): Promise<string> {
  const bin = findCursorAgent();
  if (!bin) {
    throw new Error(
      "Cursor's agent CLI isn't installed. Install it with `curl https://cursor.com/install -fsS | bash`, then sign in with `agent login`, or switch Hexle's agent in Settings."
    );
  }
  const args = ["--print", "--output-format", "stream-json", "--mode", "ask", "--trust", "--workspace", options.cwd];
  if (options.model) args.push("--model", options.model);

  let text = "";
  let final: string | null = null;
  let failure: string | null = null;
  try {
    await runJsonLines<CursorEvent>("Cursor", bin, args, {
      cwd: options.cwd,
      env: agentEnv(),
      stdin: options.prompt,
      signal: options.signal,
      onEvent: (event) => {
        if (event.type === "assistant") {
          const piece = cursorText(event);
          if (!piece) return;
          if (piece.startsWith(text)) text = piece;
          else if (!text.endsWith(piece)) text = text ? `${text}${piece}` : piece;
        } else if (event.type === "result") {
          if (event.is_error) failure = cursorErrorMessage(event);
          else if (typeof event.result === "string") final = event.result;
        } else if (event.type === "error") {
          failure = cursorErrorMessage(event);
        }
      },
    });
  } catch (err) {
    if (failure) throw new Error(failure);
    throw err;
  }
  if (failure) throw new Error(failure);
  const answer = text.trim() ? text : (final ?? "");
  if (!answer.trim() && !options.signal.aborted) throw new Error("Cursor didn't write anything.");
  return answer;
}

/* ---------------- Claude Code ---------------- */

interface ClaudeEvent {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  event?: { type?: string; delta?: { type?: string; text?: string } };
  message?: { content?: Array<{ type?: string; text?: string }> };
}

/** Runs one Claude Code print-mode turn with tools off, and resolves with the assistant text. */
async function runClaude(options: { cwd: string; prompt: string; signal: AbortSignal }): Promise<string> {
  const bin = findOnPath("claude");
  if (!bin) {
    throw new Error("Claude Code isn't installed. Install it, or switch Hexle's agent in Settings.");
  }
  const args = [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--tools",
    "",
    "--disallowedTools",
    "mcp__*",
    "--max-turns",
    "1",
    "--permission-mode",
    "dontAsk",
    "--no-session-persistence",
  ];

  let text = "";
  let final: string | null = null;
  let failure: string | null = null;
  try {
    await runJsonLines<ClaudeEvent>("Claude Code", bin, args, {
      cwd: options.cwd,
      env: agentEnv(),
      stdin: options.prompt,
      signal: options.signal,
      onEvent: (event) => {
        if (event.type === "stream_event") {
          const delta = event.event?.delta;
          if (event.event?.type === "content_block_delta" && delta?.type === "text_delta" && delta.text) {
            text += delta.text;
          }
        } else if (event.type === "assistant") {
          const piece = (event.message?.content ?? [])
            .filter((part) => part.type === "text" && typeof part.text === "string")
            .map((part) => part.text)
            .join("");
          if (piece && !text) text = piece;
        } else if (event.type === "result") {
          if (event.is_error) {
            failure =
              typeof event.result === "string" && event.result.trim()
                ? event.result.trim()
                : event.subtype === "success"
                  ? "Claude couldn't answer."
                  : `Claude stopped (${event.subtype ?? "error"}).`;
          } else if (typeof event.result === "string") {
            final = event.result;
          }
        }
      },
    });
  } catch (err) {
    if (failure) throw new Error(failure);
    throw err;
  }
  if (failure) throw new Error(failure);
  const answer = (final ?? text).trim() ? (final ?? text) : text;
  if (!answer.trim() && !options.signal.aborted) throw new Error("Claude Code didn't write anything.");
  return answer;
}

/* ---------------- highlight-to-chat ---------------- */

const COMMENT_INSTRUCTIONS = `You are the writing assistant in Hexle, a markdown notepad. The writer highlighted a passage and asked for help.

Reply with a single JSON object and nothing else:
{"reply":"a short comment for the writer","suggestion":"replacement markdown for the highlighted text, or null"}

Rules:
- Do not edit files, run commands, or use tools. Answer from the jot you were given.
- "suggestion", when it is a string, replaces ONLY the highlighted text. Keep the rest of the jot as it is.
- Use GitHub-flavoured markdown, $inline$ and $$block$$ KaTeX, and [[slug]] links when they fit.
- Match the jot's tone. Keep the reply short unless the writer asked for more.
- If the writer asked a question, put the answer in "reply" and set "suggestion" to null unless they also asked you to change the text.
- If they asked you to rewrite, expand, tighten, or otherwise edit, put a brief note in "reply" and the full replacement passage in "suggestion".`;

function clip(text: string, max: number, fromEnd: boolean): string {
  if (text.length <= max) return text;
  return fromEnd ? `…${text.slice(-max)}` : `${text.slice(0, max)}…`;
}

/** A window of the jot around the highlight, so a long note still includes the passage. */
export function jotContextWindow(body: string, selection: string, from?: number, to?: number): string {
  let start = typeof from === "number" ? from : -1;
  let end = typeof to === "number" ? to : -1;
  if (start < 0 || end < start || body.slice(start, end) !== selection) {
    const found = findSelectionInBody(body, selection);
    if (found) {
      start = found.from;
      end = found.to;
    }
  }
  if (start < 0 || end < start) return clip(body, 16000, false);
  const windowStart = Math.max(0, start - 8000);
  const windowEnd = Math.min(body.length, end + 8000);
  return `${windowStart > 0 ? "…" : ""}${body.slice(windowStart, windowEnd)}${windowEnd < body.length ? "…" : ""}`;
}

function commentPrompt(req: CommentChatRequest): string {
  const history = req.messages
    .map((message) => `${message.role === "user" ? "Writer" : "Assistant"}: ${message.content}`)
    .join("\n\n");
  return [
    COMMENT_INSTRUCTIONS,
    "",
    req.title ? `Jot title: ${req.title}` : "",
    "<jot>",
    jotContextWindow(req.body, req.selection, req.from, req.to),
    "</jot>",
    "<selection>",
    clip(req.selection, 8000, false),
    "</selection>",
    "",
    history,
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n");
}

/**
 * Asks the active agent about a highlighted passage. Claude Code and OpenCode
 * run with tools off. Cursor runs in ask mode, which is read-only. Hexle
 * applies a suggestion only after the writer accepts it.
 */
export async function commentChat(
  agent: AgentKind,
  cwd: string,
  req: CommentChatRequest,
  signal: AbortSignal,
  model = ""
): Promise<CommentChatReply> {
  const prompt = commentPrompt(req);
  const raw =
    agent === "cursor"
      ? await runCursor({ cwd, prompt, model, signal })
      : agent === "opencode"
        ? await runOpenCode({ cwd, prompt, model, signal })
        : await runClaude({ cwd, prompt, signal });
  if (signal.aborted) return { reply: "", suggestion: null };
  return parseCommentReply(raw);
}
