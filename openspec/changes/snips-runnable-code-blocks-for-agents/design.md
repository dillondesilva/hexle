# Design

## Context

See `proposal.md` for motivation and `specs/snips/spec.md` for the behaviour contract.

Today the jot editor is CodeMirror markdown with live image, diagram, and equation previews (`MarkdownEditor.tsx`). Reading view renders fences through `MarkdownPre` in `CodeView.tsx`. Agent work already goes through PTY terminals: **Attach** and **Plan this →** save the jot and send `/hexle-attach` or `/hexle-plan` into a terminal (`App.tsx`). Skills are template strings in `src/core/skill.ts`. Mutating `/api` routes already reject non-localhost origins. Snapshots commit only `jots/` and `openspec/`. The file watcher ignores paths under `jots/` that start with `.`.

Hexle must not assume `uv`, `node`, or any other runtime. The writing stays in the jot; Hexle does not write prose or error comments into it.

## Goals / Non-Goals

**Goals:**

- A **Run** control on language-tagged fences in write view and reading view.
- A snip run that an agent executes in the project folder, using the jot around the snip and project context files to work out how to run it.
- Structured results shown on the snip: errors that belong to that snip, including a line highlight when the report names one.
- A `/hexle-snip` skill installed and refreshed with the other Hexle skills.
- Local-only APIs and result files that snapshots never commit.

**Non-Goals:**

- Hexle executing code itself, or shipping interpreters.
- Auto-editing the user's `AGENTS.md` or `CLAUDE.md`.
- Running fences in Code Peek, notebooks, or OpenSpec plan files.
- Applying suggested code fixes into the jot.
- Making the agent terminal the result UI.

## Decisions

### 1. Agent runs the snip; Hexle only orchestrates

**Choice:** **Run** creates a run record and starts the configured agent with `/hexle-snip <run-id>`. The skill tells the agent to read the jot around the snip (and the rest of the jot when needed), plus `AGENTS.md`, `CLAUDE.md`, and related files, work out how to execute the fence in that environment, and write a result file whose errors belong to that snip.

**Why:** The jot's constraint is that project types differ too much for Hexle to pick a runtime. Agents already run in this product.

**Alternatives:** Hexle shells out to `python` / `node` from the fence language. Rejected: wrong for mixed repos, and it skips the "notify unintended consequences" part of the jot.

### 2. Run files live in `.hexle/snips/<run-id>/`

**Choice:** The server writes `request.json` (slug, jot path, saved jot body, language, fence body, opening-fence line) and the agent writes `result.json` in `.hexle/snips/<run-id>/` under the project root. The jot body is included so the agent can read the prose and neighbouring fences around the snip without guessing which file to open. Hexle creates `.hexle/` on first run. Snapshots already ignore everything outside `jots/` and `openspec/`. Init or the first run adds `.hexle/` to the project's `.gitignore` if a `.gitignore` exists; if the project has none, leave git alone and rely on the snapshot rule.

**Why:** The agent needs a stable path. Putting runs under `jots/` would fight visibility and the watcher's "skip dotfiles" rule. `.git/hexle-snips` (the spike pattern) fails when the project is not a git repo yet.

**Alternatives:** Scrape the terminal transcript. Rejected: agent CLIs wrap output differently, and the jot wants structured errors on the block.

### 3. Result JSON shape

**Choice:**

```json
{
  "status": "ok" | "error",
  "summary": "short outcome",
  "errors": [{ "line": 5, "message": "AttributeError: ..." }],
  "suggestions": ["use b.T or b.transpose(...)"],
  "consequences": ["this would mutate the caller's tensor"]
}
```

`line` is 1-based within the fence body. Missing `line` means show the message on the block without a line highlight. `errors` holds only diagnostics that belong to this snip: the real runtime or compiler text, mapped to a fence line when the failure is in the block. Setup logs, agent chatter, other fences, and unrelated project failures stay out of `errors`. If the environment prevents the run, `status` is `error`, `errors` is empty, and `summary` says the run could not start. The skill requires this file even when the run fails to start.

**Why:** The diagram highlights the bad line and shows the exception text beside the jot. The agent may spend tokens working out how to run the snip; the jot view still shows a precise snip error, not that exploration. Structured fields keep the UI independent of each agent's prose.

### 4. Dedicated snip terminal tab, jot keeps focus

**Choice:** Start the run in a terminal tab labelled **Snip**, opening one if needed, and send `/hexle-snip <run-id>`. Do not inject the command into the user's current research tab. After launch, return focus to the jot. The terminals sidebar may open; it is not where the result is read.

**Why:** Attach and Plan reuse the active tab, which is fine for a conversation the user is watching. A snip result belongs on the jot, and a snip run should not interrupt another agent session.

**Alternatives:** Always use the active tab. Rejected: it steals an in-progress chat. Headless agent without a PTY. Rejected: Hexle starts agents in PTYs and does not call model APIs.

### 5. Editor overlays, not jot edits

**Choice:** Write view scans the document for language-tagged fences and draws a widget on the opening fence line: **Run**, in-progress state, and the latest result for that fence. Reading view extends `MarkdownPre` the same way. Skip fences with no language, and skip `math`, `mermaid`, and `excalidraw`. Keep the latest result in UI state keyed by slug + opening line + fence body. If the fence text changes, drop the overlay.

**Why:** Matches image/diagram widgets already in the editor, and keeps the jot as the user's writing. Body match avoids showing a stale error on edited code.

**Alternatives:** Write error comments into the markdown. Rejected: Hexle does not write into the jot.

### 6. One in-flight run per jot

**Choice:** While a run for the open jot is in progress, **Run** on that jot is disabled and the active snip shows a running state. Other jots can still be edited. The UI polls `GET /api/snips/:id` until `result.json` exists or the run is marked failed (agent never wrote a result after a timeout, e.g. 10 minutes).

**Why:** Agents are slow and a jot is one document. Polling avoids extending the watcher for a folder outside `jots/` and `openspec/` in the first version.

**Alternatives:** Watch `.hexle/snips`. Fine later; polling is enough for one run.

### 7. Skill source of truth stays `skill.ts`

**Choice:** Add `HEXLE_SNIP_SKILL_CONTENT` in `src/core/skill.ts`, write it from `writeJotAttachSkill`, and include it in `refreshJotSkillsIfStale`. Update Settings, desktop init copy, README, and Hexle's `AGENTS.md` skills list. Do not hand-edit `.claude/skills/` in this repo.

**Why:** That is how the other Hexle skills already work.

## Risks / Trade-offs

- [Agent ignores the skill and chats in the terminal] → Skill requires `result.json`; UI timeout shows that the run did not report back, with a hint to check the Snip tab.
- [Agent dumps a full traceback or setup log onto the snip] → Skill requires `errors` to be snip-specific diagnostics; environment failures go in `summary` with an empty `errors` list.
- [Agent edits project files while "running" a snip] → Skill says run and report; do not change the jot; do not commit; treat project edits as out of scope unless a command cannot run otherwise, and then list them under `consequences`.
- [Fence line numbers drift after edits] → Result is bound to slug + opening line + fence body; a mismatch clears the overlay.
- [Private jot content copied into `.hexle/snips`] → Same machine, localhost only; `.hexle/` is local. Do not put run files under `jots/` where a mistaken `git add` could pick them up.
- [No agent installed] → **Run** shows that an agent is required; Hexle still does not execute the fence.
- [Long-running snips] → Running state on the block; timeout after 10 minutes if no result file.

## Migration Plan

Ship as a normal Hexle release. Existing projects pick up `/hexle-snip` when skills refresh on server start or when the user reinstalls skills. No jot format change. Rollback is removing the UI control and skill; leftover `.hexle/snips` folders are local scratch.

## Open Questions

None that change the specs or task breakdown. Line numbers in `errors[].line` stay relative to the fence body; mapping them onto jot lines is a UI detail.
