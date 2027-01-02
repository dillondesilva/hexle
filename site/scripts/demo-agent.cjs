// Stand-in for Claude Code while recording site demos. No model is called.
// Ask: show a short reply after the user submits. Snip: follow /hexle-snip
// by reading the jot and AGENTS.md, running the fence, and writing result.json.
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const args = process.argv.slice(2);
if (args[0] === "--version") {
  process.stdout.write("1.0.0\n");
  process.exit(0);
}

const first = args.join(" ").trim();
if (first.startsWith("/hexle-snip")) {
  runSnip(first.replace(/^\/hexle-snip\s*/, "").trim()).then(() => listenForSnips());
} else {
  interactive(first);
}

function write(text) {
  process.stdout.write(text);
}

function banner() {
  write("\x1b[38;5;141mClaude Code\x1b[0m  \x1b[90mdemo stand-in, no model\x1b[0m\r\n\r\n");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readAgentsNotes() {
  try {
    return fs.readFileSync(path.join(process.cwd(), "AGENTS.md"), "utf8");
  } catch {
    return "";
  }
}

function runnerFor(language, notes) {
  const lang = language.toLowerCase();
  if (lang === "python" || lang === "py") {
    if (/python3/.test(notes) || !notes) return { cmd: "python3", ext: ".py" };
    return { cmd: "python3", ext: ".py" };
  }
  if (lang === "ts" || lang === "tsx" || lang === "typescript") {
    return { cmd: "npx", args: ["--yes", "tsx"], ext: ".ts" };
  }
  if (lang === "js" || lang === "javascript") return { cmd: "node", ext: ".js" };
  return null;
}

function fenceLineFromTrace(stderr, file) {
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}["']?, line (\\d+)`).exec(stderr);
  return match ? Number(match[1]) : undefined;
}

function lastErrorLine(stderr) {
  const lines = stderr.trim().split(/\r?\n/).filter(Boolean);
  return lines.at(-1) || "The snip failed.";
}

async function runSnip(id) {
  banner();
  write(`Running /hexle-snip ${id}\r\n`);
  const dir = path.join(process.cwd(), ".hexle", "snips", id);
  const resultPath = path.join(dir, "result.json");
  const fail = (summary) => {
    fs.writeFileSync(
      resultPath,
      `${JSON.stringify({ status: "error", summary, errors: [], suggestions: [], consequences: [] }, null, 2)}\n`
    );
  };

  let request;
  try {
    request = JSON.parse(fs.readFileSync(path.join(dir, "request.json"), "utf8"));
  } catch {
    fail("The snip run could not start: request.json is missing.");
    write("Could not start the snip.\r\n");
    return;
  }

  write(`Reading ${request.jotPath} around line ${request.openLine}…\r\n`);
  await sleep(700);
  const notes = readAgentsNotes();
  write(notes ? "Reading AGENTS.md for how this project runs code…\r\n" : "No AGENTS.md; using the language tag.\r\n");
  await sleep(700);

  const runner = runnerFor(request.language, notes);
  if (!runner) {
    fail(`The snip run could not start: no runner for ${request.language}.`);
    write("No runner for this language.\r\n");
    return;
  }

  const snippet = path.join(dir, `snip${runner.ext}`);
  fs.writeFileSync(snippet, request.fenceBody.endsWith("\n") ? request.fenceBody : `${request.fenceBody}\n`);
  write(`Running with ${runner.cmd}${runner.args ? ` ${runner.args.join(" ")}` : ""} from the project root…\r\n`);
  await sleep(500);

  const ran = spawnSync(runner.cmd, [...(runner.args ?? []), snippet], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 20000,
    env: { ...process.env, PYTHONPATH: process.cwd() },
  });

  const stdout = (ran.stdout || "").trim();
  const stderr = (ran.stderr || "").trim();
  if (ran.status === 0) {
    const summary = stdout ? stdout.split(/\r?\n/).slice(0, 3).join(" ") : "The snip ran and printed nothing.";
    fs.writeFileSync(
      resultPath,
      `${JSON.stringify({ status: "ok", summary, errors: [], suggestions: [], consequences: [] }, null, 2)}\n`
    );
    write("Wrote the snip result.\r\n");
  } else {
    const line = fenceLineFromTrace(stderr, snippet);
    const message = lastErrorLine(stderr);
    const errors = [{ ...(line ? { line } : {}), message }];
    const suggestions = /hit_freshnes\b/.test(request.fenceBody)
      ? ["Call hit_freshness, the name exported by freshness.py."]
      : [];
    fs.writeFileSync(
      resultPath,
      `${JSON.stringify(
        {
          status: "error",
          summary: "The snip raised an error in this project.",
          errors,
          suggestions,
          consequences: [],
        },
        null,
        2
      )}\n`
    );
    write("Wrote the snip result.\r\n");
  }
}

function replyFor(text) {
  const lower = text.toLowerCase();
  if (lower.includes("cache.ts") || lower.includes("ttl") || lower.includes("72%")) {
    return [
      "Yes. src/search/cache.ts sets CACHE_TTL_MS to 5 * 60 * 1000.",
      "That matches the 5 minute TTL in this jot. At a 15 minute",
      "index refresh, e^(-5/15) is about 72% of hits still fresh.",
    ];
  }
  return [
    "I read the highlighted passage and the jot around it.",
    "Ask a follow-up if you want this checked against a file.",
  ];
}

function interactive(initial) {
  banner();
  write("\x1b[?2004h");
  if (initial) write(`${initial.replace(/\n/g, "\r\n")}\r\n`);
  write("\x1b[90mType a request, then Enter.\x1b[0m\r\n> ");

  if (!process.stdin.isTTY) {
    process.stdin.resume();
  } else {
    process.stdin.setRawMode(true);
  }
  process.stdin.resume();
  process.stdin.setEncoding("utf8");

  let line = "";
  let paste = "";
  let inPaste = false;
  let pending = "";

  const show = (chunk) => {
    write(chunk.replace(/\n/g, "\r\n"));
  };

  process.stdin.on("data", (chunk) => {
    pending += chunk;
    while (pending.length) {
      if (inPaste) {
        const end = pending.indexOf("\x1b[201~");
        if (end < 0) {
          paste += pending;
          show(pending);
          pending = "";
          break;
        }
        const piece = pending.slice(0, end);
        paste += piece;
        show(piece);
        pending = pending.slice(end + 6);
        inPaste = false;
        line += paste;
        paste = "";
        continue;
      }
      if (pending.startsWith("\x1b[200~")) {
        pending = pending.slice(6);
        inPaste = true;
        continue;
      }
      if (pending.startsWith("\x1b")) {
        const seq = /^\x1b\[[0-9;?]*[A-Za-z~]/.exec(pending);
        if (!seq) {
          if (pending.length < 8) break;
          pending = pending.slice(1);
          continue;
        }
        pending = pending.slice(seq[0].length);
        continue;
      }
      const ch = pending[0];
      pending = pending.slice(1);
      if (ch === "\u0003") process.exit(0);
      if (ch === "\r" || ch === "\n") {
        write("\r\n");
        const asked = line.trim();
        line = "";
        if (!asked) {
          write("> ");
          continue;
        }
        for (const row of replyFor(asked)) write(`${row}\r\n`);
        write("\r\n> ");
        continue;
      }
      if (ch === "\u007f" || ch === "\b") {
        if (line.length) {
          line = line.slice(0, -1);
          write("\b \b");
        }
        continue;
      }
      if (ch >= " ") {
        line += ch;
        write(ch);
      }
    }
  });
}

/** Stay in the foreground so a later snip can be typed into this session. */
function listenForSnips() {
  write("\x1b[?2004h");
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  let line = "";
  let pending = "";
  let busy = false;
  process.stdin.on("data", (chunk) => {
    if (busy) return;
    pending += chunk;
    while (pending.length) {
      if (pending.startsWith("\x1b")) {
        const seq = /^\x1b\[[0-9;?]*[A-Za-z~]/.exec(pending);
        if (!seq) {
          if (pending.length < 8) break;
          pending = pending.slice(1);
          continue;
        }
        pending = pending.slice(seq[0].length);
        continue;
      }
      const ch = pending[0];
      pending = pending.slice(1);
      if (ch === "\u0003") process.exit(0);
      if (ch === "\r" || ch === "\n") {
        write("\r\n");
        const cmd = line.trim();
        line = "";
        const id = cmd.replace(/^\/hexle-snip\s*/, "");
        if (cmd.startsWith("/hexle-snip") && id) {
          busy = true;
          runSnip(id).then(() => {
            busy = false;
          });
        }
        continue;
      }
      if (ch === "\u007f" || ch === "\b") {
        if (line.length) {
          line = line.slice(0, -1);
          write("\b \b");
        }
        continue;
      }
      if (ch >= " ") {
        line += ch;
        write(ch);
      }
    }
  });
}
