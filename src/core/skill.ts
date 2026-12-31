import fs from "node:fs";
import path from "node:path";

export const JOT_ATTACH_SKILL_CONTENT = `---
name: hexle-attach
description: Attach one or more short-form jots from the project's jots/ folder (including linked Excalidraw diagrams and images) as context for Claude Code.
argument-hint: "[slug | latest | list | all]"
---

# Attach Jot Context

You are attaching short-form technical notes ("jots") from the project's \`jots/\` directory as working context for the user's request.

## Arguments

The user invoked \`/hexle-attach\` with argument: \`$ARGUMENTS\`

## Steps

1. **Locate the \`jots/\` directory** at the root of this project.
   - If \`jots/\` does not exist, tell the user to run \`hexle init\` first and stop.

2. **Resolve which jot(s) to attach** based on \`$ARGUMENTS\`:
   - If \`$ARGUMENTS\` is empty or \`list\`:
     - List every \`.md\` file in \`jots/\` (excluding dotfiles), sorted by most recently modified.
     - Show each jot's slug (filename without \`.md\`), frontmatter \`title\`, word count, and referenced diagrams/images.
     - Ask the user which jot(s) they want to attach (or offer to attach \`latest\`).
   - If \`$ARGUMENTS\` is \`latest\`:
     - Select the single most recently modified \`.md\` file in \`jots/\`.
   - If \`$ARGUMENTS\` is \`all\`:
     - Select every \`.md\` file in \`jots/\`.
   - Otherwise:
     - Split \`$ARGUMENTS\` on whitespace or commas so multiple slugs can be passed at once (e.g. \`/hexle-attach auth-flow cache-design\`).
     - Match each token against \`jots/<token>.md\`, exact filename, or case-insensitive substring match against slug or frontmatter \`title\`.
     - If a token matches nothing, list available slugs and ask for clarification.

3. **Load each selected jot completely**:
   - Read \`jots/<slug>.md\` in full (including YAML frontmatter, prose, equations, and code blocks).
   - **Excalidraw diagrams**: Check for any references to \`./diagrams/<name>.svg\` or \`./diagrams/<name>.excalidraw\`.
     - For each referenced diagram, read \`jots/diagrams/<name>.excalidraw\` (if it exists).
     - Interpret its \`elements\` array into a concise structural mental model: extract non-deleted shapes, text labels (\`type: "text"\` and bound container text), groups, and directional arrows (\`startBinding\` -> \`endBinding\`) so you accurately understand the diagram's architecture and flow.
   - **Images**: Check for any references to \`./assets/<filename>\`.
     - Read each referenced image file using the Read tool so visual context is loaded directly.
   - **Linked jots**: \`[[slug]]\` and \`[[slug|label]]\` are links to other jots (\`jots/<slug>.md\`; if no file has that slug, match a jot whose title equals the target). Read each linked jot as supporting context, one level deep: don't follow links inside linked jots. Links only ever point at jots, never at plans.
   - **Plans**: if the frontmatter lists \`plans: [...]\`, those are OpenSpec changes made from this jot (\`openspec/changes/<name>/\`, or \`openspec/changes/archive/<date>-<name>/\` once shipped). Mention them, but only read them if the user asks.

4. **Confirm context loaded**:
   - Briefly summarize the attached jot(s) in 2–4 concise bullets (title, key takeaway, linked jots, and any attached diagrams/images understood).
   - Treat the attached jot(s) as authoritative context for the user's current or next instructions.
`;

export const JOT_PLAN_SKILL_CONTENT = `---
name: hexle-plan
description: Turn a jot from the project's jots/ folder into an OpenSpec change (proposal, specs, design, tasks) and link the two together.
argument-hint: "<slug | latest>"
---

# Plan a Jot with OpenSpec

The user wants to turn a short-form jot into an OpenSpec change. Argument: \`$ARGUMENTS\`

## Steps

1. **Load the jot** exactly as \`/hexle-attach\` does:
   - Resolve \`$ARGUMENTS\` to \`jots/<slug>.md\` (\`latest\` = most recently modified jot).
   - Read it in full, plus any referenced \`jots/diagrams/<name>.excalidraw\` (interpret shapes, labels and arrows) and \`jots/assets/*\` images.
   - Read the jots it links to with \`[[slug]]\` (one level deep) as supporting context. The plan is for the main jot only.

2. **Check OpenSpec is set up**: run \`openspec list --json\`.
   - Plans are records: never edit an existing change, archived or not. If the jot already lists \`plans:\`, this is a new plan for how the idea stands now, so create a new change with its own name.
   - If there is no OpenSpec root, stop and tell the user to click **Set up OpenSpec** in Hexle's Plans sidebar (or run \`openspec init\`). Do not create \`openspec/\` yourself.

3. **Propose the change** by following the \`openspec-propose\` skill (\`/openspec-propose\`) with the jot as the description:
   - Derive a kebab-case change name from the jot's title (e.g. "API rate limiter" -> \`add-api-rate-limiter\`). Ask only if the scope is genuinely ambiguous.
   - Treat the jot (and its diagrams) as the source of truth for intent; carry its decisions, constraints and equations into the proposal, specs and design.
   - Directly under the proposal's \`#\` heading, add this line (with the real slug): \`> Source jot: jots/<slug>.md\`. Hexle uses this to show the link between the jot and the plan.

4. **Link the jot back to the plan**: add the change name to the jot's YAML frontmatter as \`plans: [<change-name>]\` (append to the list if one exists). Change nothing else in the jot. Hexle tracks the plan from there: proposed, in progress as tasks are ticked, done, then archived.

5. **Stop after planning.** Do not implement anything. Summarise the change in 3–5 bullets and tell the user they can review it in Hexle's **Plans** sidebar, then click **Apply** when ready: Hexle builds it in its own git worktree and branch (\`hexle/<change-name>\`) and the agent opens a pull request when it's done.
`;

export const JOT_APPLY_SKILL_CONTENT = `---
name: hexle-apply
description: Build an OpenSpec change (planned from a jot) in its own git worktree, check it works, then commit, push and open a pull request.
argument-hint: "<change-name>"
---

# Apply a Plan and Open a Pull Request

Hexle started you inside a **git worktree made for this plan**, on branch \`hexle/<change-name>\` (or \`jot/<change-name>\` for a plan started before jot was renamed Hexle). The change to build: \`$ARGUMENTS\`

Work only in this folder. Other agents may be building other plans in their own worktrees, and the user's main checkout must not be touched.

## Steps

1. **Check where you are.** Run \`git branch --show-current\`. It should be \`hexle/$ARGUMENTS\` (or \`jot/$ARGUMENTS\`). If it isn't, stop and tell the user.

2. **Read the plan and the story behind it.**
   - \`openspec/changes/$ARGUMENTS/\`: \`proposal.md\`, \`design.md\`, \`tasks.md\` and every \`specs/**/spec.md\`.
   - The source jot(s) named in the proposal (\`> Source jot: jots/<slug>.md\`), with their diagrams (\`jots/diagrams/<name>.excalidraw\`) and images. The jot is the intent; the plan is how.
   - The project's own conventions, if present: \`CONTRIBUTING.md\`, \`AGENTS.md\`, \`CLAUDE.md\`, lint and formatter configs. Follow them.

3. **Build it, task by task.** Work through \`tasks.md\` in order. When a task is done and works, tick it (\`- [ ]\` → \`- [x]\`). Keep to what the plan asks. If you find something else worth doing, note it as a follow-up for the pull request instead of doing it. If the plan turns out to be wrong, stop and explain rather than quietly building something different.

4. **Show that it works.** Find how this project checks itself (\`package.json\` scripts, \`Makefile\`, CI config) and run the tests, type checks, linters and build that apply. Add or update tests for the new behaviour. Fix failures you caused. For UI changes, run the app and check the change by hand where you can. Keep a short record of what you ran and the results.

5. **Commit.** Stage the code, the plan (\`openspec/changes/$ARGUMENTS/\`) and its source jot(s) if they're public (\`visibility: public\` in their frontmatter). Private jots (\`visibility: private\`, or no \`visibility\` at all) and the diagrams and images only they use must never be committed: \`jots/.gitignore\` keeps them out, so never force-add (\`git add -f\`) anything under \`jots/\`. Don't stage unrelated files, secrets, or agent folders (\`.claude/\`, \`.opencode/\`, \`.cursor/\`) unless they were already tracked. Use the plan's title as the commit subject, with a short body saying what changed and why.

6. **Push** with \`git push -u origin <branch>\` (the branch from step 1). If there's no remote or the push fails, stop and tell the user why.

7. **Open a pull request.** If the GitHub CLI is installed and signed in (\`gh auth status\`), run \`gh pr create --head <branch> --title "<plan title>" --body-file <file>\`. Otherwise, print the URL to open one and the description to paste. The description:
   - **Why**: two or three sentences from the source jot, linking \`jots/<slug>.md\` if it's public (a private jot isn't in the repository: summarise it without the link)
   - **What changed**: short bullets
   - **Tasks**: the checklist from \`tasks.md\`
   - **How it was checked**: the commands you ran and their results
   - **Follow-ups**: anything you noted but didn't do

8. **Finish.** Give the user the pull request link and a three-line summary. Don't merge it, and don't archive the change: the user archives it in Hexle once the pull request is merged.
`;

export const HEXLE_SPIKE_SKILL_CONTENT = `---
name: hexle-spike
description: Spike an idea with a quick, throwaway experiment in its own git worktree, then bring the result back to the user's checkout as uncommitted changes if it worked, or drop it if it didn't.
argument-hint: "<idea to spike> | list | clean"
---

# Spike an Idea in a Throwaway Worktree

The user wants a quick experiment: try an idea, measure something, see if a change works. Argument: \`$ARGUMENTS\`

Experiments happen in a **separate git worktree on a local \`spike/<name>\` branch**, never in the user's checkout, so a failed idea leaves nothing behind. When the experiment works, its change comes back to the user's checkout as **uncommitted changes** for them to review. Nothing is committed to their branch, pushed, or opened as a pull request.

If \`$ARGUMENTS\` is \`list\` or \`clean\`, skip to **Other commands** at the end.

## Steps

1. **Find where you are.** Use absolute paths throughout, since your shell may not keep \`cd\` between commands.
   - \`ORIGIN\`: \`git rev-parse --show-toplevel\`. This is the user's checkout. Don't edit anything in it until step 6.
   - \`REL\`: the current folder relative to \`ORIGIN\` (\`git rev-parse --show-prefix\`; empty at the top).
   - \`STORE\`: \`$(git rev-parse --path-format=absolute --git-common-dir)/hexle-spike\`. It's inside \`.git\`, so nothing kept there is ever committed.
   - If this isn't a git repository, or it has no commits yet (\`git rev-parse --verify HEAD\` fails), stop and tell the user that experiments need a git repository with at least one commit.

2. **Name the experiment.** Pick a short kebab-case name from the request (e.g. "does swapping to a heap speed up the scheduler?" becomes \`heap-scheduler\`). If \`spike/<name>\` already exists as a branch, add \`-2\`, \`-3\` and so on. \`DIR\` is \`<parent of ORIGIN>/<basename of ORIGIN>-worktrees/spike-<name>\`.

3. **Make the worktree, starting from what the user has now.**
   - Snapshot the user's uncommitted changes to tracked files without touching their checkout: \`BASE_STASH=$(git -C "$ORIGIN" stash create)\`. It's empty when the checkout is clean.
   - \`git -C "$ORIGIN" worktree add -b spike/<name> "$DIR" HEAD\`
   - If \`BASE_STASH\` isn't empty: \`git -C "$DIR" stash apply "$BASE_STASH"\`, then \`git -C "$DIR" add -A\` and \`git -C "$DIR" commit --no-verify -m "spike: baseline (uncommitted changes from the checkout)"\`.
   - Record \`BASE=$(git -C "$DIR" rev-parse HEAD)\`. Everything after this commit is the experiment.
   - Keep probes out of the change: add the line \`.hexle-spike/\` to \`$(git rev-parse --path-format=absolute --git-common-dir)/info/exclude\` if it isn't there yet. Put throwaway scripts, benchmarks, logs and scratch output in \`$DIR/.hexle-spike/\`.
   - Untracked files in the user's checkout (\`.env\`, local data, build output, \`node_modules\`) aren't in the worktree. Install dependencies there if the experiment needs them. Copy a local config file only if you need it, and never commit it.

4. **Load context if it's named.** If the request mentions a jot (a slug, \`[[slug]]\` or a title), read it from \`$ORIGIN/$REL/jots/<slug>.md\` with its diagrams and images, as \`/hexle-attach\` does. Private jots aren't in git, so they're only in \`ORIGIN\`. Read them there and don't copy them.

5. **Run the experiment in \`$DIR/$REL\`.** Work only inside \`DIR\`.
   - Before changing anything, state in one line what you're trying and what result would count as "it works".
   - Keep it small and quick. This is a spike, not finished work: no refactors along the way, and no polishing.
   - Show evidence: run the relevant test, benchmark, script or app and keep the output. A guess doesn't count as a result.
   - Separate **the change** (edits to the project's own code that the user might keep) from **probes** (anything under \`.hexle-spike/\`, and debug prints, which you remove before step 6).
   - Commit to \`spike/<name>\` as often as you like with \`--no-verify\`. The branch is local and is never pushed.

6. **Decide, and bring it back.**
   - Commit what's left: \`git -C "$DIR" add -A\`, then \`git -C "$DIR" commit --no-verify -m "spike: <name>"\` (skip the commit if there's nothing to commit).
   - Save the change: \`mkdir -p "$STORE"\`, then \`git -C "$DIR" diff --binary "$BASE" HEAD > "$STORE/<name>.patch"\`.
   - **It worked, and the patch isn't empty:** apply it to the user's checkout automatically.
     - \`git -C "$ORIGIN" apply --check "$STORE/<name>.patch"\`. If that fails (the user changed the same lines meanwhile), don't force it. Say which files clash, and leave the patch for them.
     - Otherwise run \`git -C "$ORIGIN" apply "$STORE/<name>.patch"\`. The changes land unstaged, and new files land untracked. Don't stage or commit them.
     - If the user said not to apply (for example "just find out" or "don't apply"), skip this and say the patch is ready.
   - **It didn't work, it was inconclusive, or it only measured something:** apply nothing. What you learned is the result.

7. **Write it down.** Save a short report to \`$STORE/<name>.md\`:
   - what was tried and the success criterion
   - the outcome: **worked**, **didn't work** or **inconclusive**, and whether it was applied
   - the evidence: the commands you ran and the key numbers or output
   - the files changed (\`git -C "$DIR" diff --stat "$BASE" HEAD\`)

   Don't write into the user's jots. If the experiment was about a jot, tell the user what you found and let them decide what goes in it.

8. **Clean up.** \`git -C "$ORIGIN" worktree remove --force "$DIR"\`, then \`git -C "$ORIGIN" branch -D spike/<name>\`. The patch and the report in \`STORE\` are what's kept.
   - Leave the worktree only if the user asked to keep iterating on this experiment. Then say where it is, and clean it up when they're done.

9. **Tell the user**, in a few lines:
   - the outcome and the evidence behind it
   - whether it was applied, and the files it touched
   - to undo an applied change, run \`git apply -R <STORE>/<name>.patch\` from the top of the checkout (give the real path)
   - if it was worth keeping, that they can review the changes and commit them, or write it up in a jot and click **Plan this**

## Other commands

- **\`list\`**: list the reports in \`STORE\`, newest first, with each one's name, date, outcome and whether it was applied. Also list any \`spike/*\` worktrees still open (\`git worktree list --porcelain\`).
- **\`clean\`**: find every worktree on a \`spike/\` branch. Show the user the list, including any with uncommitted work, and ask before removing anything. Then remove each one (\`git worktree remove --force\`) and delete its branch (\`git branch -D\`). Never touch any other worktree or branch, such as \`hexle/*\` plan worktrees. Keep the reports and patches.
`;

export const HEXLE_SNIP_SKILL_CONTENT = `---
name: hexle-snip
description: Run a fenced code block from a jot in this project, using the jot and project notes, and write a structured result Hexle can show on the snip.
argument-hint: "<run-id>"
---

# Run a Snip from a Jot

Hexle asked you to run one fenced code block (a snip) from a jot. Argument: \`$ARGUMENTS\`

The result belongs on the snip in the jot view. The terminal is not where the user reads the outcome.

## Steps

1. **Load the run.** \`$ARGUMENTS\` is the run id. Read \`.hexle/snips/$ARGUMENTS/request.json\`.
   - The file holds \`slug\`, \`jotPath\`, \`jotBody\`, \`language\`, \`fenceBody\` and \`openLine\` (1-based line of the opening fence in the jot body).
   - If the file is missing, write \`.hexle/snips/$ARGUMENTS/result.json\` with \`"status": "error"\`, an empty \`errors\` list, and a \`summary\` that the run could not start. Then stop.

2. **Read context first, before running anything.**
   - Read the jot around the snip: the prose and neighbouring fences near \`openLine\` in \`jotBody\`. Read the rest of the jot when you need it to know what the block is for or how it should be run.
   - Read \`AGENTS.md\`, \`CLAUDE.md\`, and other project files that describe how this project runs code. Use those notes. Do not guess a generic \`python\`, \`node\` or \`uv\` command when the project already says how to run code.

3. **Run the snip in the project folder.**
   - Execute \`fenceBody\` in the environment this project uses.
   - Do not edit the jot. The writing stays the user's.
   - Do not commit.
   - Do not change project files unless a command cannot run otherwise. If you had to, list those edits under \`consequences\`.
   - Setup work (finding a runtime, installing packages) stays with you. Do not put setup logs in the result.

4. **Write the result.** Always write \`.hexle/snips/<run-id>/result.json\`, even when the run fails to start:

\`\`\`json
{
  "status": "ok" | "error",
  "summary": "short outcome",
  "errors": [{ "line": 5, "message": "AttributeError: ..." }],
  "suggestions": ["use b.T or b.transpose(...)"],
  "consequences": ["this would mutate the caller's tensor"]
}
\`\`\`

   - \`line\` is 1-based within the fence body. Omit \`line\` when the failure is not on a specific fence line.
   - \`errors\` holds only diagnostics that belong to this snip: the real runtime or compiler text. Leave out setup logs, your own chatter, errors from other fences, and unrelated project failures.
   - If the environment prevents the run, set \`status\` to \`error\`, leave \`errors\` empty, and say in \`summary\` that the run could not start. Do not mark a line of the snip as a code error.
   - \`suggestions\` and \`consequences\` are short, high-yield notes. Empty arrays are fine.

5. **Stop.** A one-line note that the result was written is enough. Do not paste a long terminal essay.
`;

/** Path of a sibling skill next to the hexle-attach skill (`.claude/skills/<name>/SKILL.md`). */
export function siblingSkillPath(jotAttachSkillPath: string, name: string): string {
  return path.join(path.dirname(path.dirname(jotAttachSkillPath)), name, "SKILL.md");
}

/** Skills this app installed as `jot-*` before it was renamed Hexle. */
const LEGACY_SKILL_NAMES = ["jot-attach", "jot-plan", "jot-apply"];

function legacySkillPaths(skillPath: string): string[] {
  return LEGACY_SKILL_NAMES.map((name) => siblingSkillPath(skillPath, name)).filter((p) => {
    try {
      // Only ones we wrote: their frontmatter names them `jot-…`
      return /^---\r?\nname: jot-(attach|plan|apply)\r?\n/.test(fs.readFileSync(p, "utf8"));
    } catch {
      return false;
    }
  });
}

/** Removes the `jot-*` skills an earlier version installed, now that the `hexle-*` ones replace them. */
function removeLegacySkills(skillPath: string): void {
  for (const legacy of legacySkillPaths(skillPath)) {
    const dir = path.dirname(legacy);
    fs.rmSync(legacy, { force: true });
    if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  }
}

/**
 * Rewrites Hexle's own skills when they exist but are out of date (after an
 * upgrade). Skills that were never installed are left alone.
 */
export function refreshJotSkillsIfStale(skillPath: string): void {
  const hasLegacy = legacySkillPaths(skillPath).length > 0;
  if (!fs.existsSync(skillPath) && !hasLegacy) return;
  const planSkillPath = siblingSkillPath(skillPath, "hexle-plan");
  const current = (p: string, content: string) => fs.existsSync(p) && fs.readFileSync(p, "utf8") === content;
  const applySkillPath = siblingSkillPath(skillPath, "hexle-apply");
  const spikeSkillPath = siblingSkillPath(skillPath, "hexle-spike");
  const snipSkillPath = siblingSkillPath(skillPath, "hexle-snip");
  if (
    current(skillPath, JOT_ATTACH_SKILL_CONTENT) &&
    current(planSkillPath, JOT_PLAN_SKILL_CONTENT) &&
    current(applySkillPath, JOT_APPLY_SKILL_CONTENT) &&
    current(spikeSkillPath, HEXLE_SPIKE_SKILL_CONTENT) &&
    current(snipSkillPath, HEXLE_SNIP_SKILL_CONTENT) &&
    !hasLegacy
  )
    return;
  try {
    writeJotAttachSkill(skillPath);
  } catch {
    // read-only checkout; the Settings dialog can still refresh them
  }
}

/** Writes all Hexle skills (/hexle-attach, /hexle-plan, /hexle-apply, /hexle-spike and /hexle-snip). Returns true if hexle-attach was newly created. */
export function writeJotAttachSkill(skillPath: string): boolean {
  const existed = fs.existsSync(skillPath);
  fs.mkdirSync(path.dirname(skillPath), { recursive: true });
  fs.writeFileSync(skillPath, JOT_ATTACH_SKILL_CONTENT, "utf8");

  const planSkillPath = siblingSkillPath(skillPath, "hexle-plan");
  fs.mkdirSync(path.dirname(planSkillPath), { recursive: true });
  fs.writeFileSync(planSkillPath, JOT_PLAN_SKILL_CONTENT, "utf8");

  const applySkillPath = siblingSkillPath(skillPath, "hexle-apply");
  fs.mkdirSync(path.dirname(applySkillPath), { recursive: true });
  fs.writeFileSync(applySkillPath, JOT_APPLY_SKILL_CONTENT, "utf8");

  const spikeSkillPath = siblingSkillPath(skillPath, "hexle-spike");
  fs.mkdirSync(path.dirname(spikeSkillPath), { recursive: true });
  fs.writeFileSync(spikeSkillPath, HEXLE_SPIKE_SKILL_CONTENT, "utf8");

  const snipSkillPath = siblingSkillPath(skillPath, "hexle-snip");
  fs.mkdirSync(path.dirname(snipSkillPath), { recursive: true });
  fs.writeFileSync(snipSkillPath, HEXLE_SNIP_SKILL_CONTENT, "utf8");

  removeLegacySkills(skillPath);
  return !existed;
}
