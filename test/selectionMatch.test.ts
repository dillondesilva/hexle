import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findSelectionInBody } from "../src/shared/selectionMatch.ts";

describe("findSelectionInBody", () => {
  it("finds an exact unique match", () => {
    const body = "Alpha beta gamma.";
    assert.deepEqual(findSelectionInBody(body, "beta"), { from: 6, to: 10 });
  });

  it("matches when whitespace and newlines collapse", () => {
    const body = "Expire each entry\nafter a short TTL.";
    const match = findSelectionInBody(body, "Expire each entry after a short TTL.");
    assert.ok(match);
    assert.equal(body.slice(match.from, match.to).replace(/\s+/g, " "), "Expire each entry after a short TTL.");
  });

  it("treats a non-breaking space as a normal space", () => {
    const body = "cache\u00a0TTL matters";
    assert.deepEqual(findSelectionInBody(body, "cache TTL"), { from: 0, to: 9 });
    assert.deepEqual(findSelectionInBody("cache TTL matters", "cache\u00a0TTL"), { from: 0, to: 9 });
  });

  it("returns null when the passage is missing", () => {
    assert.equal(findSelectionInBody("Alpha beta.", "gamma"), null);
  });

  it("returns null when the needle occurs more than once", () => {
    assert.equal(findSelectionInBody("TTL then TTL again", "TTL"), null);
  });
});
