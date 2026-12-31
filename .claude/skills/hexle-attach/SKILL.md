---
name: hexle-attach
description: Attach one or more jots from the project's jots/ folder (including linked Excalidraw diagrams and images) as context for Claude Code.
argument-hint: "[slug | latest | list | all]"
---

# Attach Jot Context

You are attaching technical notes ("jots") from the project's `jots/` directory as working context for the user's request.

## Arguments

The user invoked `/hexle-attach` with argument: `$ARGUMENTS`

## Steps

1. **Locate the `jots/` directory** at the root of this project.
   - If `jots/` does not exist, tell the user to run `hexle init` first and stop.

2. **Resolve which jot(s) to attach** based on `$ARGUMENTS`:
   - If `$ARGUMENTS` is empty or `list`:
     - List every `.md` file in `jots/` (excluding dotfiles), sorted by most recently modified.
     - Show each jot's slug (filename without `.md`), frontmatter `title`, word count, and referenced diagrams/images.
     - Ask the user which jot(s) they want to attach (or offer to attach `latest`).
   - If `$ARGUMENTS` is `latest`:
     - Select the single most recently modified `.md` file in `jots/`.
   - If `$ARGUMENTS` is `all`:
     - Select every `.md` file in `jots/`.
   - Otherwise:
     - Split `$ARGUMENTS` on whitespace or commas so multiple slugs can be passed at once (e.g. `/hexle-attach auth-flow cache-design`).
     - Match each token against `jots/<token>.md`, exact filename, or case-insensitive substring match against slug or frontmatter `title`.
     - If a token matches nothing, list available slugs and ask for clarification.

3. **Load each selected jot completely**:
   - Read `jots/<slug>.md` in full (including YAML frontmatter, prose, equations, and code blocks).
   - **Excalidraw diagrams**: Check for any references to `./diagrams/<name>.svg` or `./diagrams/<name>.excalidraw`.
     - For each referenced diagram, read `jots/diagrams/<name>.excalidraw` (if it exists).
     - Interpret its `elements` array into a concise structural mental model: extract non-deleted shapes, text labels (`type: "text"` and bound container text), groups, and directional arrows (`startBinding` -> `endBinding`) so you accurately understand the diagram's architecture and flow.
   - **Images**: Check for any references to `./assets/<filename>`.
     - Read each referenced image file using the Read tool so visual context is loaded directly.
   - **Linked jots**: `[[slug]]` and `[[slug|label]]` are links to other jots (`jots/<slug>.md`; if no file has that slug, match a jot whose title equals the target). Read each linked jot as supporting context, one level deep: don't follow links inside linked jots. Links only ever point at jots, never at plans.
   - **Plans**: if the frontmatter lists `plans: [...]`, those are OpenSpec changes made from this jot (`openspec/changes/<name>/`, or `openspec/changes/archive/<date>-<name>/` once shipped). Mention them, but only read them if the user asks.

4. **Confirm context loaded**:
   - Briefly summarize the attached jot(s) in 2–4 concise bullets (title, key takeaway, linked jots, and any attached diagrams/images understood).
   - Treat the attached jot(s) as authoritative context for the user's current or next instructions.
