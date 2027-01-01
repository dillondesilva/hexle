import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { initJotProject } from "./init.js";
import {
  getSystemConfigPath,
  migrateOnboardingOnce,
  resolveEffectiveConfig,
  writeProjectConfig,
  writeSystemConfig,
} from "./config.js";
import { buildProjectPaths } from "./project.js";
import { startJotServer } from "../server/index.js";

let tempRoot: string;
let previousXdg: string | undefined;

function systemConfigPath(): string {
  return getSystemConfigPath();
}

function writeJson(filePath: string, data: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function projectConfigPath(): string {
  const projectRoot = path.join(tempRoot, "project");
  fs.mkdirSync(projectRoot, { recursive: true });
  initJotProject(projectRoot);
  return buildProjectPaths(projectRoot).configPath;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a port."));
        return;
      }
      const port = address.port;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

beforeEach(() => {
  previousXdg = process.env.XDG_CONFIG_HOME;
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "hexle-onboarding-"));
  process.env.XDG_CONFIG_HOME = path.join(tempRoot, "config");
});

afterEach(() => {
  if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = previousXdg;
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("resolveEffectiveConfig onboardingComplete", () => {
  it("is false when there is no system config", () => {
    const cfg = resolveEffectiveConfig(projectConfigPath());
    assert.equal(cfg.effective.onboardingComplete, false);
  });

  it("is false for an existing hexle config without the flag until migration runs", () => {
    writeJson(systemConfigPath(), { vimMode: true });
    const before = resolveEffectiveConfig(projectConfigPath());
    assert.equal(before.effective.onboardingComplete, false);

    migrateOnboardingOnce();
    const after = resolveEffectiveConfig(projectConfigPath());
    assert.equal(after.effective.onboardingComplete, true);
    assert.equal(JSON.parse(fs.readFileSync(systemConfigPath(), "utf8")).onboardingComplete, true);
  });

  it("is true after migration when only a legacy jot config exists", () => {
    const legacy = path.join(process.env.XDG_CONFIG_HOME!, "jot", "config.json");
    writeJson(legacy, { vimMode: true });
    migrateOnboardingOnce();
    const cfg = resolveEffectiveConfig(projectConfigPath());
    assert.equal(cfg.effective.onboardingComplete, true);
    assert.equal(JSON.parse(fs.readFileSync(systemConfigPath(), "utf8")).onboardingComplete, true);
  });

  it("stays false when the system config sets onboardingComplete to false", () => {
    writeJson(systemConfigPath(), { onboardingComplete: false, vimMode: true });
    migrateOnboardingOnce();
    const cfg = resolveEffectiveConfig(projectConfigPath());
    assert.equal(cfg.effective.onboardingComplete, false);
  });

  it("does not let a project config turn the tour back on", () => {
    writeSystemConfig({ onboardingComplete: true });
    const configPath = projectConfigPath();
    writeJson(configPath, { ...JSON.parse(fs.readFileSync(configPath, "utf8")), onboardingComplete: false });
    const cfg = resolveEffectiveConfig(configPath);
    assert.equal(cfg.effective.onboardingComplete, true);
    assert.equal(cfg.project.onboardingComplete, false);
  });

  it("does not treat a config written after migration as a returning user", () => {
    migrateOnboardingOnce();
    writeSystemConfig({ vimMode: true });
    const raw = JSON.parse(fs.readFileSync(systemConfigPath(), "utf8")) as Record<string, unknown>;
    assert.equal("onboardingComplete" in raw, false);
    const cfg = resolveEffectiveConfig(projectConfigPath());
    assert.equal(cfg.effective.onboardingComplete, false);
  });
});

describe("PATCH /api/config onboardingComplete", () => {
  it("writes the flag to the system config and never to jots/config.json when scope is project", async () => {
    const projectRoot = path.join(tempRoot, "api-project");
    fs.mkdirSync(projectRoot, { recursive: true });
    initJotProject(projectRoot);
    const paths = buildProjectPaths(projectRoot);
    writeProjectConfig(paths.configPath, { planner: "none" });

    const server = await startJotServer({ paths, port: await freePort() });
    try {
      const res = await fetch(`http://127.0.0.1:${server.port}/api/config`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingComplete: true, scope: "project" }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { effective: { onboardingComplete: boolean } };
      assert.equal(body.effective.onboardingComplete, true);

      const system = JSON.parse(fs.readFileSync(systemConfigPath(), "utf8")) as Record<string, unknown>;
      const project = JSON.parse(fs.readFileSync(paths.configPath, "utf8")) as Record<string, unknown>;
      assert.equal(system.onboardingComplete, true);
      assert.equal("onboardingComplete" in project, false);
    } finally {
      await server.close();
    }
  });
});
