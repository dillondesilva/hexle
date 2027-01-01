import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { missingAgentMessage } from "../src/server/agents.ts";
import type { AgentKind, AgentStatus } from "../src/shared/types.ts";

function status(active: AgentKind, installed: Partial<Record<AgentKind, boolean>>): AgentStatus {
  return {
    active,
    setting: active,
    claude: { installed: Boolean(installed.claude) },
    opencode: { installed: Boolean(installed.opencode) },
    cursor: { installed: Boolean(installed.cursor) },
  };
}

describe("missingAgentMessage", () => {
  for (const agent of ["claude", "opencode", "cursor"] as const) {
    it(`returns null when ${agent} is installed`, () => {
      assert.equal(missingAgentMessage(status(agent, { [agent]: true })), null);
    });

    it(`asks for Settings when ${agent} is missing`, () => {
      const message = missingAgentMessage(status(agent, { [agent]: false }));
      assert.ok(message);
      assert.match(message, /Settings/);
    });
  }
});
