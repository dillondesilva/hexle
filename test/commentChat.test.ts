import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCommentReply } from "../src/shared/commentChat.ts";

describe("parseCommentReply", () => {
  it("treats plain text as a reply with no suggestion", () => {
    assert.deepEqual(parseCommentReply("This paragraph is already clear."), {
      reply: "This paragraph is already clear.",
      suggestion: null,
    });
  });

  it("reads a fenced JSON object", () => {
    const raw = '```json\n{"reply":"Tighter.","suggestion":"Short TTL."}\n```';
    assert.deepEqual(parseCommentReply(raw), { reply: "Tighter.", suggestion: "Short TTL." });
  });

  it("uses the default reply when only a suggestion is present", () => {
    assert.deepEqual(parseCommentReply('{"suggestion":"Short TTL."}'), {
      reply: "Here's a suggested edit.",
      suggestion: "Short TTL.",
    });
  });

  it("falls back to plain text when JSON is malformed", () => {
    const raw = '{"reply":"oops"';
    assert.deepEqual(parseCommentReply(raw), { reply: raw, suggestion: null });
  });

  it("does not mangle prose that contains braces", () => {
    const raw = "Keep the set {a, b} and the map {key: value} as they are.";
    assert.deepEqual(parseCommentReply(raw), { reply: raw, suggestion: null });
  });

  it("treats an empty or whitespace suggestion as null", () => {
    assert.deepEqual(parseCommentReply('{"reply":"Looks fine.","suggestion":"   "}'), {
      reply: "Looks fine.",
      suggestion: null,
    });
    assert.deepEqual(parseCommentReply('{"reply":"Looks fine.","suggestion":""}'), {
      reply: "Looks fine.",
      suggestion: null,
    });
  });
});
