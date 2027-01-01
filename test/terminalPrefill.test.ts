import "./setup-dom.ts";
import { register } from "node:module";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createElement, createRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";

register("./xterm-stub-loader.mjs", import.meta.url);

const { TerminalTabs } = await import("../src/ui/components/TerminalTabs.tsx");
type TerminalTabsHandle = import("../src/ui/components/TerminalTabs.tsx").TerminalTabsHandle;
const { terminals } = await import("@xterm/xterm");
type StubTerminal = { dataHandler: ((data: string) => void) | null };

interface RecordedSocket {
  sent: string[];
  deliver: (message: unknown) => void;
}

const sockets: RecordedSocket[] = [];

// Record what each pane sends, so a prefill can be checked against the tab that received it.
globalThis.WebSocket = class {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 1;
  sent: string[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  constructor() {
    sockets.push(this);
    queueMicrotask(() => this.onopen?.(new Event("open")));
  }
  send(raw: string) {
    this.sent.push(raw);
  }
  close() {
    this.readyState = 3;
  }
  addEventListener() {}
  removeEventListener() {}
  deliver(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) } as MessageEvent);
  }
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

function prefills(socket: RecordedSocket | undefined): string[] {
  return (socket?.sent ?? [])
    .map((raw) => JSON.parse(raw) as { type?: string; data?: string })
    .filter((msg) => msg.type === "agent-prefill")
    .map((msg) => msg.data ?? "");
}

afterEach(() => {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
  sockets.length = 0;
  terminals.length = 0;
});

function typeInto(index: number, data: string) {
  const terminal = terminals[index] as StubTerminal | undefined;
  assert.ok(terminal?.dataHandler, "terminal should be listening for input");
  terminal.dataHandler(data);
}

function submitted(socket: RecordedSocket | undefined): boolean {
  return Boolean(socket?.sent.some((raw) => raw.includes("\\r") || raw.includes("\r")));
}

describe("agent ask terminal", () => {
  it("reuses a blank active shell, then opens a new tab for the next ask", async () => {
    const ref = createRef<TerminalTabsHandle>();
    await render(createElement(TerminalTabs, { ref, visible: true, agent: "claude" }));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 1);
    assert.equal(sockets.length, 1);

    const first = "jots/notes.md (line 1)\n\n> Keep the TTL short.\n\n";
    ref.current?.prefillAgent(first);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 1);
    assert.deepEqual(prefills(sockets[0]), [first]);
    assert.equal(sockets[0]?.sent.some((raw) => raw.includes("\\r") || raw.includes("\r")), false);

    const second = "jots/notes.md (line 2)\n\n> Another passage.\n\n";
    ref.current?.prefillAgent(second);
    await new Promise((resolve) => setTimeout(resolve, 40));
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    assert.equal(tabs.length, 2);
    assert.equal(tabs[1]?.getAttribute("aria-selected"), "true");
    assert.deepEqual(prefills(sockets[0]), [first]);
    assert.deepEqual(prefills(sockets[1]), [second]);
    assert.equal(sockets[1]?.sent.some((raw) => raw.includes("\\r") || raw.includes("\r")), false);
  });

  it("opens a new tab when the active tab is already running an agent", async () => {
    const ref = createRef<TerminalTabsHandle>();
    await render(createElement(TerminalTabs, { ref, visible: true, agent: "claude" }));
    sockets[0]?.deliver({ type: "title", data: "claude" });
    await new Promise((resolve) => setTimeout(resolve, 40));

    const prompt = "jots/notes.md (line 1)\n\n> Keep the TTL short.\n\n";
    ref.current?.prefillAgent(prompt);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 2);
    assert.deepEqual(prefills(sockets[0]), []);
    assert.deepEqual(prefills(sockets[1]), [prompt]);
    assert.equal(submitted(sockets[1]), false);
  });

  it("opens a new tab after the user types in the blank shell", async () => {
    const ref = createRef<TerminalTabsHandle>();
    await render(createElement(TerminalTabs, { ref, visible: true, agent: "claude" }));
    typeInto(0, "l");
    await new Promise((resolve) => setTimeout(resolve, 20));

    const prompt = "jots/notes.md (line 1)\n\n> Keep the TTL short.\n\n";
    ref.current?.prefillAgent(prompt);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 2);
    assert.deepEqual(prefills(sockets[0]), []);
    assert.deepEqual(prefills(sockets[1]), [prompt]);
    assert.equal(submitted(sockets[1]), false);
  });

  it("still reuses the blank tab after a terminal reply", async () => {
    const ref = createRef<TerminalTabsHandle>();
    await render(createElement(TerminalTabs, { ref, visible: true, agent: "claude" }));
    typeInto(0, "\x1b[?1;2c");
    typeInto(0, "\x1b[I");
    await new Promise((resolve) => setTimeout(resolve, 20));

    const prompt = "jots/notes.md (line 1)\n\n> Keep the TTL short.\n\n";
    ref.current?.prefillAgent(prompt);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 1);
    assert.deepEqual(prefills(sockets[0]), [prompt]);
    assert.equal(submitted(sockets[0]), false);
  });

  it("reuses the tab again after Restart shell", async () => {
    const ref = createRef<TerminalTabsHandle>();
    await render(createElement(TerminalTabs, { ref, visible: true, agent: "claude" }));
    const first = "jots/notes.md (line 1)\n\n> Keep the TTL short.\n\n";
    ref.current?.prefillAgent(first);
    await new Promise((resolve) => setTimeout(resolve, 40));
    sockets[0]?.deliver({ type: "title", data: "claude" });
    await new Promise((resolve) => setTimeout(resolve, 20));

    const restart = document.querySelector('[aria-label="Restart shell"]') as HTMLButtonElement | null;
    assert.ok(restart);
    restart.click();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const second = "jots/notes.md (line 2)\n\n> Another passage.\n\n";
    ref.current?.prefillAgent(second);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 1);
    assert.deepEqual(prefills(sockets.at(-1)), [second]);
    assert.equal(submitted(sockets.at(-1)), false);
  });
});

