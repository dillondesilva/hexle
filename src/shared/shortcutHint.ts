/** True when shortcut labels should use ⌘ rather than Ctrl. */
export function isMacPlatform(platform: string, userAgent = ""): boolean {
  return /mac|iphone|ipad/i.test(platform || userAgent);
}

/** Label for a Mod shortcut: ⌘S on macOS, Ctrl+S elsewhere. */
export function modShortcut(key: string, options: { mac: boolean; shift?: boolean }): string {
  if (options.mac) return `${options.shift ? "⇧" : ""}⌘${key}`;
  return `${options.shift ? "Ctrl+Shift+" : "Ctrl+"}${key}`;
}
