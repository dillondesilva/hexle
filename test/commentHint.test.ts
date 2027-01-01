import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { commentShortcutHint, visualLeaderStep } from "../src/shared/commentHint.ts";

describe("commentShortcutHint", () => {
  it("uses the macOS chord outside vim visual mode", () => {
    assert.equal(commentShortcutHint({ mac: true, vimVisual: false }), "⌘⇧A to ask agent");
  });

  it("uses Ctrl on other platforms", () => {
    assert.equal(commentShortcutHint({ mac: false, vimVisual: false }), "Ctrl+Shift+A to ask agent");
  });

  it("shows the leader chord in vim visual mode", () => {
    assert.equal(commentShortcutHint({ mac: true, vimVisual: true }), "␣c to ask agent");
    assert.equal(commentShortcutHint({ mac: false, vimVisual: true }), "␣c to ask agent");
  });
});

describe("visualLeaderStep", () => {
  it("waits after Space", () => {
    assert.equal(visualLeaderStep(false, " "), "wait");
  });

  it("opens a comment on Space then c", () => {
    assert.equal(visualLeaderStep(true, "c"), "comment");
  });

  it("cancels the leader on any other key", () => {
    assert.equal(visualLeaderStep(true, "l"), "cancel");
    assert.equal(visualLeaderStep(true, "g"), "cancel");
  });

  it("ignores keys that are not the leader", () => {
    assert.equal(visualLeaderStep(false, "c"), null);
    assert.equal(visualLeaderStep(false, "v"), null);
  });
});
