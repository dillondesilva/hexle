import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMacPlatform, modShortcut } from "../src/shared/shortcutHint.ts";

describe("shortcut hints", () => {
  it("treats macOS and iOS as Mac platforms", () => {
    assert.equal(isMacPlatform("MacIntel"), true);
    assert.equal(isMacPlatform("iPhone"), true);
    assert.equal(isMacPlatform("Linux x86_64"), false);
    assert.equal(isMacPlatform("Win32"), false);
  });

  it("shows ⌘ on macOS and Ctrl elsewhere", () => {
    assert.equal(modShortcut("S", { mac: true }), "⌘S");
    assert.equal(modShortcut("S", { mac: false }), "Ctrl+S");
    assert.equal(modShortcut("\\", { mac: true, shift: true }), "⇧⌘\\");
    assert.equal(modShortcut("\\", { mac: false, shift: true }), "Ctrl+Shift+\\");
  });
});
