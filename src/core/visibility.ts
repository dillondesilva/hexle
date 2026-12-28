import fs from "node:fs";
import path from "node:path";
import type { JotSummary } from "../shared/types.js";
import type { ProjectPaths } from "./project.js";
import { writeFileAtomic } from "./safeWrite.js";

/**
 * Private jots stay out of source control. Hexle keeps a managed block in
 * `jots/.gitignore` that ignores every jot, diagram and image, then lets back
 * in the public jots and the diagrams and images they embed. So a jot is
 * private by default, whoever creates it (jot, an agent or an editor), and
 * `git add` (Hexle's snapshots included) leaves it alone until it's made public.
 *
 * A diagram or image is committed when a public jot embeds it; one only
 * private jots use stays private with them.
 */

const BEGIN = "# >>> jot visibility (managed by jot: edits inside this block are overwritten)";
const END = "# <<< jot visibility";
const SAFE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/;

export const JOTS_GITIGNORE = ".gitignore";

/** Files under jots/ (relative to it, `/`-separated) that public jots use. */
export function publicFiles(jots: JotSummary[]): Set<string> {
  const files = new Set<string>();
  for (const jot of jots) {
    if (jot.visibility !== "public") continue;
    files.add(`${jot.slug}.md`);
    for (const d of jot.diagrams) {
      if (!SAFE_NAME.test(d)) continue;
      files.add(`diagrams/${d}.excalidraw`);
      files.add(`diagrams/${d}.svg`);
    }
    for (const img of jot.images) {
      if (SAFE_NAME.test(img)) files.add(`assets/${img}`);
    }
  }
  return files;
}

/** Files under jots/ that belong to private jots only (their .md, and diagrams and images no public jot uses). */
export function privateFiles(jots: JotSummary[]): Set<string> {
  const shared = publicFiles(jots);
  const files = new Set<string>();
  for (const jot of jots) {
    if (jot.visibility === "public") continue;
    files.add(`${jot.slug}.md`);
    for (const d of jot.diagrams) {
      for (const f of [`diagrams/${d}.excalidraw`, `diagrams/${d}.svg`]) if (!shared.has(f)) files.add(f);
    }
    for (const img of jot.images) {
      if (!shared.has(`assets/${img}`)) files.add(`assets/${img}`);
    }
  }
  return files;
}

function managedBlock(jots: JotSummary[]): string {
  const allowed = [...publicFiles(jots)].sort();
  return [
    BEGIN,
    "# Jots are private unless they're public. Make one public in Hexle (or `hexle publish <slug>`) to commit it.",
    "/*.md",
    "/diagrams/*",
    "/assets/*",
    "/.trash/",
    ".*.tmp",
    ...allowed.map((f) => `!/${f}`),
    END,
  ].join("\n");
}

/**
 * Writes the managed block into jots/.gitignore (creating the file if needed),
 * keeping anything you wrote outside it. Only writes when something changed.
 */
export function syncJotsGitignore(paths: ProjectPaths, jots: JotSummary[]): boolean {
  if (!fs.existsSync(paths.jotsDir)) return false;
  const file = path.join(paths.jotsDir, JOTS_GITIGNORE);
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const block = managedBlock(jots);

  let next: string;
  const start = current.indexOf(BEGIN);
  const end = start === -1 ? -1 : current.indexOf(END, start);
  if (start !== -1 && end !== -1) {
    next = current.slice(0, start) + block + current.slice(end + END.length);
  } else {
    const before = current.trimEnd();
    next = before ? `${before}\n\n${block}\n` : `${block}\n`;
  }
  if (!next.endsWith("\n")) next += "\n";
  if (next === current) return false;
  writeFileAtomic(file, next, "utf8");
  return true;
}
