import "./setup-dom.ts";
import { register } from "node:module";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createElement, createRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";

register("./xterm-stub-loader.mjs", import.meta.url);

const { TerminalTabs } = await import("../src/ui/components/TerminalTabs.tsx");
type TerminalTabsHandle = import("../src/ui/components/TerminalTabs.tsx").TerminalTabsHandle;

// The pane opens a socket on mount. These tests only count tabs, so the socket stays closed.
globalThis.WebSocket = class {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 3;
  send() {}
  close() {}
  addEventListener() {}
  removeEventListener() {}
} as unknown as typeof WebSocket;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function render(element: ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(element);
  await new Promise((resolve) => setTimeout(resolve, 40));
}

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
});

describe("agent ask terminal", () => {
  it("opens a new tab for each prefilled prompt", async () => {
    const ref = createRef<TerminalTabsHandle>();
    await render(createElement(TerminalTabs, { ref, visible: true, agent: "claude" }));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 1);

    ref.current?.prefillAgent("jots/notes.md (line 1)\n\n> Keep the TTL short.\n\n");
    await new Promise((resolve) => setTimeout(resolve, 40));
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    assert.equal(tabs.length, 2);
    assert.equal(tabs[1]?.getAttribute("aria-selected"), "true");

    ref.current?.prefillAgent("jots/notes.md (line 2)\n\n> Another passage.\n\n");
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 3);
  });
});
