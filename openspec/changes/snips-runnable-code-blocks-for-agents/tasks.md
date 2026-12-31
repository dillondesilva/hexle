# Tasks

## 1. Snip run storage and API

- [ ] 1.1 Add shared snip request/result types and a server helper that creates `.hexle/snips/<run-id>/request.json` and reads `result.json`. Verify a created run folder contains the slug, jot path, saved jot body, language, fence body, and opening-fence line.
- [ ] 1.2 Add localhost-only `POST /api/snips` (save already done by the client) and `GET /api/snips/:id`. Verify a non-localhost `Origin` is rejected and a local POST returns a run id whose GET is pending until `result.json` exists.
- [ ] 1.3 On first snip run, create `.hexle/` and append `.hexle/` to the project `.gitignore` when that file already exists. Verify a snapshot after a run still stages only `jots/` and `openspec/`.

## 2. `/hexle-snip` skill

- [ ] 2.1 Add `HEXLE_SNIP_SKILL_CONTENT` in `src/core/skill.ts` and install/refresh it with the other Hexle skills. Verify `writeJotAttachSkill` and `refreshJotSkillsIfStale` write `.claude/skills/hexle-snip/SKILL.md`, and that the skill tells the agent to read the jot around the snip and `AGENTS.md` / `CLAUDE.md`, work out how to run the snip, leave the jot unchanged, and write the result JSON from `design.md` with errors that belong only to that snip.
- [ ] 2.2 Update Settings, desktop init copy, README, and Hexle `AGENTS.md` so they list `/hexle-snip` with the other skills. Verify those docs name the skill and describe **Run** on a jot fence.

## 3. Editor **Run** control and results

- [ ] 3.1 Show **Run** on language-tagged fences in write view and reading view; skip unlabelled fences and `math` / `mermaid` / `excalidraw`. Verify a `python` fence shows **Run** in both views and an unlabelled fence does not.
- [ ] 3.2 On **Run**, save the jot if needed, POST the snip, start `/hexle-snip <run-id>` in a **Snip** terminal tab, and return focus to the jot. Verify the jot file is saved first and the command is not sent into an unrelated research tab.
- [ ] 3.3 Poll the run and render status, snip-specific errors, suggestions, and consequences on that snip; highlight the named fence line. Clear the overlay if the fence body changes. Verify a fixture `result.json` with the diagram's `Transpose` error highlights that line and shows that diagnostic beside the block, a fixture with empty `errors` and an environment `summary` does not mark a snip line as a code error, and the jot markdown is unchanged.
- [ ] 3.4 If no agent CLI is installed, **Run** shows that an agent is required and does not execute the fence. Verify that path with agent detection reporting none installed.

## 4. Integration check

- [ ] 4.1 Run `npm run typecheck` and `npm run build`. Start Hexle in a scratch project, open a jot whose prose explains a broken `python` fence, press **Run**, and confirm the agent is invoked with the jot context, and that the snip view shows the snip's own error rather than setup logs.
