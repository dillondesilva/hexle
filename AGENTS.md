# AGENTS.md

Notes for coding agents working on Hexle (formerly jot). Read this before you change anything, and keep it current when you change how the project works.

## What Hexle is

Hexle is a notepad for your codebase. You jot notes about your project and build it from them. You write a note (a **jot**) in markdown, with diagrams, equations and images, and it lives in the project's git repo. Jots are private until you make them public, and public ones are committed with your code. A jot becomes an OpenSpec plan, and an agent builds the plan in its own worktree and opens a pull request. Agent terminals sit beside the editor for research, and `/hexle-spike` runs quick experiments in a throwaway worktree on a local `spike/<name>` branch (not `hexle/`, so it never shows up as a plan) and brings a change that works back as uncommitted changes.

The writing is the product. Highlight a passage and ask the default agent in the terminal; Hexle saves the jot and prefills the prompt, and the agent edits the file itself. Don't bring back the old `@jotai` inline writer or an in-editor comment thread. Other AI work happens in the agent terminals and through the `/hexle-*` skills. The editor belongs to the person writing.

## Layout

| Path | What lives there |
|------|------------------|
| `src/cli/` | The `hexle` command (commander): `init`, `new`, `open`, `list`, `config`, `publish`, `unpublish` |
| `src/core/` | Node-only logic shared by the CLI, server and desktop app: project discovery, config, storage of jots, OpenSpec, git snapshots, worktrees, skill templates, snip runs, safe file writes |
| `src/server/` | Express API and WebSocket server: REST routes (`index.ts`), PTY terminals (`pty.ts`), agent detection (`agents.ts`), file watcher (`watcher.ts`) |
| `src/desktop/` | Electron main process: start screen, recent projects, one window (and server) per project |
| `src/shared/` | Types and pure helpers used by both server and UI. No Node or DOM APIs |
| `src/ui/` | React + Vite studio. CodeMirror 6 editor in `components/MarkdownEditor.tsx` (live image, equation, table and fenced-code styling), highlight-to-ask handoff into the agent terminal, API client in `lib/api.ts`. Snip cards with **Run** stay in reading view (`SnipBlock.tsx`) |
| `jots/` | Hexle's own jots: a sample jot and diagram. Dogfood these |
| `.claude/skills/hexle-attach/` | A copy of the skill Hexle installs into projects (see "Skills" below) |
| `docs/screenshots/` | Images used by the README |
| `site/` | The static website: `index.html`, demo videos in `demos/`, and `scripts/` that record them (see the README's "Website" section) |

## Commands

```bash
npm install          # also runs scripts/fix-node-pty.cjs
npm run dev          # API/PTY server on 4722 + Vite UI on 4721
npm run typecheck    # UI and server tsconfigs; must pass before you commit
npm run build        # dist/ui and dist/server
npm run desktop      # build and run the Electron app
```

`npm test` runs the Node tests (`node --import tsx --test`), including the agent-ask prompt and first-run onboarding. Also verify with `npm run typecheck`, `npm run build`, and a real run: start `node dist/server/cli/index.js open --no-open --port <port>` in a scratch project (`hexle init --no-openspec` first), then drive it with Playwright (Chromium is usually pre-installed). Report what you actually checked.

## Code conventions

- **TypeScript, strict**, with `noUnusedLocals` and `noUnusedParameters`. When you remove a feature, also remove the exports, CSS, API client methods and routes it leaves unused.
- **Two tsconfigs.** `tsconfig.json` covers the UI and `src/shared` (bundler resolution, `@/*` → `src/ui/*`, `@shared/*` → `src/shared/*`). `tsconfig.server.json` covers `cli`, `core`, `server`, `shared` and `desktop` with NodeNext. Server-side imports need explicit `.js` extensions (`"../core/storage.js"`).
- **Dependencies.** Anything the server or desktop app loads at runtime goes in `dependencies`. Everything bundled by Vite (React, CodeMirror, Excalidraw, xterm, KaTeX) stays in `devDependencies`, so installs and installers stay small.
- **UI.** Tailwind with the Hexle palette (`hexle-*` purples, `ink-*` neutrals tinted towards navy, `night-*` for the terminal; see `tailwind.config.ts`) and small Radix-based primitives in `src/ui/components/ui/`. Space Grotesk (`font-display`) for headings, Source Sans 3 for text. Icons from `lucide-react`. The look is quiet: lots of whitespace, small grey labels, brand purple for accents. Match it, and don't reach for Tailwind's stock `stone`, `amber` or `zinc`. The name, colours and hexagon mark live in `src/shared/brand.ts` and `docs/brand/`.
- **Comments** explain why, in one short line, in plain words. Give each exported function a one-line `/** … */` doc.
- **Keyboard shortcuts.** `Mod` is ⌘ on macOS and Ctrl elsewhere. Terminal and tab shortcuts use `Ctrl` on every platform so they don't collide with browser tabs or keys the agent uses. Add each new shortcut to the README table.

## Safety rules (don't loosen these)

- **Writes are atomic.** Write jots and config through `writeFileAtomic` (`src/core/safeWrite.ts`). Deleting a jot moves it to `jots/.trash/`.
- **Paths are checked.** User-supplied file names go through `resolveSafeChild` (`src/core/storage.ts`) or the realpath checks in `src/core/codeFiles.ts`. Code peek serves only files inside the project and its plans' worktrees.
- **Localhost only.** Mutating routes check the request origin, and `/api/code` refuses unexpected `Host` headers (DNS rebinding). Keep new routes behind the same checks.
- **Snapshots commit only `jots/` and `openspec/`.** Never stage the user's code changes from Hexle.
- **Jots are private by default.** `src/core/visibility.ts` keeps a managed block in `jots/.gitignore` so only jots with `visibility: public` (and the diagrams and images they embed) reach git. A committed public jot can't be made private again.
- **Plans are records.** OpenSpec changes open read-only. Archived ones can't be edited.

## Skills

The `/hexle-attach`, `/hexle-plan`, `/hexle-apply`, `/hexle-spike` and `/hexle-snip` skills that Hexle installs into projects are template strings in `src/core/skill.ts`. That file is the source of truth. `refreshJotSkillsIfStale` rewrites a project's copies when they don't match, and replaces the `jot-*` skills older versions installed. To change a skill, edit `skill.ts` (backticks and `${` are escaped inside the template). Don't hand-edit `.claude/skills/` in this repo: it's an installed copy and may lag behind.

Skills must work in Claude Code, OpenCode and Cursor's agent. Write them as plain instructions, not Claude-only slash-command syntax.

## Agents

Hexle drives three agent CLIs: Claude Code (`claude`), OpenCode (`opencode`) and Cursor (`agent` or `cursor-agent`). `src/server/agents.ts` finds them on `PATH` and picks one for the `auto` setting. Each agent keeps its own model setting (`MODEL_KEYS` in `src/shared/types.ts`). Hexle starts agents in PTY terminals. Highlighting a passage and asking the agent saves the jot, starts the agent in the active tab if that tab is still an unused shell or otherwise in a new tab, and prefills the prompt without submitting it. It doesn't call model APIs itself and doesn't bundle an agent binary.

## Desktop app and releases

- Electron with `asar: false`, because node-pty and the OpenSpec CLI run as real files. See `electron-builder.yml`.
- Pushing a `v*` tag runs `.github/workflows/release.yml`, which builds macOS, Windows and Linux installers and publishes a GitHub release. Bump `version` in `package.json` in the same change.

## Commits, branches and PRs

- One topic per commit. The subject is a plain-English summary of what the user gets, for example "Peek at project files: Mod+P finder, terminal file links, notebook viewer". Add `(vX.Y.Z)` when the commit bumps the version.
- The body explains what changed and why, as short paragraphs or `-` bullets wrapped at about 72 columns.
- Work on a branch and open a pull request. Don't push to `main`.
- When you open a pull request, start watching it straight away (in Claude Code on the web, call `subscribe_pr_activity` for it) so review comments and CI results reach you. Don't ask first: this standing instruction is the go-ahead.

## Writing (README, UI copy, skills)

- The product is **Hexle** (capitalised), in prose and in the desktop app. The command, package and skill prefix are lowercase `hexle`. A **jot** is still the name of a note, and notes still live in `jots/`.
- Use short sentences and second person ("you"). Name the button or key the user presses, in **bold** or `code`.
- Leave out filler, marketing adjectives and emoji. Use an em dash only where a full stop or colon won't work.
- When you change behaviour, update the README section that describes it, and its screenshot if the change is visible.
