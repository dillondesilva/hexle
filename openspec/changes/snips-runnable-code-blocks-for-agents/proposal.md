# Snips: runnable code blocks for agents

> Source jot: jots/snips-runnable-code-blocks-for-agents.md

## Why

Jots often hold code that is meant to run in the surrounding project, but Hexle treats those fences like any other markdown editor: they are text, not something you can invoke. Developers then paste the block into an agent terminal and spend tokens rediscovering how this project runs code (`uv` vs `node`, and so on). Snips make a fenced block runnable from the jot, hand the run to an agent that already knows the project, and show errors and high-yield notes on the block itself.

## What Changes

- Fenced code blocks in a jot get a **Run** control in the editor (write view and reading view), so a snip looks and behaves differently from a static fence.
- Pressing **Run** saves the jot if needed, then asks the project's configured agent (Claude Code, OpenCode, or Cursor) to execute that block. The run includes the jot around the snip so the agent can work out what the block is for and how this project runs it. Hexle does not pick an interpreter, package manager, or runtime.
- The agent reports errors that belong to that snip, plus potential unintended consequences. Those results appear in the focused jot view, on the snip: the real diagnostic, and a highlight of the failing line when the report names one. Setup work stays with the agent and is not mixed into the snip's errors. The agent terminal is not the place the user is meant to read the outcome.
- Hexle installs a `/hexle-snip` skill with the other Hexle skills. The skill tells the agent to read the jot around the snip and `AGENTS.md`, `CLAUDE.md`, and similar project files first, so it does not waste tokens rediscovering how to run code. Hexle does not rewrite those files.
- Running a snip does not edit the jot. The writing stays the user's.

## Capabilities

### New Capabilities

- `snips`: Runnable fenced code blocks in the jot editor: invoke a block from the jot, execute it through an agent in project context, and show errors and suggestions on the snip.

### Modified Capabilities

- (none: this project has no main specs yet)

## Impact

- Editor: `src/ui/components/MarkdownEditor.tsx`, `JotEditor.tsx`, `CodeView.tsx` (`MarkdownPre`), jot markdown rendering.
- Agent launch: existing terminal tabs and `runAgentCommand` / `runInFolder` patterns in `src/ui/App.tsx` and `TerminalTabs.tsx`.
- Server: new localhost-only routes for starting a snip run and reading its result; watcher or polling so the jot view updates when the agent writes a result.
- Skills: `src/core/skill.ts` (source of truth), install/refresh paths, Settings copy, desktop init copy.
- Docs: README writing section and shortcut table if a shortcut is added; Hexle's own `AGENTS.md` skills list.
- No new runtime dependencies. Hexle still does not call model APIs or bundle an agent binary.
