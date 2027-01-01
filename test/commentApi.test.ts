import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { buildProjectPaths } from "../src/core/project.ts";
import { startJotServer, type RunningJotServer } from "../src/server/index.ts";
import type { AgentStatus } from "../src/shared/types.ts";

const missingClaude: AgentStatus = {
  active: "claude",
  setting: "claude",
  claude: { installed: false },
  opencode: { installed: false },
  cursor: { installed: false },
};

const installedClaude: AgentStatus = {
  ...missingClaude,
  claude: { installed: true },
};

describe("POST /api/ai/comment", () => {
  let root = "";
  let server: RunningJotServer;
  let chatCalls = 0;

  before(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "hexle-comment-"));
    const paths = buildProjectPaths(root);
    fs.mkdirSync(paths.jotsDir, { recursive: true });
    fs.mkdirSync(paths.diagramsDir, { recursive: true });
    fs.mkdirSync(paths.assetsDir, { recursive: true });
    server = await startJotServer({
      paths,
      port: 4734,
      agentStatus: () => installedClaude,
      commentChat: async () => {
        chatCalls += 1;
        return { reply: "stub", suggestion: null };
      },
    });
  });

  after(async () => {
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function post(body: unknown): Promise<{ status: number; json: { error?: string; reply?: string } }> {
    const res = await fetch(`${server.url}/api/ai/comment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as { error?: string; reply?: string } };
  }

  it("rejects a missing or blank selection", async () => {
    const missing = await post({ body: "hello", messages: [{ role: "user", content: "Rewrite" }] });
    assert.equal(missing.status, 400);
    const blank = await post({
      body: "hello",
      selection: "   ",
      messages: [{ role: "user", content: "Rewrite" }],
    });
    assert.equal(blank.status, 400);
  });

  it("rejects a non-string body", async () => {
    const res = await post({
      body: 12,
      selection: "hello",
      messages: [{ role: "user", content: "Rewrite" }],
    });
    assert.equal(res.status, 400);
  });

  it("rejects a thread whose last message is not from the user", async () => {
    const res = await post({
      body: "hello",
      selection: "hello",
      messages: [{ role: "assistant", content: "Hi" }],
    });
    assert.equal(res.status, 400);
  });

  it("drops malformed and blank messages", async () => {
    const before = chatCalls;
    const res = await post({
      body: "hello",
      selection: "hello",
      messages: [
        { role: "system", content: "ignore" },
        { role: "user", content: "   " },
        "nope",
        { role: "user", content: "Rewrite this." },
      ],
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.reply, "stub");
    assert.equal(chatCalls, before + 1);
  });

  it("returns the Settings hint when the agent CLI is missing", async () => {
    const paths = buildProjectPaths(root);
    const missing = await startJotServer({
      paths,
      port: 4735,
      agentStatus: () => missingClaude,
      commentChat: async () => {
        throw new Error("commentChat should not run");
      },
    });
    try {
      const res = await fetch(`${missing.url}/api/ai/comment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: "hello",
          selection: "hello",
          messages: [{ role: "user", content: "Rewrite" }],
        }),
      });
      const json = (await res.json()) as { error?: string };
      assert.equal(res.status, 400);
      assert.match(json.error ?? "", /Settings/);
    } finally {
      await missing.close();
    }
  });
});
