import fs from "node:fs";
import type { InitResult } from "../shared/types.js";
import { DEFAULT_PORT } from "../shared/types.js";
import {
  buildProjectPaths,
  findExistingJotsProject,
  resolveInitRoot,
} from "./project.js";
import { readSystemConfig, writeProjectConfig } from "./config.js";
import { siblingSkillPath, writeJotAttachSkill } from "./skill.js";
import { syncVisibility } from "./snapshot.js";

/**
 * Initializes the single `jots/` folder for the current project, including:
 * - `jots/` (markdown notes)
 * - `jots/diagrams/` (Excalidraw .excalidraw + .svg diagrams)
 * - `jots/assets/` (pasted/uploaded images)
 * - `jots/config.json` (project settings, seeded from system defaults)
 * - `.claude/skills/hexle-attach/SKILL.md` (Claude Code `/hexle-attach` skill)
 *
 * Enforces the single-jots-folder-per-project invariant: if `jots/` already
 * exists in this project, it refuses to create a second one and ensures the
 * expected subdirectories and `/hexle-attach` skill are present.
 */
export function initJotProject(startDir: string): InitResult {
  const existing = findExistingJotsProject(startDir);
  const createdPaths: string[] = [];

  if (existing) {
    // Ensure required subfolders & skill exist without creating a duplicate jots/ folder
    if (!fs.existsSync(existing.diagramsDir)) {
      fs.mkdirSync(existing.diagramsDir, { recursive: true });
      createdPaths.push(existing.diagramsDir);
    }
    if (!fs.existsSync(existing.assetsDir)) {
      fs.mkdirSync(existing.assetsDir, { recursive: true });
      createdPaths.push(existing.assetsDir);
    }
    if (!fs.existsSync(existing.configPath)) {
      const sys = readSystemConfig();
      writeProjectConfig(existing.configPath, {
        port: sys.port ?? DEFAULT_PORT,
      });
      createdPaths.push(existing.configPath);
    }
    if (
      !fs.existsSync(existing.skillPath) ||
      !fs.existsSync(siblingSkillPath(existing.skillPath, "hexle-plan")) ||
      !fs.existsSync(siblingSkillPath(existing.skillPath, "hexle-apply")) ||
      !fs.existsSync(siblingSkillPath(existing.skillPath, "hexle-spike")) ||
      !fs.existsSync(siblingSkillPath(existing.skillPath, "hexle-snip"))
    ) {
      writeJotAttachSkill(existing.skillPath);
      createdPaths.push(existing.skillPath);
    }

    // Jots without a visibility (from before Hexle had private jots) are private
    syncVisibility(existing);

    return {
      status: "already_exists",
      ...existing,
      createdPaths,
    };
  }

  const root = resolveInitRoot(startDir);
  const paths = buildProjectPaths(root);

  fs.mkdirSync(paths.jotsDir, { recursive: true });
  createdPaths.push(paths.jotsDir);

  fs.mkdirSync(paths.diagramsDir, { recursive: true });
  createdPaths.push(paths.diagramsDir);

  fs.mkdirSync(paths.assetsDir, { recursive: true });
  createdPaths.push(paths.assetsDir);

  const sys = readSystemConfig();
  writeProjectConfig(paths.configPath, {
    port: sys.port ?? DEFAULT_PORT,
    planner: sys.planner ?? "openspec",
  });
  createdPaths.push(paths.configPath);

  writeJotAttachSkill(paths.skillPath);
  createdPaths.push(paths.skillPath);

  syncVisibility(paths);
  createdPaths.push(`${paths.jotsDir}/.gitignore`);

  return {
    status: "created",
    ...paths,
    createdPaths,
  };
}
