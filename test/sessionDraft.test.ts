import "./setup-dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  readPendingJotSave,
  readUnsavedDraft,
  shouldRestorePendingJot,
  writePendingJotSave,
  writeUnsavedDraft,
} from "../src/ui/lib/sessionDraft.ts";

afterEach(() => {
  sessionStorage.clear();
});

describe("sessionDraft", () => {
  it("round-trips an unsaved draft and a pending jot save", () => {
    writeUnsavedDraft({ title: "Draft", body: "hello" });
    assert.deepEqual(readUnsavedDraft(), { title: "Draft", body: "hello" });
    writePendingJotSave({
      slug: "notes",
      title: "Notes",
      body: "pending",
      expectedUpdatedAt: "2027-01-01T00:00:00.000Z",
    });
    assert.deepEqual(readPendingJotSave(), {
      slug: "notes",
      title: "Notes",
      body: "pending",
      expectedUpdatedAt: "2027-01-01T00:00:00.000Z",
    });
  });

  it("returns null for malformed JSON", () => {
    sessionStorage.setItem("hexle.unsavedDraft.v1", "{");
    sessionStorage.setItem("hexle.pendingJotSave.v1", "not-json");
    assert.equal(readUnsavedDraft(), null);
    assert.equal(readPendingJotSave(), null);
  });

  it("returns null for wrong-shape values", () => {
    sessionStorage.setItem("hexle.unsavedDraft.v1", JSON.stringify({ title: 1, body: "x" }));
    sessionStorage.setItem(
      "hexle.pendingJotSave.v1",
      JSON.stringify({ slug: "notes", title: "Notes", body: "x", expectedUpdatedAt: 12 })
    );
    assert.equal(readUnsavedDraft(), null);
    assert.equal(readPendingJotSave(), null);
  });
});

describe("shouldRestorePendingJot", () => {
  const doc = { slug: "notes", title: "Notes", body: "saved", updatedAt: "t1" };
  const pending = {
    slug: "notes",
    title: "Notes",
    body: "typed",
    expectedUpdatedAt: "t1",
  };

  it("restores only when the slug and updatedAt match and the content differs", () => {
    assert.equal(shouldRestorePendingJot(pending, doc), true);
  });

  it("does not restore a pending edit for another jot", () => {
    assert.equal(shouldRestorePendingJot({ ...pending, slug: "other" }, doc), false);
  });

  it("does not restore when the jot on disk has a newer updatedAt", () => {
    assert.equal(shouldRestorePendingJot(pending, { ...doc, updatedAt: "t2" }), false);
  });

  it("does not restore when the pending copy matches the file", () => {
    assert.equal(shouldRestorePendingJot({ ...pending, body: "saved" }, doc), false);
  });
});
