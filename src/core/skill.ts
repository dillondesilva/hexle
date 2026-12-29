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
  if (
    current(skillPath, JOT_ATTACH_SKILL_CONTENT) &&
    current(planSkillPath, JOT_PLAN_SKILL_CONTENT) &&
    current(applySkillPath, JOT_APPLY_SKILL_CONTENT) &&
    !hasLegacy
  )
    return;
  try {
    writeJotAttachSkill(skillPath);
  } catch {
    // read-only checkout; the Settings dialog can still refresh them
  }
}

/** Writes all Hexle skills (/hexle-attach, /hexle-plan and /hexle-apply). Returns true if hexle-attach was newly created. */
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

  removeLegacySkills(skillPath);
  return !existed;
}
