import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { buildProjectPaths } from "../src/core/project.ts";
import { JotConflictError, JotStorage } from "../src/core/storage.ts";
import { startJotServer, type RunningJotServer } from "../src/server/index.ts";

describe("jot save conflicts", () => {
  let root = "";
  let storage: JotStorage;
  let server: RunningJotServer;

  before(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "hexle-conflict-"));
    const paths = buildProjectPaths(root);
    fs.mkdirSync(paths.jotsDir, { recursive: true });
    fs.mkdirSync(paths.diagramsDir, { recursive: true });
    fs.mkdirSync(paths.assetsDir, { recursive: true });
    storage = new JotStorage(paths);
    server = await startJotServer({ paths, port: 4736 });
  });

  after(async () => {
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("refuses a stale save and leaves the newer file in place", async () => {
    const created = storage.saveJot({ title: "Conflict jot", body: "original" });
    const first = storage.saveJot({
      slug: created.slug,
      title: "Conflict jot",
      body: "from tab A",
      expectedUpdatedAt: created.updatedAt,
    });

    assert.throws(
      () =>
        storage.saveJot({
          slug: created.slug,
          title: "Conflict jot",
          body: "from tab B",
          expectedUpdatedAt: created.updatedAt,
        }),
      (err: unknown) => err instanceof JotConflictError
    );
    assert.equal(storage.readJot(created.slug)?.body.trim(), "from tab A");

    const res = await fetch(`${server.url}/api/jots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: created.slug,
        title: "Conflict jot",
        body: "from tab B",
        expectedUpdatedAt: created.updatedAt,
      }),
    });
    assert.equal(res.status, 409);
    const payload = (await res.json()) as { error?: string; jot?: { body: string } };
    assert.match(payload.error ?? "", /changed/);
    assert.equal(payload.jot?.body.trim(), "from tab A");
    assert.equal(storage.readJot(created.slug)?.updatedAt, first.updatedAt);
  });

  it("refuses a save when the file body changed but updatedAt did not", () => {
    const created = storage.saveJot({ title: "Disk jot", body: "original" });
    const filePath = path.join(root, "jots", `${created.slug}.md`);
    const raw = fs.readFileSync(filePath, "utf8").replace("original", "edited on disk");
    fs.writeFileSync(filePath, raw, "utf8");
    assert.throws(
      () =>
        storage.saveJot({
          slug: created.slug,
          title: "Disk jot",
          body: "from the tab",
          expectedUpdatedAt: created.updatedAt,
          expectedTitle: created.title,
          expectedBody: created.body,
        }),
      (err: unknown) => err instanceof JotConflictError
    );
    assert.equal(storage.readJot(created.slug)?.body.trim(), "edited on disk");
  });

  it("lets a forced save overwrite after the user accepts the conflict", () => {
    const created = storage.saveJot({ title: "Force jot", body: "original" });
    storage.saveJot({
      slug: created.slug,
      title: "Force jot",
      body: "newer",
      expectedUpdatedAt: created.updatedAt,
    });
    const forced = storage.saveJot({
      slug: created.slug,
      title: "Force jot",
      body: "kept local edits",
      expectedUpdatedAt: created.updatedAt,
      force: true,
    });
    assert.equal(forced.body.trim(), "kept local edits");
  });
});
