import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { buildProjectPaths } from "../src/core/project.ts";
import { JotStorage } from "../src/core/storage.ts";
import { createSaveChain } from "../src/ui/lib/saveChain.ts";

describe("save serialization", () => {
  it("creates one file when three saves of a new jot run at once", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hexle-save-chain-"));
    const paths = buildProjectPaths(root);
    fs.mkdirSync(paths.jotsDir, { recursive: true });
    const storage = new JotStorage(paths);
    const enqueue = createSaveChain();
    let slug: string | undefined;

    const save = async () => {
      const saved = storage.saveJot({ slug, title: "Rapid save", body: "rapid save body" });
      slug = saved.slug;
      return saved.slug;
    };

    const results = await Promise.all([enqueue(save), enqueue(save), enqueue(save)]);
    const files = fs.readdirSync(paths.jotsDir).filter((name) => name.endsWith(".md"));
    assert.deepEqual(results, ["rapid-save", "rapid-save", "rapid-save"]);
    assert.deepEqual(files, ["rapid-save.md"]);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
