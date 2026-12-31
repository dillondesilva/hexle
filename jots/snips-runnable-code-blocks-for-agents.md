---
title: "Snips: Runnable Code Blocks for Agents"
created: 2026-12-31T09:43:17.857Z
updated: 2026-12-31T09:45:37.798Z
words: 231
visibility: public
plans: [snips-runnable-code-blocks-for-agents]
---

Inside the Hexle editor, we want to implement a feature called "Snips" that enables developers to have markdown-written code snippets as executable blocks within the context of their codebase. However, given there is a myriad of project types (e.g. a `uv` project differs quite heavily from say a `node` project), we don't want to make any assumptions about the underlying interpreter, runtime or developer environment being used to run someone's code. Instead, the key priorities are to:

1. Render markdown code blocks inside of Hexle ***DIFFERENTLY*** to traditional markdown editors by having a button that can effectively invoke a block of code (within the context of where it is intended to be run).

2. Execute code blocks via an agent that can run code AND notify of errors in the written block/potential unintended consequences (within the focused view of the markdown editor opposed to the agent terminal). The agent should read the jot around the snip (and the rest of the jot when it needs to) so it can work out what the block is for and how to make it run. The report that lands back on the snip must stay precise: the real error for that snip, on the line in the block when there is one, without mixing in setup noise or failures from elsewhere.

3. Prioritise changes to a project's `AGENTS.md`, `CLAUDE.md`or relevant project context files that helps to EFFICIENTLY run a code block's changes. One way to do this might be to introduce a project-specific skill for executing code blocks in `.md` files that repeats setups in the dev environment. The main subproblem we are trying to solve here is essentially wasting tokens on figuring out how to take someone's code and run it. Figuring that out is the agent's job; the jot view should still show errors that belong to the snip.

## Sketched out schematic

![snips-feature](./diagrams/snips-feature.svg)

## Try a snip

Press **Run** on this block. While it is running, **Pause** stops it. After a result lands, **Clear** dismisses it.

```python
print("hello from a snip")
```

## TODO: Populate jot with screenshots of UI once implemented
