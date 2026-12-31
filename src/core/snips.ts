import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  fenceAt,
  isRunnableLanguage,
  parseSnipResult,
  SNIP_RUN_TIMEOUT_MS,
  type SnipRequest,
  type SnipRun,
  type StartSnipPayload,
} from "../shared/snips.js";
import type { ProjectPaths } from "./project.js";
import { writeFileAtomic } from "./safeWrite.js";
import { JotStorage } from "./storage.js";

const RUN_ID = /^[A-Za-z0-9_-]{8,64}$/;

function snipsDir(paths: ProjectPaths): string {
  return path.join(paths.projectRoot, ".hexle", "snips");
}

function runDir(paths: ProjectPaths, id: string): string {
  if (!RUN_ID.test(id)) throw new Error("Invalid snip run.");
  const dir = path.resolve(snipsDir(paths), id);
  const root = path.resolve(snipsDir(paths));
  if (dir !== root && !dir.startsWith(root + path.sep)) throw new Error("Invalid snip run.");
  return dir;
}

/** Keep `.hexle/` out of git when the project already has a `.gitignore`. */
function ensureHexleIgnored(projectRoot: string): void {
  const gitignore = path.join(projectRoot, ".gitignore");
  if (!fs.existsSync(gitignore)) return;
  const text = fs.readFileSync(gitignore, "utf8");
  if (text.split(/\r?\n/).some((line) => line.trim() === ".hexle/" || line.trim() === ".hexle")) return;
  const prefix = text.length === 0 || text.endsWith("\n") ? text : `${text}\n`;
  writeFileAtomic(gitignore, `${prefix}.hexle/\n`);
}

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
}

function readRequest(dir: string): SnipRequest | null {
  try {
    const raw = readJson(path.join(dir, "request.json"));
    if (!raw || typeof raw !== "object") return null;
    const req = raw as Record<string, unknown>;
    if (
      typeof req.id !== "string" ||
      typeof req.slug !== "string" ||
      typeof req.jotPath !== "string" ||
      typeof req.jotBody !== "string" ||
      typeof req.language !== "string" ||
      typeof req.fenceBody !== "string" ||
      typeof req.openLine !== "number" ||
      typeof req.startedAt !== "string"
    ) {
      return null;
    }
    return {
      id: req.id,
      slug: req.slug,
      jotPath: req.jotPath,
      jotBody: req.jotBody,
      language: req.language,
      fenceBody: req.fenceBody,
      openLine: req.openLine,
      startedAt: req.startedAt,
    };
  } catch {
    return null;
  }
}

/** A run still waiting on the agent, if this jot already has one. */
export function pendingSnipRun(paths: ProjectPaths, slug: string): SnipRun | null {
  const root = snipsDir(paths);
  if (!fs.existsSync(root)) return null;
  for (const name of fs.readdirSync(root)) {
    if (!RUN_ID.test(name)) continue;
    const run = readSnipRun(paths, name);
    if (run?.status === "pending" && run.request.slug === slug) return run;
  }
  return null;
}

/**
 * Creates `.hexle/snips/<run-id>/request.json` from the saved jot.
 * The client must save first so the fence body matches the file on disk.
 */
export function createSnipRun(paths: ProjectPaths, payload: StartSnipPayload): SnipRun {
  const slug = payload.slug;
  const jot = new JotStorage(paths).readJot(slug);
  if (!jot) throw new Error(`Jot "${slug}" not found.`);
  if (!isRunnableLanguage(payload.language)) throw new Error("That fence isn't a runnable snip.");
  if (!Number.isInteger(payload.openLine) || payload.openLine < 1) throw new Error("Invalid fence line.");

  const fence = fenceAt(jot.body, payload.openLine);
  if (!fence || fence.language !== payload.language || fence.body !== payload.fenceBody) {
    throw new Error("The saved jot doesn't match that snip. Save the jot and try again.");
  }

  const pending = pendingSnipRun(paths, slug);
  if (pending) throw new Error("A snip is already running on this jot.");

  fs.mkdirSync(path.join(paths.projectRoot, ".hexle"), { recursive: true });
  ensureHexleIgnored(paths.projectRoot);

  const id = crypto.randomUUID();
  const dir = runDir(paths, id);
  fs.mkdirSync(dir, { recursive: true });
  const request: SnipRequest = {
    id,
    slug: jot.slug,
    jotPath: path.relative(paths.projectRoot, path.join(paths.jotsDir, `${jot.slug}.md`)).split(path.sep).join("/"),
    jotBody: jot.body,
    language: fence.language,
    fenceBody: fence.body,
    openLine: fence.openLine,
    startedAt: new Date().toISOString(),
  };
  writeFileAtomic(path.join(dir, "request.json"), `${JSON.stringify(request, null, 2)}\n`);
  return { id, status: "pending", request, result: null };
}

/** Stop a pending run so this jot can start another. A late `result.json` is ignored. */
export function cancelSnipRun(paths: ProjectPaths, id: string): SnipRun | null {
  const run = readSnipRun(paths, id);
  if (!run) return null;
  if (run.status !== "pending") return run;
  writeFileAtomic(
    path.join(runDir(paths, id), "cancelled.json"),
    `${JSON.stringify({ cancelledAt: new Date().toISOString() }, null, 2)}\n`
  );
  return { id, status: "failed", request: run.request, result: null, error: "Paused." };
}

/** Reads a snip run: pending until `result.json` exists, or failed after the timeout. */
export function readSnipRun(paths: ProjectPaths, id: string): SnipRun | null {
  let dir: string;
  try {
    dir = runDir(paths, id);
  } catch {
    return null;
  }
  const request = readRequest(dir);
  if (!request) return null;

  if (fs.existsSync(path.join(dir, "cancelled.json"))) {
    return { id, status: "failed", request, result: null, error: "Paused." };
  }

  const resultPath = path.join(dir, "result.json");
  if (fs.existsSync(resultPath)) {
    try {
      const result = parseSnipResult(readJson(resultPath));
      if (!result) {
        return { id, status: "failed", request, result: null, error: "The snip result wasn't valid JSON Hexle can show." };
      }
      return { id, status: "done", request, result };
    } catch {
      return { id, status: "failed", request, result: null, error: "The snip result couldn't be read." };
    }
  }

  const started = Date.parse(request.startedAt);
  if (Number.isFinite(started) && Date.now() - started > SNIP_RUN_TIMEOUT_MS) {
    return {
      id,
      status: "failed",
      request,
      result: null,
      error: "The snip run did not report back. Check the Snip tab.",
    };
  }
  return { id, status: "pending", request, result: null };
}
