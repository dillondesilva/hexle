/** Node tests cannot load xterm's browser build, so terminal tab tests use this stub. */
const STUBS = new Set(["@xterm/xterm", "@xterm/addon-fit", "@xterm/addon-web-links"]);

export async function resolve(specifier, context, nextResolve) {
  if (STUBS.has(specifier)) {
    return { url: `hexle-xterm-stub:${specifier}`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === "hexle-xterm-stub:@xterm/xterm") {
    return {
      format: "module",
      shortCircuit: true,
      source: `
        export const terminals = [];
        export class Terminal {
          cols = 80;
          rows = 24;
          dataHandler = null;
          constructor() { terminals.push(this); }
          loadAddon() {}
          open() {}
          registerLinkProvider() { return { dispose() {} }; }
          write() {}
          writeln() {}
          reset() {}
          dispose() {}
          focus() {}
          onData(handler) {
            this.dataHandler = handler;
            return { dispose() { this.dataHandler = null; } };
          }
        }
      `,
    };
  }
  if (url === "hexle-xterm-stub:@xterm/addon-fit") {
    return {
      format: "module",
      shortCircuit: true,
      source: `export class FitAddon { fit() {} }`,
    };
  }
  if (url === "hexle-xterm-stub:@xterm/addon-web-links") {
    return {
      format: "module",
      shortCircuit: true,
      source: `export class WebLinksAddon { constructor() {} }`,
    };
  }
  return nextLoad(url, context);
}
