import { hexleMarkSvg, PRODUCT_NAME } from "../shared/brand.js";

export interface RecentProject {
  path: string;
  name: string;
  openedAt: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const PLUS_ICON = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`;
const FOLDER_ICON = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>`;

/** Links use the `hexle-action:` scheme, which the main process intercepts on navigation. */
export function renderWelcomePage(opts: { recent: RecentProject[]; version: string; platform: string; error?: string }): string {
  const recent = opts.recent
    .map(
      (p) => `
      <a class="recent" href="hexle-action://open-recent?path=${encodeURIComponent(p.path)}" title="${escapeHtml(p.path)}">
        <span class="name">${escapeHtml(p.name)}</span>
        <span class="path">${escapeHtml(p.path)}</span>
      </a>`
    )
    .join("");

  const mod = opts.platform === "darwin" ? "⌘" : "Ctrl+";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:" />
<title>${PRODUCT_NAME}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; overflow: auto; display: flex;
    font-family: "Source Sans 3", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #f8f8fc; color: #181b3a; -webkit-user-select: none; user-select: none;
    -webkit-app-region: drag;
  }
  /* Auto margins centre a short page and keep a long list scrollable from the top. */
  main { width: 460px; margin: auto; padding: 24px 0; -webkit-app-region: no-drag; }
  .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
  .logo { width: 44px; height: 44px; border-radius: 11px; background: linear-gradient(180deg, #8490ff 0%, #9c6dff 47.5%, #9546f9 100%);
    display: flex; align-items: center; justify-content: center; box-shadow: 0 6px 18px rgb(149 70 249 / 0.28); }
  h1 { font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 28px; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
  p.sub { margin: 0 0 26px; color: #737899; font-size: 14px; line-height: 1.5; }
  .primary { display: inline-flex; align-items: center; gap: 8px; background: #9546f9; color: #fff;
    text-decoration: none; padding: 9px 16px; border-radius: 8px; font-size: 14px; font-weight: 500; }
  .primary:hover { background: #7f30e6; }
  .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .action { display: flex; flex-direction: column; gap: 4px; padding: 14px; border-radius: 10px; text-decoration: none;
    color: inherit; border: 1px solid #e4e5f0; background: #fff; }
  .action:hover { border-color: #cfd1e2; background: #f8f8fc; }
  .action.new { background: #9546f9; border-color: #9546f9; color: #fff; }
  .action.new:hover { background: #7f30e6; border-color: #7f30e6; }
  .action .title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; }
  .action .desc { font-size: 12px; line-height: 1.45; color: #a0a4c0; }
  .action.new .desc, .action.new .key { color: #ede4ff; }
  .action .key { margin-left: auto; font-size: 11px; font-weight: 400; color: #a0a4c0; }
  h2 { margin: 34px 0 8px; font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #a0a4c0; }
  .recent { display: block; padding: 8px 10px; margin: 0 -10px; border-radius: 8px; text-decoration: none; color: inherit; }
  .recent:hover { background: #ebecf5; }
  .name { display: block; font-size: 14px; font-weight: 500; }
  .path { display: block; font-size: 12px; color: #a0a4c0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .error { margin-top: 18px; padding: 10px 12px; border-radius: 8px; background: #fef2f2; color: #b91c1c; font-size: 13px;
    -webkit-user-select: text; user-select: text; }
  footer { margin-top: 34px; font-size: 11px; color: #cfd1e2; }
</style>
</head>
<body>
<main>
  <div class="brand">
    <div class="logo">${hexleMarkSvg({ size: 24, fill: "#ffffff" })}</div>
    <h1>${PRODUCT_NAME}</h1>
  </div>
  <p class="sub">Write jots, sketch diagrams and turn them into OpenSpec plans with your coding agent. Start a new project or open one you have.</p>
  <div class="actions">
    <a class="action new" href="hexle-action://new-project">
      <span class="title">${PLUS_ICON} New project…<span class="key">${opts.platform === "darwin" ? "⇧⌘N" : "Ctrl+Shift+N"}</span></span>
      <span class="desc">Choose a folder, and ${PRODUCT_NAME} sets it up.</span>
    </a>
    <a class="action" href="hexle-action://open-folder">
      <span class="title">${FOLDER_ICON} Open project…<span class="key">${mod}O</span></span>
      <span class="desc">Open a folder that already has jots, or any code project.</span>
    </a>
  </div>
  ${opts.error ? `<div class="error">${escapeHtml(opts.error)}</div>` : ""}
  ${recent ? `<h2>Recent projects</h2>${recent}` : ""}
  <footer>${PRODUCT_NAME} ${escapeHtml(opts.version)}</footer>
</main>
</body>
</html>`;
}
