import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findSelectionInBody, hintFromSurroundingText } from "../src/shared/selectionMatch.ts";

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

  it("uses stored offsets when the same phrase appears more than once", () => {
    const body = "TTL then TTL again";
    assert.deepEqual(findSelectionInBody(body, "TTL", { from: 9, to: 12 }), { from: 9, to: 12 });
  });

  it("picks the highlighted occurrence from nearby reading-view text", () => {
    const body = "Cache TTL is short. Later the TTL is raised.";
    const hint = hintFromSurroundingText("Cache TTL is short. Later the ", " is raised.", "TTL");
    assert.deepEqual(findSelectionInBody(body, "TTL", hint), { from: 30, to: 33 });
  });

  it("returns null when a repeated phrase has no hint to tell the copies apart", () => {
    assert.equal(findSelectionInBody("TTL then TTL again", "TTL", { prefix: "", suffix: "" }), null);
  });

  it("uses nearby text when markdown has an extra copy of the phrase", () => {
    const body = "See [TTL](https://example.com/ttl). The TTL matters.";
    const hint = hintFromSurroundingText("See TTL. The ", " matters.", "TTL");
    const match = findSelectionInBody(body, "TTL", hint);
    assert.ok(match);
    assert.equal(body.slice(match.from, match.to), "TTL");
    assert.equal(body.slice(match.from - 4, match.to + 9), "The TTL matters.");
  });
});
