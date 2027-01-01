import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
  url: "http://localhost/",
});

const { window } = dom;

function assign(key: string, value: unknown) {
  try {
    (globalThis as Record<string, unknown>)[key] = value;
  } catch {
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
}

assign("window", window);
assign("document", window.document);
assign("navigator", window.navigator);
for (const key of Object.getOwnPropertyNames(window)) {
  if (key === "window" || key === "document" || key === "navigator") continue;
  if (key in globalThis) continue;
  try {
    assign(key, window[key as keyof Window]);
  } catch {
    /* Some window properties are getters that throw in jsdom. */
  }
}
for (const key of ["Event", "CustomEvent", "MouseEvent", "PointerEvent", "KeyboardEvent", "FocusEvent", "Element", "Node"]) {
  assign(key, window[key as keyof Window]);
}
assign("getComputedStyle", window.getComputedStyle.bind(window));
assign("requestAnimationFrame", window.requestAnimationFrame.bind(window));
assign("cancelAnimationFrame", window.cancelAnimationFrame.bind(window));
assign("getSelection", window.getSelection.bind(window));

if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
}
assign("ResizeObserver", window.ResizeObserver);

if (!window.CSS) {
  assign("CSS", { highlights: new Map() });
} else if (!window.CSS.highlights) {
  (window.CSS as unknown as { highlights: Map<string, unknown> }).highlights = new Map();
}
assign("CSS", window.CSS ?? globalThis.CSS);
assign("Highlight", class Highlight {});

const emptyRect = { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} };
window.Range.prototype.getBoundingClientRect = () => emptyRect as DOMRect;
window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
window.HTMLElement.prototype.getBoundingClientRect = () => emptyRect as DOMRect;
window.HTMLElement.prototype.scrollIntoView = () => {};

if (!window.matchMedia) {
  window.matchMedia = () =>
    ({
      matches: false,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    }) as MediaQueryList;
}
