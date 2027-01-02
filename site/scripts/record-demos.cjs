// Records the site's demo videos from a real Hexle studio.
// Usage: npm run build && node site/scripts/record-demos.cjs [write,diagram,plan,terminal]
//        node site/scripts/record-demos.cjs --screenshots   (the page's stills)
// Needs Playwright with Chromium, and ffmpeg with libx264.
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO = path.resolve(__dirname, "../..");
const OUT = path.join(REPO, "site/demos");
const PORT = 4831;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A pointer drawn into the page, since screen captures don't show the real one
const POINTER = `
addEventListener("DOMContentLoaded", () => {
  const p = document.createElement("div");
  p.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 9-7 1.5L7.5 19z" fill="#181b3a" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  Object.assign(p.style, { position: "fixed", left: "-40px", top: "-40px", zIndex: 2147483647, pointerEvents: "none", transition: "transform .12s" });
  document.body.appendChild(p);
  addEventListener("mousemove", (e) => { p.style.left = e.clientX - 3 + "px"; p.style.top = e.clientY - 2 + "px"; }, true);
  addEventListener("mousedown", () => { p.style.transform = "scale(.82)"; }, true);
  addEventListener("mouseup", () => { p.style.transform = ""; }, true);
});`;

/** Starts a Hexle server on a fresh copy of the demo project. */
async function startStudio() {
  const demo = fs.mkdtempSync(path.join(os.tmpdir(), "hexle-demo-")) + "/search-service";
  execFileSync("bash", [path.join(__dirname, "setup-demo-project.sh"), REPO, demo], { stdio: "ignore" });
  const env = { ...process.env, PATH: `${demo}/bin:${process.env.PATH}`, HOME: `${demo}/home`, XDG_CONFIG_HOME: `${demo}/.xdg`, SHELL: "/bin/bash" };
  const server = spawn("node", [path.join(REPO, "dist/server/cli/index.js"), "open", "--no-open", "--port", String(PORT)], { cwd: demo, env, stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/api/config`)).ok) break; } catch {}
    await sleep(200);
  }
  return { stop: () => { server.kill(); fs.rmSync(path.dirname(demo), { recursive: true, force: true }); fs.rmSync(`${demo}-worktrees`, { recursive: true, force: true }); } };
}

/** Records one page with the CDP screencast and encodes it to mp4 plus a poster frame. */
async function record(browser, name, script, { slug = "cache-ttl", extras = false } = {}) {
  const studio = await startStudio();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(POINTER);
  // Snip runs open the agent sidebar and type a command that includes the run id.
  // Keep that sidebar collapsed so the demo stays on the reading-view card.
  if (name === "snip") {
    await ctx.addInitScript(() => {
      const hide = () => {
        const root = document.head || document.documentElement;
        if (!root || document.getElementById("demo-hide-terminals")) return;
        const style = document.createElement("style");
        style.id = "demo-hide-terminals";
        style.textContent = "aside.border-night-800, div[role=separator][aria-orientation=vertical]:has(+ aside.border-night-800) { display: none !important; }";
        root.appendChild(style);
      };
      hide();
      document.addEventListener("DOMContentLoaded", hide);
      // Running a snip focuses the editor and leaves reading view. Return at
      // once so the demo stays on the result card.
      let keepReading = false;
      const stay = () => {
        const btn = document.querySelector('[aria-label="Toggle reading view"]');
        if (!btn) return;
        const title = btn.getAttribute("title") || "";
        if (title.startsWith("Editing view")) keepReading = true;
        else if (keepReading && title.startsWith("Reading view")) btn.click();
      };
      const watch = () => {
        const root = document.documentElement;
        if (!root || root.dataset.demoStayReading) return;
        root.dataset.demoStayReading = "1";
        new MutationObserver(stay).observe(root, { subtree: true, attributes: true, attributeFilter: ["title"], childList: true });
        stay();
      };
      watch();
      document.addEventListener("DOMContentLoaded", watch);
    });
  }
  // Excalidraw loads its hand-drawn fonts from esm.sh; serve the copies in node_modules
  await ctx.route("https://esm.sh/**", (route) => {
    const rel = new URL(route.request().url()).pathname.split("/dist/prod/fonts/")[1];
    const file = rel && path.join(REPO, "node_modules/@excalidraw/excalidraw/dist/prod/fonts", decodeURIComponent(rel));
    return file && fs.existsSync(file) ? route.fulfill({ path: file }) : route.abort();
  });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  const frames = fs.mkdtempSync(path.join(os.tmpdir(), `frames-${name}-`));
  const list = [];
  const cdp = await ctx.newCDPSession(page);
  let recording = false;
  cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    if (recording) {
      const file = path.join(frames, `${String(list.length).padStart(5, "0")}.jpg`);
      fs.writeFileSync(file, Buffer.from(data, "base64"));
      list.push({ file, t: metadata.timestamp });
    }
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });

  const mouse = { x: 720, y: 450 };
  const moveTo = async (x, y) => { const steps = Math.max(8, Math.round(Math.hypot(x - mouse.x, y - mouse.y) / 18)); await page.mouse.move(x, y, { steps }); mouse.x = x; mouse.y = y; };
  const h = {
    page,
    sleep,
    moveTo,
    /** Glides the pointer to an element and clicks it. */
    async click(locator, { dx = 0.5, dy = 0.5, double = false } = {}) {
      await locator.waitFor({ state: "visible" });
      const b = await locator.boundingBox();
      await moveTo(b.x + b.width * dx, b.y + b.height * dy); await sleep(150);
      if (double) await page.mouse.dblclick(mouse.x, mouse.y); else await page.mouse.click(mouse.x, mouse.y);
      await sleep(250);
    },
    async type(text, delay = 32) { await page.keyboard.type(text, { delay }); },
    async drag(x1, y1, x2, y2) { await moveTo(x1, y1); await page.mouse.down(); await moveTo(x2, y2); await page.mouse.up(); await sleep(250); },
    /** Drag-selects a phrase in the jot editor so the Ask button can appear. */
    async selectPhrase(phrase) {
      const box = await page.evaluate((phrase) => {
        const root = document.querySelector(".cm-content");
        if (!root) return null;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let text = "";
        let node;
        while ((node = walker.nextNode())) {
          nodes.push({ node, start: text.length });
          text += node.textContent;
        }
        const at = text.indexOf(phrase);
        if (at < 0) return null;
        const locate = (offset) => {
          for (let i = nodes.length - 1; i >= 0; i--) {
            if (offset >= nodes[i].start) return { node: nodes[i].node, offset: offset - nodes[i].start };
          }
          return null;
        };
        const a = locate(at);
        const b = locate(at + phrase.length);
        if (!a || !b) return null;
        const r = document.createRange();
        r.setStart(a.node, Math.min(a.offset, a.node.textContent.length));
        r.setEnd(b.node, Math.min(b.offset, b.node.textContent.length));
        const rects = [...r.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
        if (!rects.length) return null;
        const first = rects[0], last = rects.at(-1);
        return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
      }, phrase);
      if (!box) throw new Error(`phrase not found: ${phrase}`);
      await h.drag(box.x1, box.y1, box.x2, box.y2);
    },
    async waitForText(text, timeout = 15000) {
      await page.waitForFunction((text) => document.body.innerText.includes(text), text, { timeout });
    },
    async waitForTextCount(text, count, timeout = 15000) {
      await page.waitForFunction(
        ({ text, count }) => (document.body.innerText.split(text).length - 1) >= count,
        { text, count },
        { timeout }
      );
    },
  };

  await page.goto(`${BASE}/?slug=${slug}`);
  await sleep(2500);
  await page.mouse.move(mouse.x, mouse.y);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  await sleep(300);
  recording = true;
  try { await script(h); } catch (err) {
    const shot = path.join(os.tmpdir(), `demo-${name}-failed.png`);
    await page.screenshot({ path: shot }).catch(() => {});
    await ctx.close(); studio.stop();
    throw new Error(`${name} demo failed (screenshot: ${shot}): ${err.message}`);
  }
  await sleep(600);
  recording = false;
  await cdp.send("Page.stopScreencast");
  await ctx.close();
  studio.stop();

  // Frames arrive only when the screen changes, so give each its real duration
  // The last frame has no successor timestamp; hold it so the final state stays on screen
  const lastHold = extras ? 3.5 : 0.8;
  const concat = list.map((f, i) => `file '${f.file}'\nduration ${((list[i + 1]?.t ?? f.t + lastHold) - f.t).toFixed(3)}`).join("\n") + `\nfile '${list.at(-1).file}'\n`;
  fs.writeFileSync(path.join(frames, "list.txt"), concat);
  const mp4 = path.join(OUT, `${name}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(frames, "list.txt"),
    "-vf", "scale=1920:-2:flags=lanczos,fps=30", "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", mp4]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", list.at(-1).file, "-vf", "scale=1920:-2:flags=lanczos", "-q:v", "4", path.join(OUT, `${name}.jpg`)]);
  if (extras) {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-vf", "scale=1280:-2:flags=lanczos", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "36", "-an", path.join(OUT, `${name}.webm`)]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-vf", "fps=8,scale=960:-2:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer", path.join(OUT, `${name}.gif`)]);
  }
  fs.rmSync(frames, { recursive: true, force: true });
  console.log(`${name}: ${(list.at(-1).t - list[0].t).toFixed(1)}s, ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB`);
}

const editor = (page) => page.locator(".cm-content").first();
const sidebar = (page, text) => page.locator("aside, nav[aria-label=Workspace]").getByText(text, { exact: true }).first();

const DEMOS = {
  /** Writing a new jot: equations render as you type, [[ links another jot. */
  async write({ page, click, type, sleep }) {
    await click(page.getByTitle("New jot"));
    await click(page.getByLabel("Title"));
    await type("Retry budget for the payments client");
    await click(editor(page), { dx: 0.3, dy: 0.2 });
    await type("When the payments API slows down, our retries pile up and make it worse. Cap them with a retry budget: retry only while retries stay under a ratio $r$ of requests.");
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
    await type("$$\n\\text{retries} \\le r \\cdot \\text{requests}\n$$");
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("End");
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
    await type("With $r = 0.1$, an outage adds at most 10% load. Same idea as ");
    await type("[[rate", 90); await sleep(900); await page.keyboard.press("Enter"); await sleep(400);
    await type(".");
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
    await type("- Start with r = 0.1\nAlert when the budget runs out");
    await sleep(700);
    await page.keyboard.press("Control+s"); await sleep(1800);
    await page.keyboard.press("Control+e"); await sleep(2500);
  },

  /** Drawing an Excalidraw diagram and inserting it into the jot. */
  async diagram({ page, click, type, sleep, drag, moveTo }) {
    await click(editor(page), { dx: 0.5, dy: 0.95 });
    await page.keyboard.press("Control+End"); await page.keyboard.press("Enter");
    await click(page.getByTitle("Draw an Excalidraw diagram"));
    await sleep(3500);
    await click(page.locator('input[placeholder^="diagram-name"]'));
    await type("cache-flow", 60);
    const tool = (n) => page.locator(`[data-testid="toolbar-${n}"]`).first();
    // Lay the shapes out across the middle of the canvas, clear of the side panel
    const c = await page.locator(".excalidraw").first().boundingBox();
    const w = 150, gap = (c.width - 300 - 3 * w) / 2, y = c.y + c.height * 0.45;
    const shapes = ["query", "cache", "index"].map((label, i) => [c.x + 260 + i * (w + gap), y, label]);
    for (const [x, y] of shapes) { await click(tool("rectangle")); await drag(x, y, x + w, y + 80); }
    for (const [x, y] of shapes.slice(0, 2)) { await click(tool("arrow")); await drag(x + w + 12, y + 40, x + w + gap - 12, y + 40); }
    // The text tool clicked inside a shape writes that shape's label
    for (const [x, y, label] of shapes) {
      await click(tool("text")); await moveTo(x + w / 2, y + 40); await page.mouse.click(x + w / 2, y + 40); await sleep(250);
      await type(label, 70);
      await moveTo(c.x + c.width / 2, c.y + c.height - 90); await page.mouse.click(c.x + c.width / 2, c.y + c.height - 90); await sleep(300);
    }
    await sleep(1200);
    await click(page.getByRole("button", { name: /Done & insert/ }));
    await sleep(2500);
    await page.mouse.wheel(0, 700); await sleep(3000);
  },

  /** Plan this, follow the plan's progress, then Apply it in its own worktree. */
  async plan({ page, click, sleep }) {
    await click(page.getByTitle("Turn this jot into an OpenSpec change (/hexle-plan)"));
    await sleep(2500);
    await click(sidebar(page, "Add a search result cache"));
    await sleep(1500);
    await click(page.getByText("tasks.md", { exact: true }).first());
    await sleep(2000);
    await click(page.getByRole("button", { name: /^Apply$/ }));
    await sleep(4000);
    await click(sidebar(page, "API authentication"));
    await sleep(3000);
  },

  /** Agent terminals: jump in with Ctrl+`, click a file path to peek, Mod+P to find a file. */
  async terminal({ page, click, type, sleep, moveTo }) {
    await click(editor(page), { dx: 0.4, dy: 0.3 });
    await page.keyboard.press("Control+`"); await sleep(600);
    await type("git grep -n TTL src\n", 70); await sleep(1200);
    // Find "src/search/cache.ts:7" in the terminal's rows and click it
    const pos = await page.evaluate(() => {
      for (const row of document.querySelectorAll(".xterm-rows > div")) {
        const text = row.textContent || "";
        const at = text.indexOf("src/search/cache.ts:7");
        if (at < 0) continue;
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        let seen = 0, node;
        while ((node = walker.nextNode())) {
          const len = node.textContent.length;
          if (seen + len > at + 4) { const r = document.createRange(); r.setStart(node, at + 4 - seen); r.setEnd(node, at + 5 - seen); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
          seen += len;
        }
      }
      return null;
    });
    if (!pos) throw new Error("file path not found in terminal");
    await moveTo(pos.x, pos.y); await sleep(500);
    await page.mouse.click(pos.x, pos.y); await sleep(2500);
    await page.keyboard.press("Escape"); await sleep(1000);
    await click(editor(page), { dx: 0.4, dy: 0.3 });
    await page.keyboard.press("Control+p"); await sleep(500);
    await type("bucket", 110); await sleep(700);
    await page.keyboard.press("Enter"); await sleep(2800);
    await page.keyboard.press("Escape"); await sleep(1200);
  },

  /** Highlight a passage, click Ask, then send a question in the agent sidebar. */
  async ask({ page, click, type, sleep, selectPhrase, waitForText }) {
    await sleep(1400);
    await selectPhrase("a 5 minute TTL keeps about 72% of hits fresh");
    await sleep(1400);
    await click(page.getByTitle("Ask your agent about this selection"));
    await waitForText("jots/cache-ttl.md");
    await sleep(1800);
    await type("Does this match CACHE_TTL_MS in src/search/cache.ts?", 36);
    await sleep(600);
    await page.keyboard.press("Enter");
    await waitForText("sets CACHE_TTL_MS");
    await sleep(3600);
  },

  /** Switch to reading view and run snips; the agent uses the jot and AGENTS.md. */
  async snip({ page, click, sleep, waitForText, moveTo }) {
    await sleep(1200);
    await click(page.getByLabel("Toggle reading view"));
    await sleep(1600);
    await click(page.getByLabel("Run this block").first());
    await page.waitForFunction(() => (document.querySelector('[aria-label="Toggle reading view"]')?.getAttribute("title") || "").startsWith("Editing view"));
    await waitForText("Ran successfully");
    await sleep(2800);
    await click(page.getByLabel("Run this block").nth(1));
    await page.waitForFunction(() => (document.querySelector('[aria-label="Toggle reading view"]')?.getAttribute("title") || "").startsWith("Editing view"));
    await waitForText("Line 3:");
    // Screencast only emits frames when the screen changes, so nudge the pointer
    await moveTo(640, 520);
    await sleep(4200);
  },
};

/** Takes the page's screenshots from the same demo project, as WebP. */
async function screenshots(browser) {
  const dir = path.join(REPO, "site/assets/screenshots");
  const studio = await startStudio();
  // A fresh browser profile per shot, so the saved layout doesn't carry over
  const open = async (slug) => { const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); const p = await ctx.newPage(); p.on("dialog", (d) => d.accept()); await p.goto(`${BASE}/?slug=${slug}`); await sleep(2500); return p; };
  const save = async (p, name) => {
    const png = path.join(os.tmpdir(), `${name}.png`);
    await p.screenshot({ path: png });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-vf", "scale=1600:-2:flags=lanczos", "-quality", "86", path.join(dir, `${name}.webp`)]);
    fs.rmSync(png); await p.context().close(); console.log("screenshot", name);
  };
  try {
    let p = await open("jot-workflow");
    await p.getByTitle(/^Attach to/).click(); await sleep(2500);
    await save(p, "studio");

    p = await open("api-rate-limiter");
    await sidebar(p, "Archived 1").click().catch(() => {}); await sleep(400);
    await p.locator(".cm-scroller").first().hover(); await p.mouse.wheel(0, 2000); await sleep(800);
    await save(p, "plan-tracking");

    p = await open("api-rate-limiter");
    await sidebar(p, "API authentication").click(); await sleep(1500);
    await save(p, "spec-shaped-by");

    p = await open("offline-sync");
    await p.getByLabel("Toggle reading view").click(); await sleep(1000);
    await save(p, "jot-links");

    p = await open("offline-sync");
    await editor(p).click(); await p.keyboard.press("Control+End");
    await p.keyboard.type("\nNext: sketch the conflict UI."); await sleep(2000);
    await p.click('[aria-label$="not snapshotted"], [aria-label="Everything is snapshotted"]'); await sleep(1200);
    await save(p, "snapshots");
  } finally { studio.stop(); }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  if (process.argv[2] === "--screenshots") {
    const browser = await chromium.launch();
    try { await screenshots(browser); } finally { await browser.close(); }
    return;
  }
  const names = process.argv[2] ? process.argv[2].split(",") : Object.keys(DEMOS);
  const SLUGS = { ask: "cache-ttl", snip: "cache-freshness" };
  const browser = await chromium.launch();
  try {
    for (const n of names) {
      await record(browser, n, DEMOS[n], { slug: SLUGS[n] ?? "cache-ttl", extras: n === "ask" || n === "snip" });
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
