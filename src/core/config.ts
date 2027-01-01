import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_PORT, isAgentSetting, type JotConfig } from "../shared/types.js";
import { writeFileAtomic } from "./safeWrite.js";

function configBaseDir(): string {
  const xdgConfig = process.env.XDG_CONFIG_HOME;
  return xdgConfig && xdgConfig.trim() ? xdgConfig : path.join(os.homedir(), ".config");
}

export function getSystemConfigPath(): string {
  return path.join(configBaseDir(), "hexle", "config.json");
}

/** Where the system config lived before jot was renamed Hexle; read until the new one is written. */
function getLegacySystemConfigPath(): string {
  return path.join(configBaseDir(), "jot", "config.json");
}

/** True when this user already had Hexle (or jot) settings before first-run onboarding existed. */
function hasExistingSystemConfig(): boolean {
  return fs.existsSync(getSystemConfigPath()) || fs.existsSync(getLegacySystemConfigPath());
}

function readJsonConfig(filePath: string): Partial<JotConfig> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const result: Partial<JotConfig> = {};
    if (typeof parsed.port === "number" && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port < 65536) {
      result.port = parsed.port;
    }
    if (parsed.planner === "openspec" || parsed.planner === "none") {
      result.planner = parsed.planner;
    }
    if (isAgentSetting(parsed.agent)) {
      result.agent = parsed.agent;
    }
    for (const key of ["opencodeModel", "cursorModel"] as const) {
      if (typeof parsed[key] === "string") result[key] = (parsed[key] as string).trim();
    }
    if (typeof parsed.vimMode === "boolean") {
      result.vimMode = parsed.vimMode;
    }
    if (typeof parsed.onboardingComplete === "boolean") {
      result.onboardingComplete = parsed.onboardingComplete;
    }
    return result;
  } catch {
    return {};
  }
}

function writeJsonConfig(filePath: string, data: Partial<JotConfig>): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileAtomic(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function readSystemConfig(): Partial<JotConfig> {
  const current = getSystemConfigPath();
  return readJsonConfig(fs.existsSync(current) ? current : getLegacySystemConfigPath());
}

export function writeSystemConfig(patch: Partial<JotConfig>): Partial<JotConfig> {
  const current = readSystemConfig();
  const next: Partial<JotConfig> = { ...current };
  if (patch.port !== undefined) {
    next.port = patch.port;
  }
  if (patch.planner !== undefined) {
    next.planner = patch.planner;
  }
  if (patch.agent !== undefined) {
    next.agent = patch.agent;
  }
  if (patch.vimMode !== undefined) {
    next.vimMode = patch.vimMode;
  }
  if (patch.onboardingComplete !== undefined) {
    next.onboardingComplete = patch.onboardingComplete;
  }
  for (const key of ["opencodeModel", "cursorModel"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value) next[key] = value;
    else delete next[key];
  }
  writeJsonConfig(getSystemConfigPath(), next);
  return next;
}

export function readProjectConfig(configPath: string): Partial<JotConfig> {
  return readJsonConfig(configPath);
}

export function writeProjectConfig(configPath: string, patch: Partial<JotConfig>): Partial<JotConfig> {
  const current = readProjectConfig(configPath);
  const next: Partial<JotConfig> = { ...current };
  if (patch.port !== undefined) {
    next.port = patch.port;
  }
  if (patch.planner !== undefined) {
    next.planner = patch.planner;
  }
  if (patch.agent !== undefined) {
    next.agent = patch.agent;
  }
  if (patch.vimMode !== undefined) {
    next.vimMode = patch.vimMode;
  }
  for (const key of ["opencodeModel", "cursorModel"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value) next[key] = value;
    else delete next[key];
  }
  writeJsonConfig(configPath, next);
  return next;
}

/**
 * Effective settings: defaults <- system config (~/.config/hexle/config.json) <- project config (jots/config.json)
 */
export function resolveEffectiveConfig(projectConfigPath: string): {
  effective: JotConfig;
  system: Partial<JotConfig>;
  project: Partial<JotConfig>;
} {
  const system = readSystemConfig();
  const project = readProjectConfig(projectConfigPath);
  return {
    effective: {
      port: project.port ?? system.port ?? DEFAULT_PORT,
      planner: project.planner ?? system.planner ?? "openspec",
      agent: project.agent ?? system.agent ?? "auto",
      opencodeModel: project.opencodeModel || system.opencodeModel || "",
      cursorModel: project.cursorModel || system.cursorModel || "",
      vimMode: project.vimMode ?? system.vimMode ?? false,
      // First-run is personal: a project config never turns onboarding back on.
      // An existing system config from before this flag means a returning user.
      onboardingComplete: system.onboardingComplete ?? hasExistingSystemConfig(),
    },
    system,
    project,
  };
}
