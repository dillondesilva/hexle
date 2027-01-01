import "./setup-dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  readKeptConflict,
  shouldRestoreKeptConflict,
  writeKeptConflict,
} from "../src/ui/lib/keptConflict.ts";
import { shouldRestorePendingJot } from "../src/ui/lib/sessionDraft.ts";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("kept conflict drafts", () => {
  it("round-trips a kept draft by slug", () => {
    writeKeptConflict({ slug: "notes", title: "Notes", body: "mine" });
    assert.deepEqual(readKeptConflict("notes"), { slug: "notes", title: "Notes", body: "mine" });
    writeKeptConflict(null, "notes");
    assert.equal(readKeptConflict("notes"), null);
  });

  it("returns null for malformed or wrong-shape storage", () => {
    localStorage.setItem("hexle.keptConflict.v1", "{");
    assert.equal(readKeptConflict("notes"), null);
    localStorage.setItem("hexle.keptConflict.v1", JSON.stringify({ notes: { slug: "notes", title: 1, body: "x" } }));
    assert.equal(readKeptConflict("notes"), null);
  });
});

describe("kept-conflict restore decision", () => {
  const doc = { slug: "notes", title: "Notes", body: "from the other tab", updatedAt: "t2" };
  const kept = { slug: "notes", title: "Notes", body: "mine" };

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
        doc
      ),
      false
    );
  });

  it("keeps the kept draft across a simulated tab close because it lives in localStorage", () => {
    writeKeptConflict(kept);
    sessionStorage.clear();
    assert.equal(shouldRestoreKeptConflict(readKeptConflict("notes"), doc), true);
  });
});
