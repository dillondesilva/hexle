<p align="center"><img src="docs/brand/hexle-logo-horizontal.png" alt="Hexle" width="320"></p>

# Hexle

**Not an IDE. Not an agent window. Jot notes about your project, and build it from them.**

<p align="center"><img src="site/assets/centre-of-the-screen.svg" width="820" alt="An IDE puts code at the centre of the screen, an agent window puts a chat there, and Hexle puts your writing there with the agent in a sidebar"></p>

Hexle is a notepad for your codebase. You write out ideas in a focused studio, with diagrams and maths, right next to your code. Most notes stay notes, like how something works, an idea you're unsure of or the maths behind a decision. When one is ready, your agent turns it into a plan, then a pull request.

> If you're thinking without writing, you only think you're thinking.
> — Leslie Lamport

![Hexle: jots and diagrams on the left, the jot in the centre, agent terminals on the right](docs/screenshots/20-terminal-tabs.png)

## Why Hexle

We're working with agents now, and that isn't going to reverse. What's missing are tools built for working this way.

Prompting an agent in a chat window is fast, and for small changes it's enough. But a chat box is a poor place to explain an idea with technical precision: a sketch of the architecture, the maths behind a decision, what we suspect and what we'll try. IDEs don't fit either, even with a markdown plugin. They put code at the centre of the screen, and when an agent writes most of the code, it doesn't need to be the first thing you look at.

AI can't do your thinking for you if you decide not to let it. That makes the design of our tools matter. They should help us do careful, high-quality work at the speed agents make possible, rather than reward us for firing off prompts.

So Hexle puts your writing at the centre of the screen and your agent in a sidebar. Write as much as you like, and act only on what's ready:

- **Write a jot.** A few paragraphs of prose, with Excalidraw diagrams, KaTeX equations and images. Jots are plain markdown files in `jots/`. They start private, and the ones you make public are committed to your repo with your code.
- **Review it.** A jot takes a couple of minutes to read, so teammates and your agent can pick holes in it and agree on a direction before anyone writes code.
- **Plan it.** **Plan this →** turns the jot into an [OpenSpec](https://github.com/Fission-AI/OpenSpec) plan.
- **Build it.** **Apply** has your agent (Claude Code, OpenCode or Cursor) build the plan in its own git worktree and open a pull request.

Not every jot gets this far, and it doesn't need to. The agent terminals sit beside the editor for research and small changes, and `/hexle-spike` tries an idea in a throwaway worktree. The work you mean to ship starts as a jot.

| | Chat box | Jot in Hexle |
|---|---|---|
| What you write | Short messages | Paragraphs, diagrams, equations and images |
| Where it lives | In a chat session | A markdown file in your repo, next to the code |
| Who reviews it | Usually just you, once there's a diff | You, your team and your agent, before any code is written |
| Context for the agent | What you paste into the conversation | The jot, its diagrams and the jots it links to |
| What comes out | Code, usually straight away | A plan you can read, then a pull request on its own branch |

## The studio

The first time you open Hexle, a short tour explains the studio, writing a jot, and turning a ready jot into a plan and a pull request. **Skip** dismisses it. **Start writing** opens a blank jot. Either way it does not show again. That choice is saved for you in `~/.config/hexle/config.json`, not in the project.

The studio has three panes:

| Pane | What's there |
|------|--------------|
| **Left sidebar** | Search, **Jots** (word count, diagrams, where their plans are), **Diagrams** (thumbnails of `jots/diagrams/`; drag one into the jot, or click one to edit it), **Plans** (OpenSpec changes with status and task progress, archived ones folded away), **Specs** |
| **Centre** | The open jot or OpenSpec change as a full page (edit or reading view). Changes show proposal, design, tasks and spec deltas, **read-only unless you unlock them** |
| **Right sidebar** | **Agent terminals**: tabs of real shells, one per agent session, so you can run several side by side. Hidden tabs (and a closed sidebar) keep running |

Keyboard shortcuts (`Mod` is ⌘ on macOS, Ctrl elsewhere; the `Ctrl` ones are Ctrl on macOS too, so they never clash with your browser's tab shortcuts or take a key your agent uses):

| Shortcut | Action |
|----------|--------|
| ``Ctrl+` `` | Jump between the document and the agent terminal (back to where your cursor was) |
| `Ctrl+Shift+[` / `Ctrl+Shift+]` | Previous / next: terminal tab when you're in a terminal, jot when you're in the document |
| `Ctrl+Shift+1…9` | Jump to terminal tab 1–9 |
| ``Ctrl+Shift+` `` | New terminal tab |
| `Mod+Shift+\` | Show or hide the agent terminals |
| `Mod+\` | Toggle the left sidebar |
| `Mod+E` | Switch between editing and reading view |
| `Mod+P` | Find a file in the project and peek at it, read-only (Esc goes back). `Ctrl+P` stays your shell's in a terminal; on macOS it's `⌘P` everywhere |
| `Mod+B` / `Mod+I` | Bold / italic: wraps the selection (or the word at the cursor) in `**` / `*`, or unwraps it if it's already styled |
| `Mod+Shift+A` | Comment on the highlighted passage with your default agent. Works in vim visual mode too |
| `Space` then `c` | With vim keys on: comment on the visual selection (`v`) |
| `[[` | Link another jot (autocomplete) |
| `Esc` / `i` | With vim keys on (**Settings → Vim keys**): normal mode / insert mode in the jot editor |
| `Mod+S` | Create a new jot (existing jots and plan files autosave) |

Panel sizes and open/closed state are remembered per browser. Reloading keeps the jot you were viewing. Files changed on disk (by Claude, OpenSpec or your editor) refresh live. If the same jot changed in another tab, Hexle asks before overwriting. On a narrow screen the sidebar closes after you pick a jot.

### Writing

The editor is plain markdown with live previews: images and Excalidraw diagrams show underneath the line that embeds them while you type, with an **Edit diagram** button. **Equations render as you write**, as in Obsidian: inline `$…$` and `$$…$$` blocks show the rendered equation, and clicking one (or moving the cursor into it) shows the LaTeX to edit, with the rendered equation just below. Prices such as `$5 and $10` stay as text. **Tables show as tables** while you write: a markdown table is drawn as a grid when the cursor is outside it, and clicking it (or moving the cursor into it) shows the pipe source to edit. Alignment rows, inline formatting in cells and escaped pipes are kept. A wide table scrolls sideways. A malformed table stays as plain text. The jot on disk is still markdown. Equations also render in reading view, plans and notebooks, where fenced code is syntax-highlighted. When a code block or `$$` block ends the jot, pressing **↓** on its closing line or clicking below it starts a new line after it. With vim keys, `j` or `G` does the same from the last line of a snip. Long titles wrap. Existing jots autosave about a second after you stop typing, and again if you reload or leave the page. An unsaved new draft is kept across a reload. Undo and redo stay available after you switch to reading view and back.

**Snips.** A fenced block with a language tag such as `python` or `ts` shows as a card with the language on the left and a play button on the right, in write view and reading view. A long card keeps a max height and scrolls. Unlabelled fences, and fences tagged `math`, `mermaid` or `excalidraw`, stay as ordinary code. In write view the card appears once the fence is closed and the cursor is outside it. Click the card, or move onto it with **↑** or **↓**, to edit the code inside the box. A long box shows the lines around the cursor; **j**, **k** and the arrow keys move through the rest and out the other side. With vim keys, `j`, `k` and `G` leave the box the same way, and `G` on a snip that ends the jot lands on a new line after it. The fence markers stay hidden while you type there. An unfinished fence, or a fence whose closer is only partly written, stays as markdown so the rest of the jot is not folded away. Press play to save the jot if needed, then ask your agent to execute that block in this project (`/hexle-snip`). While it runs, that block shows a pause button, which stops the Snip tab and lets you run again. Hexle does not pick an interpreter or package manager: the agent reads the jot around the snip and files such as `AGENTS.md` or `CLAUDE.md`, works out how this project runs code, and writes a result. Errors that belong to that snip, suggestions and unintended consequences show on the block. If the result names a line, that line is highlighted. An **×** on the result dismisses it. The jot itself is not edited. If no agent CLI is installed, play says an agent is required.

**Highlight to chat.** Select a passage in a jot (editing or reading view) and click **Ask**, or press **`Mod+Shift+A`**. With vim keys on, select with `v` and press **Space** then **`c`**. While a passage is selected, the top bar shows the shortcut: **⌘⇧A to comment** on macOS, **Ctrl+Shift+A to comment** elsewhere, or **␣c to comment** in vim visual mode. A small comment thread opens on the highlight and uses the agent chosen in Settings. Type a question or a request and press **Enter**. The agent replies in the thread. If it proposes a replacement, **Apply** writes it into the jot and **Dismiss** leaves the jot as it is. Claude Code and OpenCode run with tools off. Cursor runs in ask mode, which can read the project but cannot edit it. Apply writes only the highlighted passage. If that passage changed, or reading view cannot tell which copy you selected, Apply stays off. If that agent isn't installed, the chat says so and points you to Settings.

![A comment chat on a highlighted passage, with a suggested edit ready to apply](docs/screenshots/23-highlight-chat.png)

**Vim keys.** Turn them on in **Settings → Vim keys**, or with `hexle config vim on`. This is a simple take on vim for the jot editor, not full vim. The editor starts in normal mode with a block cursor, and the status bar at the bottom right shows **NORMAL**, **INSERT** or **VISUAL**. Press `i`, `a`, `I`, `A`, `o` or `O` to type and **Esc** (or `Ctrl+[`) to go back to normal mode. Normal mode has the motions `h` `j` `k` `l`, `w` `b` `e`, `0` `^` `$`, `gg` `G`, counts such as `3j`, the operators `d`, `c` and `y` with a motion or doubled (`dw`, `cw`, `dd`, `yy`), and `x` `X` `s` `S` `D` `C` `Y` `p` `P` `r` `J` `~`, `u` to undo and `Ctrl+R` to redo. `v` starts visual mode: move to select, then `d`, `c` or `y`. In visual mode, **Space** is the leader: **Space** then **`c`** opens a comment on the selection. `Mod+Shift+A` does the same. `Mod` shortcuts such as `Mod+S` and `Mod+B` still work in every mode. The setting is saved for you, not in the project.

**Diagrams autosave too.** While you draw, Hexle saves the diagram a moment after each change (the dialog shows *Saving… / Saved*), so closing the window or the app doesn't lose your work. A local backup is kept as well; if a save ever fails, the next time you open the diagram it offers to restore it.

![The diagram editor showing Saved](docs/screenshots/14-diagram-autosave.png)

![Equations rendered while editing](docs/screenshots/16-equation-preview.png)

![Markdown tables drawn while editing](docs/screenshots/24-table-preview.png)

![A diagram preview while editing, with a long title wrapping](docs/screenshots/12-editor-preview.png)

### Keeping your jots safe

Jots are plain markdown files in your project's `jots/` folder, so they're never locked inside Hexle. On top of that:

- **Safe saves.** Hexle writes each file to a temporary copy and swaps it in, so a crash mid-save can't leave a half-written jot.
- **Trash.** Deleting a jot moves it to `jots/.trash/` instead of removing it.
- **Snapshots.** The snapshot button in the top bar (a dot means there are changes) commits `jots/` and `openspec/` to your project's git repository, and nothing else: code changes you're in the middle of, staged or not, are left alone, and so are [private jots](#private-and-public-jots). Add an optional note, or choose **Snapshot & push** when the repository has a remote. If the project isn't a git repo yet, the button offers to set one up.
- **History.** The history button on a jot lists its snapshots. Open one to read it and **Restore this version**. Your current version is snapshotted first, so a restore can be undone.

### Private and public jots

**Jots are private by default.** A private jot stays on your computer and out of source control: snapshots skip it, and so does `git add`, because Hexle keeps a managed block in `jots/.gitignore` that ignores every jot except the public ones. That holds for jots an agent or your editor creates too, since a jot with no `visibility` in its frontmatter is private.

To put a jot in the repository, click **Private** in the jot's header and choose **Make public** (or run `hexle publish <slug>`). The jot's frontmatter gets `visibility: public` and the next snapshot commits it. Until then you can still make it private again (`hexle unpublish <slug>`). **Once a public jot is committed, it stays public:** it's in the repository's history, so Hexle won't make it private again.

- **Diagrams and images follow their jots.** One embedded in a public jot is committed with it. One only private jots use stays private too.
- **Private jots show a lock** in the sidebar, and `hexle list` says which jots are private.
- **Existing projects.** Jots written before jot had private jots have no `visibility`, so they're private. If git already tracks some of them, the snapshot dialog lists them with ⊘ and the next snapshot takes them out of git (the files stay on disk). Make a jot public first if you want it to stay in the repository. They're still in the commits made before, though.
- **Plans.** Applying a plan copies its source jot into the plan's worktree for the agent, with `jots/.gitignore`, and `/hexle-apply` commits the source jot only if it's public.

![The snapshot button](docs/screenshots/17-snapshots.png)

### Linking jots

Type `[[` in a jot to link another jot: pick one from the list and Hexle writes `[[slug]]`. `[[slug|label]]` shows your own text, and a title works too (`[[API rate limiter]]`). In reading view links open the jot, and links to jots that don't exist yet show dashed. The foot of each jot lists what it **links to** and what it's **referenced by**.

Links are between jots only: plans are tracked separately (below). `/hexle-attach` follows a jot's links one level deep, so Claude gets the jots it builds on.

![A jot linking two others, with one link to a jot that doesn't exist yet](docs/screenshots/10-jot-links.png)

### Jot → plan

Click **Plan this →** on a jot. Hexle runs `/hexle-plan <slug>` in the terminal, and Claude follows OpenSpec's propose workflow with the jot and its diagrams as context. The new change records `> Source jot: jots/<slug>.md`, the jot's frontmatter gains `plans: [<change>]`, and each links to the other: the jot lists its plans at the foot of the page, and the plan shows *From <jot>* above its files. You can also create an empty change with the **+** next to *Plans*.

**Tracking.** Each plan has a status worked out from its files, so it follows the work as Claude applies it:

| Status | Meaning |
|--------|---------|
| **Proposed** | No tasks ticked yet |
| **In progress** | Some tasks done (shown as `3/8`) |
| **Done** | Every task ticked, ready to archive |
| **Shipped** | Archived by OpenSpec (`changes/archive/<date>-<name>`) |

The status shows next to the plan in the sidebar, at the top of the plan, on the jot it came from (in the sidebar and at the foot of the page) and in `hexle list`. Archived plans stay linked to their jot, with the date they shipped.

![A jot with one plan in progress and one shipped](docs/screenshots/11-plan-tracking.png)

**From jot to spec.** Specs (`openspec/specs/`) describe how the system works now; plans are the changes that get it there, and OpenSpec merges a plan's spec edits into the specs when it's archived. Hexle shows the whole chain: each plan at the foot of a jot names the spec it changes, and each spec shows **Shaped by**, listing the plans that changed it and the jots they came from.

![A spec showing the plan and jot that shaped it](docs/screenshots/18-spec-shaped-by.png)

**Apply builds the plan on its own branch.** Hexle creates a git worktree for the change at `../<repo>-worktrees/<change>` on branch `hexle/<change>`, opens a terminal tab named after it, and starts your agent there: Claude Code, OpenCode or Cursor, whichever is set in Settings. The `/hexle-apply` skill has the agent build the tasks, tick them, run the project's tests and checks, commit, push and open a pull request (with `gh`, if it's signed in). Because each plan has its own folder, several agents can build different plans at once without touching each other or your checkout. The plan shows **Building** and live task progress from its worktree; click it to jump back to that tab. Once the pull request is merged and pulled, **Archive** removes the worktree (keeping the branch) and archives the change.

![Apply builds a plan in its own worktree](docs/screenshots/22-apply-worktree.png)

**Plans are records.** A plan captures what was decided, so it opens read-only. The agent ticks tasks as it goes. To fix a typo or tick a task by hand, click the lock to unlock it (autosave is on while unlocked). Archived plans can't be edited at all. For a change of direction, write a new jot and plan that instead; ask your agent to draft it from the plan.

![An OpenSpec change open in the centre pane](docs/screenshots/04-plan-tasks.png)

### Peeking at code

Hexle is for writing, but sometimes you want to look at what an agent wrote without leaving it. Press **`Mod+P`** to find any file in the project by name (fuzzy, so `trmod` finds `notebooks/train_model.ipynb`). The file opens over the document as a read-only **peek** with syntax highlighting and `Mod+F` search. **Esc** puts it away and returns you to your jot.

- **Click a file path in a terminal** (`src/app.py`, `src/app.py:42`, or the `file://` links Claude Code prints) to peek at it in Hexle, at that line, instead of handing it to another app.
- **Jupyter notebooks** show as cells: markdown rendered, code highlighted, and their saved outputs (text, tables, images, errors). Nothing is run.
- The list follows `.gitignore`. Only files in the project and its plans' worktrees can be opened.

### Agent terminals

The right sidebar holds your agent terminals. They're the place for research and quick experiments: ask how something works, try an idea, run the tests. Each tab is its own shell in the project, so you can run several agent sessions at once, for example one planning a jot while another applies a plan.

- **+** opens a plain shell. The **✦** button opens a new tab and starts your agent in it (whichever is chosen in Settings: Claude Code, OpenCode or Cursor).
- A tab is named after what's running in it (`claude`, `opencode`, `agent`…), with an amber dot while a program runs and green at the prompt.
- **Attach**, **Plan this →** and **Archive** run in the tab you're looking at (**Apply** opens its own tab in the plan's worktree). The play button on a snip opens a tab labelled **Snip** and leaves the jot in focus. If it's at a shell prompt, Hexle starts the agent with the command; if an agent is already running there, jot types the command into it.
- Closing a tab ends its shell. Hiding the sidebar doesn't: everything keeps running.
- **Spike an idea in its own worktree.** Ask the agent in any tab to `/hexle-spike <idea>` ("does a heap make the scheduler faster?"). It makes a throwaway worktree on a local `spike/<name>` branch, starting from your checkout as it is now (uncommitted changes included), and runs the experiment there, so your checkout isn't touched while it works. If the idea works, the change comes back to your checkout as **uncommitted changes** for you to review. If it doesn't, nothing does. Either way the worktree and branch are removed, and a patch and a short report of what was tried and what happened are kept in `.git/hexle-spike/`, out of the repository. Scratch scripts and benchmarks stay in the spike. `git apply -R .git/hexle-spike/<name>.patch` undoes an applied spike, `/hexle-spike list` shows past spikes, and `/hexle-spike clean` removes leftover spike worktrees. Nothing is committed to your branch, pushed or opened as a pull request.
- **Shells survive a dropped connection.** If the terminal's connection drops (say your laptop slept), the shell and any agent in it keep running, and the tab reconnects by itself and catches up on the output it missed. Anything you type meanwhile is sent once it's back.

### AI agent: Claude Code, OpenCode (incl. OpenRouter) or Cursor

Hexle works with [Claude Code](https://claude.com/claude-code), [OpenCode](https://opencode.ai) or [Cursor's CLI agent](https://cursor.com/cli) (`agent`). Pick one in **Settings → AI agent**, or with `hexle config agent auto|claude|opencode|cursor`. **Auto** (the default) uses the first one installed, in that order. The agent is used by the terminal's **✦** button, highlight-to-chat, and the **Attach**, **Plan this →**, **Apply** and snip play buttons. Terminal actions start `claude`, `opencode` or `agent` in the terminal. Highlight-to-chat runs the same CLI in print mode and shows the reply in the comment chat.

**OpenCode / OpenRouter:** `npm i -g opencode-ai`, then `opencode auth login` to connect a model provider. To run models through [OpenRouter](https://openrouter.ai), choose OpenRouter in `opencode auth login` (or set `OPENROUTER_API_KEY`) and set the model in **Settings → OpenCode model**, or with `hexle config opencode-model openrouter/anthropic/claude-sonnet-4.5`. OpenCode reads the same `.claude/skills/`, so `/hexle-attach`, `/hexle-plan`, `/hexle-apply`, `/hexle-spike` and `/hexle-snip` work there too.

**Cursor:** install the CLI with `curl https://cursor.com/install -fsS | bash` and sign in with `agent login` (older installs named it `cursor-agent`; Hexle finds either). Pick a model in **Settings → Cursor model** or with `hexle config cursor-model sonnet-4.5`; leave it empty for Cursor's default.

Each agent keeps its own model setting, so switching agents never hands one agent another's model id.

![Choosing the AI agent and its model in Settings](docs/screenshots/19-cursor-agent.png)

## What `hexle init` sets up

`hexle init` creates one `jots/` workspace at your project root. It won't create a second one in a nested folder.

| Path | Contents |
|------|----------|
| `jots/` | Your jots: markdown with YAML frontmatter |
| `jots/diagrams/` | Excalidraw sources (`.excalidraw`) and their `.svg` renders |
| `jots/assets/` | Images you paste, drop or upload |
| `jots/config.json` | Project settings: `port`, `planner`, `agent` and the agent models |
| `jots/.gitignore` | Keeps private jots (the default) out of git. jot rewrites its managed block when you make a jot public |
| `.claude/skills/hexle-attach/`, `hexle-plan/`, `hexle-apply/`, `hexle-spike/`, `hexle-snip/` | The agent skills: attach a jot as context, turn it into an OpenSpec change, build a change and open a pull request, spike an idea in a throwaway worktree, run a snip from a jot |
| `openspec/` | Set up with `openspec init` if you accept the prompt (or pass `--openspec`; skip it with `--no-openspec`) |

## Desktop app

Hexle also ships as a desktop app for macOS, Windows and Linux, built with Electron. It's the same studio in its own window, with no terminal or Node install needed. Download it from [GitHub Releases](https://github.com/dillondesilva/hexle/releases):

| Platform | File |
|----------|------|
| macOS (Apple Silicon / Intel) | `Hexle-<version>-mac-arm64.dmg` / `Hexle-<version>-mac-x64.dmg` |
| Windows *(experimental)* | `Hexle-<version>-win-x64.exe` |
| Linux | `Hexle-<version>-linux-x86_64.AppImage` or `Hexle-<version>-linux-amd64.deb` |

- **Start screen.** When you open the app, it asks whether to start a **New project** (⇧⌘N / Ctrl+Shift+N: choose or create its folder, and Hexle sets it up, with OpenSpec too if you like) or **Open project** (⌘O / Ctrl+O), and lists your recent projects. The list scrolls when it is taller than the window. Opening a folder with no `jots/` yet offers to set it up. Each project opens in its own window.
- **OpenSpec is bundled.** The terminal gets an `openspec` command even if you never installed it. Your own agent CLI, `git` and a globally installed `openspec` are picked up from your shell's `PATH`.

![The start screen: new project or open one](docs/screenshots/21-start-screen.png)

The builds aren't code-signed or notarized yet:

- **macOS:** after dragging Hexle to Applications, run `xattr -dr com.apple.quarantine /Applications/Hexle.app` once. Or open Hexle, then go to **System Settings → Privacy & Security** and click **Open Anyway**. (Right-click → Open no longer skips this check on macOS 15 and later.)
- **Windows:** in SmartScreen, choose **More info → Run anyway**. The terminal uses PowerShell.

### Building the desktop app

```bash
npm install
npm run desktop          # build and run it from source
npm run dist:desktop     # package installers for this OS into release/
```

Releases are built by [`.github/workflows/release.yml`](.github/workflows/release.yml). Push a version tag and the workflow builds every platform and publishes the installers to a GitHub release:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

Running the workflow by hand (**Actions → Release desktop app → Run workflow**) builds the installers as downloadable artifacts. Fill in the tag field to publish a release as well.

## Coming from jot?

Hexle is the new name for jot. Your projects keep working as they are: jots still live in `jots/` and nothing in them changes. What's new:

| Was | Now |
|-----|-----|
| `jot` command, `npm i -g jot-cli` | `hexle` command, `npm i -g hexle-cli` |
| `/jot-attach`, `/jot-plan`, `/jot-apply` | `/hexle-attach`, `/hexle-plan`, `/hexle-apply` (the old skill files are replaced the next time you open the project) |
| `jot/<change>` plan branches | `hexle/<change>` (worktrees already on a `jot/` branch are still picked up) |
| `~/.config/jot/config.json` | `~/.config/hexle/config.json` (read from the old place until you change a setting) |
| Jot desktop app | Hexle desktop app (your recent projects carry over) |

## Brand

The studio follows the Hexle brand guidelines: the hexagon mark (in [`docs/brand/`](docs/brand/)), **Space Grotesk** for headings and **Source Sans 3** for text, and this palette:

| | Colour | Used for |
|-|--------|----------|
| Purple | `#9546F9` | Primary actions, links, progress, the terminal cursor |
| Light purple | `#9C6DFF` | Accents and the brand gradient |
| Blue | `#8490FF` | Top of the brand gradient |
| Navy | `#363D7C` | Secondary text; the neutrals are tinted towards it |
| Black / White | `#000000` / `#FFFFFF` | |

In code they're Tailwind scales in [`tailwind.config.ts`](tailwind.config.ts) (`hexle-*`, `ink-*` and `night-*` for the terminal), and [`src/shared/brand.ts`](src/shared/brand.ts) holds the name, colours and mark for the desktop app's own pages.

## Installation

### Prerequisites

- **Node.js 20+** and **npm** (**22.20+** for the bundled OpenSpec CLI)
- **Native build tools** (only needed if `node-pty` compiles from source on your platform):
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`)
  - **Linux (Debian/Ubuntu):** `sudo apt install build-essential python3`
- **An AI agent** *(optional)*: the **Claude Code CLI (`claude`)**, signed in, **OpenCode** (`npm i -g opencode-ai`, then `opencode auth login`; works with OpenRouter), or **Cursor's CLI agent** (`agent`, signed in with `agent login`). Used by the agent terminals, `/hexle-attach`, `/hexle-plan`, `/hexle-apply`, `/hexle-spike` and `/hexle-snip`

[OpenSpec](https://github.com/Fission-AI/OpenSpec) (`@fission-ai/openspec`) is installed alongside Hexle as a dependency. Hexle uses an `openspec` already on your `PATH` if there is one, otherwise the bundled copy, and adds it to the terminal's `PATH`.

### Install globally from source

Clone the repository, build the CLI and web UI, and install the `hexle` command globally:

```bash
git clone https://github.com/dillondesilva/jot.git
cd jot
npm install
npm run build
npm install -g .
```

> **Developing locally?** Use `npm link` instead of `npm install -g .` so changes you rebuild with `npm run build` take effect immediately in your global `hexle` command.
>
> **Permission error (`EACCES`) on global install?** If your npm global prefix points to a system directory, use a Node version manager (`nvm`/`fnm`) or install into a user prefix on your `PATH` (for example `npm install -g --prefix ~/.local .` with `~/.local/bin` in `PATH`).

### Verify installation

```bash
hexle --version
hexle --help
```

### Uninstall

```bash
npm uninstall -g hexle-cli
```

## Usage

Run `hexle` from inside any project directory:

```bash
cd /path/to/your-project

# 1. Initialize jots/, the Claude Code skills and (optionally) OpenSpec
hexle init
hexle init --openspec      # set up OpenSpec without asking

# 2. Open the studio on a new jot
hexle new
hexle new "API rate limiter"

# 3. Open existing jots, or list them with their visibility and their plans' status
hexle open
hexle list

# Jots are private (kept out of git) until you make them public
hexle publish api-rate-limiter     # the next snapshot commits it
hexle unpublish api-rate-limiter   # only until it has been committed

# 4. View or update settings
hexle config
hexle config port 4800
hexle config planner none  # hide plans (or: openspec)
hexle config agent cursor    # AI agent: auto, claude, opencode or cursor
hexle config opencode-model openrouter/anthropic/claude-sonnet-4.5  # OpenCode via OpenRouter
hexle config cursor-model sonnet-4.5   # or "default" to clear
hexle config vim on    # vim keys in the jot editor (or: off)
```

## Development

```bash
npm run dev       # API/PTY server on 4722 + Vite UI with hot reload on 4721
npm run typecheck # Typecheck the UI and the CLI/server
npm test          # Highlight-to-chat and first-run onboarding checks
npm run build     # Build dist/ui and dist/server
```

### Website

[`site/`](site/) is Hexle's website: two static pages (`site/index.html` and `site/docs.html`, sharing `site/assets/site.css`) with no build step, so any static host can serve the folder as it is. The [Website workflow](.github/workflows/pages.yml) publishes it to GitHub Pages whenever `site/` changes on `main` (it needs **Settings → Pages → Source** set to **GitHub Actions**). It publishes the pages and their media, not `site/scripts/`. The demo videos live in `site/demos/` and the screenshots in `site/assets/screenshots/`. Both are recorded from a real studio running a sample project, and you can make them again after a UI change:

```bash
npm run build
node site/scripts/record-demos.cjs                 # all four videos, or name some: write,diagram,plan,terminal
node site/scripts/record-demos.cjs --screenshots   # the page's screenshots
```

This needs `ffmpeg` with libx264 and Playwright's Chromium. The agents in the demos are silent stand-ins, so the videos show Hexle starting them, not their output.

If you're an agent working on Hexle itself, read [AGENTS.md](AGENTS.md) first.

## Licence

Hexle is released under the [MIT licence](LICENSE).
