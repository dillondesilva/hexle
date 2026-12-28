import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type {
  JotVisibility,
  JotVisibilityState,
  SnapshotChange,
  SnapshotCommit,
  SnapshotResult,
  SnapshotStatus,
} from "../shared/types.js";
import type { ProjectPaths } from "./project.js";
import { writeFileAtomic } from "./safeWrite.js";
import { JotStorage } from "./storage.js";
import { privateFiles, syncJotsGitignore } from "./visibility.js";

/**
 * Simple version history for jots and plans, kept in the project's own git
 * repository. A snapshot commits only jots/ and openspec/, so code changes
 * you're in the middle of are never swept into it. Private jots (the default)
 * are left out: see visibility.ts.
 */

const HASH = /^[0-9a-f]{7,40}$/;

interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

function git(cwd: string, args: string[], timeout = 30_000, extraEnv: Record<string, string> = {}): Promise<GitResult> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      {
        cwd,
        timeout,
        maxBuffer: 20 * 1024 * 1024,
        // Never stop to ask for a password: a push that needs one fails with a message instead
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_ASKPASS: "",
          SSH_ASKPASS: "",
          GCM_INTERACTIVE: "never",
          ...extraEnv,
        },
      },
      (err, stdout, stderr) => {
        const errCode = (err as { code?: unknown } | null)?.code;
        if (errCode === "ENOENT") {
          resolve({ code: 127, stdout: "", stderr: "git isn't installed." });
          return;
        }
        const code = !err ? 0 : typeof errCode === "number" ? errCode : 1;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

function firstLine(text: string) {
  return text.trim().split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 400);
}

/** jots/ and openspec/ relative to the project root, whichever exist. */
function trackedDirs(paths: ProjectPaths): string[] {
  const dirs = [path.relative(paths.projectRoot, paths.jotsDir) || "jots"];
  if (fs.existsSync(path.join(paths.projectRoot, "openspec"))) dirs.push("openspec");
  return dirs.map((d) => d.split(path.sep).join("/"));
}

function addSpecs(paths: ProjectPaths): string[] {
  const jots = trackedDirs(paths)[0];
  return [
    ...trackedDirs(paths),
    `:(exclude)${jots}/.trash`,
    `:(exclude,glob)**/.*.tmp`,
  ];
}

async function gitDir(cwd: string): Promise<string | null> {
  const r = await git(cwd, ["rev-parse", "--absolute-git-dir"]);
  return r.code === 0 ? r.stdout.trim() : null;
}

function busyState(dir: string): string | null {
  if (fs.existsSync(path.join(dir, "MERGE_HEAD"))) return "a merge";
  if (fs.existsSync(path.join(dir, "rebase-merge")) || fs.existsSync(path.join(dir, "rebase-apply"))) return "a rebase";
  if (fs.existsSync(path.join(dir, "CHERRY_PICK_HEAD"))) return "a cherry-pick";
  if (fs.existsSync(path.join(dir, "REVERT_HEAD"))) return "a revert";
  return null;
}

async function lastCommit(cwd: string, specs: string[]): Promise<SnapshotCommit | null> {
  const r = await git(cwd, ["log", "-1", "--format=%H%x1f%aI%x1f%s", "--", ...specs]);
  if (r.code !== 0 || !r.stdout.trim()) return null;
  const [hash, date, message] = r.stdout.trim().split("\x1f");
  return { hash, date, message };
}

/**
 * Private jots, and the diagrams and images only they use, that git still
 * tracks (say, committed before Hexle had private jots). Paths are relative to
 * the project. The next snapshot takes them out of git, keeping the files.
 */
async function privateButTracked(paths: ProjectPaths): Promise<string[]> {
  const jotsRel = trackedDirs(paths)[0];
  const r = await git(paths.projectRoot, ["ls-files", "-z", "--", jotsRel]);
  if (r.code !== 0) return [];
  const own = privateFiles(new JotStorage(paths).listJots());
  const prefix = `${jotsRel}/`;
  return r.stdout
    .split("\0")
    .filter((f) => f.startsWith(prefix) && own.has(f.slice(prefix.length)));
}

/** Rewrites jots/.gitignore from the jots' visibility, so private jots stay out of git. */
export function syncVisibility(paths: ProjectPaths): void {
  try {
    syncJotsGitignore(paths, new JotStorage(paths).listJots());
  } catch {
    // a read-only project still opens; snapshots will report the problem
  }
}

/** Whether the last commit has this jot. */
export async function isJotCommitted(paths: ProjectPaths, slug: string): Promise<boolean> {
  const rel = jotRelPath(paths, slug);
  const r = await git(paths.projectRoot, ["cat-file", "-e", `HEAD:./${rel}`]);
  return r.code === 0;
}

export async function jotVisibilityState(paths: ProjectPaths, slug: string): Promise<JotVisibilityState> {
  const doc = new JotStorage(paths).readJot(slug);
  if (!doc) throw new Error(`There's no jot called "${slug}".`);
  const committed = await isJotCommitted(paths, doc.slug);
  return { visibility: doc.visibility, committed, canChange: !(doc.visibility === "public" && committed) };
}

/**
 * Makes a jot public (it's committed with the next snapshot) or private (it
 * stays out of git). A public jot that's already been committed can't go back:
 * it's in the repository's history.
 */
export async function setJotVisibility(
  paths: ProjectPaths,
  slug: string,
  visibility: JotVisibility
): Promise<JotVisibilityState> {
  if (visibility !== "public" && visibility !== "private") throw new Error("Visibility is public or private.");
  const state = await jotVisibilityState(paths, slug);
  if (state.visibility === visibility) return state;
  if (!state.canChange) {
    throw new Error("This jot is public and already committed, so it can't be made private again.");
  }
  new JotStorage(paths).setVisibility(slug, visibility);
  syncVisibility(paths);
  return { ...state, visibility, canChange: !(visibility === "public" && state.committed) };
}

async function changes(cwd: string, specs: string[]): Promise<SnapshotChange[]> {
  const r = await git(cwd, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...specs]);
  if (r.code !== 0) return [];
  const out: SnapshotChange[] = [];
  const parts = r.stdout.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const file = entry.slice(3);
    if (xy[0] === "R" || xy[0] === "C") i++; // skip the rename source
    if (file.includes("/.trash/") || /\/\.[^/]*\.tmp$/.test(file)) continue;
    const kind: SnapshotChange["kind"] =
      xy === "??" || xy.includes("A") ? "added" : xy.includes("D") ? "deleted" : "modified";
    out.push({ path: file, kind });
  }
  return out;
}

export async function getSnapshotStatus(paths: ProjectPaths): Promise<SnapshotStatus> {
  const cwd = paths.projectRoot;
  const empty: SnapshotStatus = {
    gitInstalled: true,
    repo: false,
    branch: null,
    busy: null,
    changes: [],
    last: null,
    canPush: false,
    ahead: 0,
  };
  const version = await git(cwd, ["--version"]);
  if (version.code !== 0) return { ...empty, gitInstalled: false };
  const dir = await gitDir(cwd);
  if (!dir) return empty;

  syncVisibility(paths);
  const specs = trackedDirs(paths);
  const leaving = await privateButTracked(paths);
  const pending = (await changes(cwd, addSpecs(paths))).filter((c) => !leaving.includes(c.path));
  const [branch, remotes, upstream] = await Promise.all([
    git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
    git(cwd, ["remote"]),
    git(cwd, ["rev-list", "--count", "@{upstream}..HEAD"]),
  ]);
  return {
    gitInstalled: true,
    repo: true,
    branch: branch.code === 0 ? branch.stdout.trim() : null,
    busy: busyState(dir),
    changes: [...pending, ...leaving.map((p) => ({ path: p, kind: "private" as const }))],
    last: await lastCommit(cwd, specs),
    canPush: remotes.stdout.trim().length > 0,
    ahead: upstream.code === 0 ? Number(upstream.stdout.trim()) || 0 : 0,
  };
}

function describe(list: SnapshotChange[]): string {
  const name = (p: string) => path.posix.basename(p).replace(/\.md$/, "");
  const isJot = (c: SnapshotChange) => /^[^/]+\/[^/]+\.md$/.test(c.path) && !c.path.startsWith("openspec/");
  const jots = list.filter((c) => isJot(c) && c.kind !== "private");
  const privateJots = list.filter((c) => isJot(c) && c.kind === "private").length;
  const plans = new Set(
    list.filter((c) => c.path.startsWith("openspec/changes/")).map((c) => c.path.split("/").slice(-2, -1)[0])
  );
  const parts: string[] = [];
  const named = [...jots.map((c) => name(c.path)), ...[...plans].map((p) => `plan ${p}`)];
  if (named.length > 0) {
    parts.push(named.slice(0, 3).join(", ") + (named.length > 3 ? ` and ${named.length - 3} more` : ""));
  } else {
    parts.push(`${list.length} file${list.length === 1 ? "" : "s"}`);
  }
  if (privateJots > 0) parts.push(`, ${privateJots} private jot${privateJots === 1 ? "" : "s"} taken out of git`);
  return `jot: snapshot ${parts.join("")}`;
}

export async function initRepo(paths: ProjectPaths): Promise<SnapshotStatus> {
  const r = await git(paths.projectRoot, ["init"]);
  if (r.code !== 0) throw new Error(`git init failed: ${firstLine(r.stderr)}`);
  return getSnapshotStatus(paths);
}

/**
 * Commits jots/ and openspec/ as they are on disk, minus private jots, through
 * a temporary index: anything else you had staged stays staged, and private
 * files git still tracks are taken out of git (the files themselves stay).
 */
async function commitSnapshot(paths: ProjectPaths, untrack: string[], message: string, body: string): Promise<GitResult> {
  const cwd = paths.projectRoot;
  const dir = await gitDir(cwd);
  if (!dir) return { code: 1, stdout: "", stderr: "Not a git repository." };
  const index = path.join(dir, `jot-snapshot-index-${process.pid}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    const hasHead = (await git(cwd, ["rev-parse", "--verify", "-q", "HEAD"])).code === 0;
    const read = await git(cwd, hasHead ? ["read-tree", "HEAD"] : ["read-tree", "--empty"], 30_000, env);
    if (read.code !== 0) return read;
    const add = await git(cwd, ["add", "-A", "--", ...addSpecs(paths)], 30_000, env);
    if (add.code !== 0) return { ...add, stderr: `Couldn't add files: ${add.stderr}` };
    if (untrack.length > 0) {
      const rm = await git(cwd, ["rm", "-q", "--cached", "--ignore-unmatch", "--", ...untrack], 30_000, env);
      if (rm.code !== 0) return rm;
    }
    const commit = await git(cwd, ["commit", "-q", "-m", message, "-m", body], 60_000, env);
    if (commit.code !== 0) return commit;
  } finally {
    fs.rmSync(index, { force: true });
  }
  // Bring the real index in line with the snapshot for jots/ and openspec/ only
  await git(cwd, ["reset", "-q", "--", ...trackedDirs(paths)]);
  return { code: 0, stdout: "", stderr: "" };
}

export async function takeSnapshot(
  paths: ProjectPaths,
  options: { push?: boolean; message?: string } = {}
): Promise<SnapshotResult> {
  const cwd = paths.projectRoot;
  const before = await getSnapshotStatus(paths);
  if (!before.gitInstalled) throw new Error("git isn't installed, so Hexle can't take snapshots.");
  if (!before.repo) throw new Error("This project isn't a git repository yet.");
  if (before.busy) throw new Error(`git is in the middle of ${before.busy}. Finish it, then snapshot.`);

  let commit: SnapshotCommit | null = null;
  if (before.changes.length > 0) {
    const message = options.message?.trim() || describe(before.changes);
    const body = before.changes.map((c) => `- ${c.kind} ${c.path}`).join("\n");
    const result = await commitSnapshot(
      paths,
      before.changes.filter((c) => c.kind === "private").map((c) => c.path),
      message,
      body
    );
    if (result.code !== 0) {
      const why = firstLine(result.stderr || result.stdout);
      if (/Please tell me who you are|user\.email|user\.name/i.test(why)) {
        throw new Error('git doesn\'t know who you are yet. Run `git config --global user.name "Your Name"` and `git config --global user.email you@example.com`, then try again.');
      }
      throw new Error(`Snapshot failed: ${why}`);
    }
    commit = await lastCommit(cwd, trackedDirs(paths));
  } else if (!options.push) {
    throw new Error("Nothing has changed since the last snapshot.");
  }

  let pushed = false;
  let pushError: string | null = null;
  if (options.push) {
    if (!before.canPush) {
      pushError = "This repository has no remote to push to.";
    } else {
      const upstream = await git(cwd, ["rev-parse", "--abbrev-ref", "@{upstream}"]);
      const args = upstream.code === 0 ? ["push", "-q"] : ["push", "-q", "-u", "origin", "HEAD"];
      const r = await git(cwd, args, 120_000);
      if (r.code === 0) pushed = true;
      else pushError = firstLine(r.stderr) || "git push failed.";
    }
  }
  return { commit, pushed, pushError, status: await getSnapshotStatus(paths) };
}

function jotRelPath(paths: ProjectPaths, slug: string): string {
  if (!/^[a-z0-9][a-z0-9-_]{0,79}$/.test(slug)) throw new Error("Invalid jot.");
  return path.relative(paths.projectRoot, path.join(paths.jotsDir, `${slug}.md`)).split(path.sep).join("/");
}

export async function jotHistory(paths: ProjectPaths, slug: string): Promise<SnapshotCommit[]> {
  const rel = jotRelPath(paths, slug);
  const r = await git(paths.projectRoot, ["log", "-n", "50", "--follow", "--format=%H%x1f%aI%x1f%s", "--", rel]);
  if (r.code !== 0) return [];
  return r.stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [hash, date, message] = line.split("\x1f");
      return { hash, date, message };
    });
}

export async function jotAtVersion(paths: ProjectPaths, slug: string, hash: string): Promise<string> {
  if (!HASH.test(hash)) throw new Error("Invalid version.");
  const rel = jotRelPath(paths, slug);
  // --follow history can include older names; try the current path first
  const r = await git(paths.projectRoot, ["show", `${hash}:./${rel}`]);
  if (r.code !== 0) throw new Error("That version of the jot couldn't be read.");
  return r.stdout;
}

/** Restores a jot to an earlier snapshot. Unsnapshotted edits are snapshotted first, so nothing is lost. */
export async function restoreJot(paths: ProjectPaths, slug: string, hash: string): Promise<void> {
  const content = await jotAtVersion(paths, slug, hash);
  const rel = jotRelPath(paths, slug);
  const status = await getSnapshotStatus(paths);
  const isPublic = new JotStorage(paths).readJot(slug)?.visibility === "public";
  // A private jot's current text never goes into git, even to keep it safe
  if (isPublic && status.repo && !status.busy && status.changes.some((c) => c.path.endsWith(rel) && c.kind !== "private")) {
    const add = await git(paths.projectRoot, ["add", "--", rel]);
    if (add.code === 0) {
      await git(paths.projectRoot, ["commit", "-q", "-m", `jot: before restoring ${slug}`, "--only", "--", rel]);
    }
  }
  writeFileAtomic(path.join(paths.jotsDir, `${slug}.md`), content);
  // An older version may say otherwise (or predate visibility): the jot keeps the visibility it has now
  new JotStorage(paths).setVisibility(slug, isPublic ? "public" : "private");
  syncVisibility(paths);
}
