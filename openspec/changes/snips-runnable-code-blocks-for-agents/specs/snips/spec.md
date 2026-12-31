# Spec Delta

## Purpose

Snips let a developer run a fenced code block from a jot in the context of the surrounding project, through an agent, and read errors and suggestions on the block in the jot view.

## ADDED Requirements

### Requirement: Runnable fences in the jot editor
The jot editor SHALL show a **Run** control on each fenced code block that has a language tag. Unlabelled fences, and fences tagged as diagrams or maths, SHALL NOT show **Run**. The control SHALL appear in both write view and reading view.

#### Scenario: Language-tagged fence shows Run
- **WHEN** a jot contains a fenced block tagged `python`
- **THEN** the editor shows a **Run** control on that block in write view and in reading view

#### Scenario: Unlabelled fence has no Run
- **WHEN** a jot contains a fenced block with no language tag
- **THEN** the editor does not show **Run** on that block

### Requirement: Run uses an agent, not a built-in runtime
Pressing **Run** SHALL start a snip run through the project's configured agent. Hexle SHALL NOT choose an interpreter, package manager, or other runtime for the block. If no agent CLI is available, **Run** SHALL fail with a message that an agent is required, and SHALL NOT execute the block itself.

#### Scenario: Run starts the configured agent
- **WHEN** the user presses **Run** on a snip and an agent CLI is installed
- **THEN** Hexle starts that agent on the snip run and does not invoke a language runtime of its own

#### Scenario: No agent installed
- **WHEN** the user presses **Run** and no supported agent CLI is installed
- **THEN** Hexle shows that an agent is required and does not execute the block

### Requirement: Snip run is identified and scoped
A snip run SHALL include the jot slug, jot path, saved jot body, fence language, fence body as saved, and the 1-based line of the opening fence. Hexle SHALL save the jot before starting the run if it has unsaved edits. The run SHALL execute in the open project folder.

#### Scenario: Unsaved jot is saved first
- **WHEN** the user presses **Run** on a jot with unsaved edits
- **THEN** Hexle saves the jot, then starts the run with the saved fence body and saved jot body

#### Scenario: Run carries fence identity and jot context
- **WHEN** a snip run starts
- **THEN** the agent receives the jot slug, jot path, saved jot body, language, fence body, and opening-fence line

### Requirement: Agent uses jot and project context to run the snip
The agent SHALL read the jot around the snip, and the rest of the jot when needed, plus `AGENTS.md`, `CLAUDE.md`, and other project files that describe how this project runs code. It SHALL then execute the snip in that environment. The agent SHALL report the outcome in a structured result Hexle can show. The agent SHALL NOT edit the jot as part of the run.

#### Scenario: Agent follows project setup notes
- **WHEN** the project `AGENTS.md` describes how to run code
- **THEN** the agent uses that description to execute the snip instead of guessing a generic command

#### Scenario: Agent uses writing around the snip
- **WHEN** the jot prose or a neighbouring fence explains what the snip is for or how it should be run
- **THEN** the agent uses that surrounding jot context to decide how to execute the snip

#### Scenario: Jot is unchanged after a run
- **WHEN** a snip run finishes, successfully or with errors
- **THEN** the jot file content is the same as it was when the run started

### Requirement: Reported errors belong to that snip
Each error in the result SHALL be specific to the snip that was run: the diagnostic text from that run, and a 1-based line in that fence when the failure is in the block. The result SHALL NOT include setup logs, agent chatter, errors from other fences, or failures from elsewhere in the project unless the snip itself caused them. If the snip cannot run because of the environment, the result SHALL report a run failure and SHALL NOT present that as a bug in the snip's code.

#### Scenario: Fence error stays on the snip
- **WHEN** the snip fails with `AttributeError: 'Tensor' object has no attribute 'Transpose'` on a line of that fence
- **THEN** the result names that fence line and that diagnostic, and does not include unrelated setup output

#### Scenario: Environment failure is not a snip bug
- **WHEN** the agent cannot run the snip because the project's runtime or dependencies are missing
- **THEN** the result reports that the run failed to start, and does not mark a line of the snip as a code error

### Requirement: Results appear on the snip in the jot view
When a snip run finishes, Hexle SHALL show the result on that snip in the jot view: success, errors that belong to that snip, and high-yield suggestions or unintended consequences. If the result names a line inside the fence, Hexle SHALL highlight that line on the snip. The agent terminal SHALL NOT be the primary place the user reads the result.

#### Scenario: Error is shown on the failing line
- **WHEN** a snip run reports an error on a named line of the fence, such as `AttributeError: 'Tensor' object has no attribute 'Transpose'`
- **THEN** the jot view highlights that line on the snip and shows the error text beside the block

#### Scenario: Success is shown on the snip
- **WHEN** a snip run finishes with no errors
- **THEN** the jot view shows that the snip ran successfully on that block

### Requirement: Hexle installs a snip skill
Hexle SHALL install a `/hexle-snip` skill with the other Hexle skills. The skill SHALL instruct the agent to load the jot around the snip and project context files first, run the snip, and write a structured result whose errors belong to that snip. Refreshing or reinstalling Hexle skills SHALL keep this skill in sync with the others.

#### Scenario: New project gets the snip skill
- **WHEN** Hexle initialises a project or the user reinstalls skills
- **THEN** `/hexle-snip` is present alongside `/hexle-attach`, `/hexle-plan`, `/hexle-apply`, and `/hexle-spike`

### Requirement: Snip APIs stay local
Routes that start a snip run or read its result SHALL accept only localhost origins, matching Hexle's other mutating routes. Result files SHALL stay inside the project and SHALL NOT be committed as part of a snapshot.

#### Scenario: Remote origin cannot start a run
- **WHEN** a request to start a snip run comes from a non-localhost origin
- **THEN** Hexle rejects the request

#### Scenario: Snapshot ignores snip results
- **WHEN** the user takes a snapshot after a snip run
- **THEN** the snapshot commits only `jots/` and `openspec/` as today, and does not include snip result files
