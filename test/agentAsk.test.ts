import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatAgentAskPrompt, lineRangeForOffsets } from "../src/shared/agentAsk.ts";
import { saveThenHandoff } from "../src/ui/lib/agentHandoff.ts";

describe("formatAgentAskPrompt", () => {
  it("includes the path, line range and a quoted passage", () => {
    assert.equal(
      formatAgentAskPrompt({
        path: "jots/notes.md",
        startLine: 4,
        endLine: 4,
        passage: "Keep the TTL short.",
      }),
      "jots/notes.md (line 4)\n\n> Keep the TTL short.\n\n"
    );
  });

  it("quotes every line of a multi-line passage", () => {
    const prompt = formatAgentAskPrompt({
      path: "jots/notes.md",
      startLine: 2,
      endLine: 4,
      passage: "first\nsecond\nthird",
    });
    assert.equal(prompt, "jots/notes.md (lines 2-4)\n\n> first\n> second\n> third\n\n");
  });

  it("keeps special characters inside the quote", () => {
    const prompt = formatAgentAskPrompt({
      path: "jots/notes.md",
      startLine: 1,
      endLine: 2,
      passage: "use `code` and <tag>\nprice $5 & $10",
    });
    assert.match(prompt, /> use `code` and <tag>/);
    assert.match(prompt, /> price \$5 & \$10/);
    assert.equal(prompt.endsWith("\n\n"), true);
  });

  it("leaves the line range out when the passage could not be located", () => {
    assert.equal(
      formatAgentAskPrompt({
        path: "jots/notes.md",
        passage: "Keep the TTL short.",
      }),
      "jots/notes.md\n\n> Keep the TTL short.\n\n"
    );
  });

  it("maps body offsets to 1-based lines", () => {
    const body = "one\ntwo\nthree";
    assert.deepEqual(lineRangeForOffsets(body, 0, 3), { startLine: 1, endLine: 1 });
    assert.deepEqual(lineRangeForOffsets(body, 4, 13), { startLine: 2, endLine: 3 });
  });
});

describe("saveThenHandoff", () => {
  it("saves before handing off", async () => {
    const order: string[] = [];
    const ok = await saveThenHandoff(
      async () => {
        order.push("save");
        return "notes";
      },
      (slug) => {
        order.push(`handoff:${slug}`);
      }
    );
    assert.equal(ok, true);
    assert.deepEqual(order, ["save", "handoff:notes"]);
  });

  it("does not hand off when the save hits a conflict", async () => {
    let handed = false;
    const ok = await saveThenHandoff(
      async () => null,
      () => {
        handed = true;
      }
    );
    assert.equal(ok, false);
    assert.equal(handed, false);
  });
});
