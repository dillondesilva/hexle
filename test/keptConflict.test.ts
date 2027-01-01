import "./setup-dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  adoptKeptConflict,
  clearKeptConflict,
  clearKeptConflictsForSlug,
  keptConflictIsStale,
  listKeptConflicts,
  listRestorableKeptConflicts,
  isTabAlive,
  pickKeptConflict,
  readKeptConflict,
  shouldRestoreKeptConflict,
  touchTab,
  writeKeptConflict,
} from "../src/ui/lib/keptConflict.ts";
import { shouldRestorePendingJot } from "../src/ui/lib/sessionDraft.ts";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("kept conflict drafts", () => {
  it("round-trips a kept draft for one tab", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "mine" });
    assert.equal(readKeptConflict("notes", "tab-b")?.body, "mine");
    clearKeptConflict("notes", "tab-b");
    assert.equal(readKeptConflict("notes", "tab-b"), null);
  });

  it("returns null for malformed or wrong-shape storage", () => {
    localStorage.setItem("hexle.keptConflict.v2", "{");
    assert.equal(readKeptConflict("notes", "tab-b"), null);
    localStorage.setItem(
      "hexle.keptConflict.v2",
      JSON.stringify({ "notes::tab-b": { slug: "notes", tabId: "tab-b", title: 1, body: "x", savedAt: 1 } })
    );
    assert.equal(readKeptConflict("notes", "tab-b"), null);
  });

  it("keeps each tab's stash separate", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "from B" });
    writeKeptConflict({ slug: "notes", tabId: "tab-c", title: "Notes", body: "from C" });
    assert.equal(readKeptConflict("notes", "tab-b")?.body, "from B");
    assert.equal(readKeptConflict("notes", "tab-c")?.body, "from C");
    clearKeptConflict("notes", "tab-b");
    assert.equal(readKeptConflict("notes", "tab-b")?.body, "from C");
    assert.equal(listKeptConflicts("notes").length, 1);
  });

  it("does not let another tab's clear remove this tab's stash", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "mine" });
    clearKeptConflict("notes", "tab-a");
    assert.equal(readKeptConflict("notes", "tab-b")?.body, "mine");
  });
});

describe("kept-conflict restore decision", () => {
  const doc = { slug: "notes", title: "Notes", body: "from the other tab" };
  const kept = { slug: "notes", tabId: "tab-b", title: "Notes", body: "mine", savedAt: 1 };

  it("restores kept edits after reload when the file no longer matches", () => {
    assert.equal(shouldRestoreKeptConflict(kept, doc), true);
  });

  it("does not restore when the kept copy already matches the file", () => {
    assert.equal(shouldRestoreKeptConflict({ ...kept, body: doc.body }, doc), false);
  });

  it("does not restore a kept copy for another jot", () => {
    assert.equal(shouldRestoreKeptConflict({ ...kept, slug: "other" }, doc), false);
  });

  it("still drops a normal pending copy once updatedAt has moved on", () => {
    assert.equal(
      shouldRestorePendingJot(
        { slug: "notes", title: "Notes", body: "mine", expectedUpdatedAt: "t1" },
        { ...doc, updatedAt: "t2" }
      ),
      false
    );
  });

  it("picks this tab's stash ahead of a newer stash from another tab", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "from B" });
    writeKeptConflict({ slug: "notes", tabId: "tab-c", title: "Notes", body: "from C later" });
    assert.equal(pickKeptConflict("notes", doc, "tab-b")?.body, "from B");
  });

  it("after a tab close, picks the newest remaining stash for the jot", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "from B" });
    sessionStorage.clear();
    assert.equal(pickKeptConflict("notes", doc, "tab-new")?.body, "from B");
  });

  it("clears every stash for a slug only when the jot itself is deleted", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "mine" });
    clearKeptConflictsForSlug("notes");
    assert.equal(listKeptConflicts("notes").length, 0);
  });
});

describe("kept-conflict adoption", () => {
  const doc = { slug: "notes", title: "Notes", body: "from the other tab", updatedAt: "t2" };

  it("moves another tab's stash onto this tab and deletes the source", () => {
    writeKeptConflict({
      slug: "notes",
      tabId: "tab-b",
      title: "Notes",
      body: "from B",
      updatedAt: "t1",
    });
    const source = pickKeptConflict("notes", doc, "tab-c");
    assert.ok(source);
    const adopted = adoptKeptConflict(source, "tab-c");
    assert.equal(adopted.tabId, "tab-c");
    assert.equal(adopted.body, "from B");
    assert.equal(adopted.updatedAt, "t1");
    assert.equal(readKeptConflict("notes", "tab-b")?.tabId, "tab-c");
    assert.equal(listKeptConflicts("notes").length, 1);
    clearKeptConflict("notes", "tab-c");
    assert.equal(pickKeptConflict("notes", doc, "tab-c"), null);
  });

  it("does not bring a resolved adopted stash back from the old tab id", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "B-KEPT", updatedAt: "t1" });
    const source = pickKeptConflict("notes", doc, "tab-c");
    assert.ok(source);
    adoptKeptConflict(source, "tab-c");
    clearKeptConflict("notes", "tab-c");
    assert.equal(listKeptConflicts("notes").length, 0);
    assert.equal(pickKeptConflict("notes", { ...doc, body: "C-SAVED", updatedAt: "t3" }, "tab-c"), null);
  });

  it("treats a stash kept against an older file version as stale", () => {
    const kept = {
      slug: "notes",
      tabId: "tab-b",
      title: "Notes",
      body: "B-KEPT",
      savedAt: 1,
      updatedAt: "t1",
    };
    assert.equal(keptConflictIsStale(kept, doc), true);
    assert.equal(keptConflictIsStale({ ...kept, updatedAt: "t2" }, doc), false);
  });

  it("does not pick a stash whose owner tab is still alive", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "from B", updatedAt: "t2" });
    touchTab("tab-b", 1_000);
    assert.equal(isTabAlive("tab-b", 1_500), true);
    assert.equal(pickKeptConflict("notes", doc, "tab-c", 1_500), null);
  });

  it("picks a stash after its owner heartbeat expires", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "from B", updatedAt: "t2" });
    touchTab("tab-b", 1_000);
    assert.equal(pickKeptConflict("notes", doc, "tab-c", 6_000)?.body, "from B");
  });

  it("lists every differing stash so a second closed tab is not dropped", () => {
    writeKeptConflict({ slug: "notes", tabId: "tab-b", title: "Notes", body: "from B", updatedAt: "t1" });
    writeKeptConflict({ slug: "notes", tabId: "tab-d", title: "Notes", body: "from D", updatedAt: "t1" });
    const restorable = listRestorableKeptConflicts("notes", doc);
    assert.equal(restorable.length, 2);
    assert.deepEqual(
      restorable.map((draft) => draft.body).sort(),
      ["from B", "from D"]
    );
  });
});
