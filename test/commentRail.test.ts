import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { commentRailIsNarrow, stackCommentCards } from "../src/ui/lib/commentRail.ts";

describe("comment rail layout", () => {
  it("uses a bottom sheet below 900px", () => {
    assert.equal(commentRailIsNarrow(899), true);
    assert.equal(commentRailIsNarrow(900), false);
  });

  it("keeps cards on their passages when they do not overlap", () => {
    assert.deepEqual(
      stackCommentCards([
        { id: "a", top: 40, height: 80 },
        { id: "b", top: 200, height: 80 },
      ]),
      [
        { id: "a", top: 40 },
        { id: "b", top: 200 },
      ]
    );
  });

  it("pushes a later card down when two passages sit close together", () => {
    assert.deepEqual(
      stackCommentCards(
        [
          { id: "a", top: 40, height: 120 },
          { id: "b", top: 80, height: 100 },
        ],
        8
      ),
      [
        { id: "a", top: 40 },
        { id: "b", top: 168 },
      ]
    );
  });
});
