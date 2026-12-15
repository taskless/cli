## MODIFIED Requirements

### Requirement: The agent subcommand serves each recipe under a fetch-time header

When `taskless agent <topic>` serves a recipe, the rendered text SHALL carry a fetch-time directive as the second line of its header block, directly beneath the `# Topic:` line and before the blank line that closes the block. The directive SHALL state that the CLI resolved the text at the moment it was fetched, that the next Taskless task fetches it again with `<invocation> agent <topic>` rather than reusing this copy, and that a session in which Taskless was installed or upgraded holds a stale skill until it is reloaded. It SHALL be identical for every topic except for the rendered invocation.

The `agent` command adds the directive to the recipe's `header` piece; it is not written into the recipe files. A recipe file SHALL keep its single-line `# Topic:` header, and a prompt rendered through `@taskless/cli/prompts` SHALL NOT carry the directive: that export exists for a consumer embedding the text in its own prompt, where an instruction to re-run a CLI may be false. Removing the `header` piece SHALL remove the whole header block, so a rendering without it carries neither the version nor the directive.

#### Scenario: A served recipe opens with the directive

- **WHEN** `taskless agent check` is run
- **THEN** line 1 of stdout SHALL be the `# Topic: check …` header
- **AND** line 2 SHALL be the fetch-time directive, naming the invocation and `agent <topic>`
- **AND** line 3 SHALL be blank, followed by the recipe body unchanged

#### Scenario: The prompts export does not carry the directive

- **WHEN** a consumer renders any topic through `@taskless/cli/prompts` with default options
- **THEN** the text SHALL begin with the `# Topic:` line followed directly by a blank line
- **AND** SHALL NOT contain the directive

#### Scenario: Header suppression removes the directive with the version

- **WHEN** a recipe is rendered with its `header` piece removed
- **THEN** the result SHALL contain neither the `# Topic:` line, the CLI version, nor the directive
- **AND** its body SHALL be byte-identical to the body of the default rendering

### Requirement: Every recipe states the one-command-per-call rule

Every recipe file at `packages/cli/src/agent/<topic>.md`, except `feedback-invite.md`, SHALL include the shared passage `commandRule` (`<!-- include: commandRule -->`) as its own paragraph directly beneath the `# Topic:` header line and its closing blank line, before `## Goal`. The passage SHALL be one paragraph, identical for every topic except for the rendered invocation, which SHALL be the same value `%(TASKLESS_CLI)s` resolves to. The paragraph SHALL tell the agent to run each Taskless command as its own shell call, starting the line with the invocation and chaining nothing to it (no variable assignment, `cd`, `mkdir`, `&&`, `;`, pipe, redirect, or command substitution), to read output from the call's result, and to write any file a recipe asks for with its file tools.

The paragraph is a piece, so a host with no CLI SHALL be able to remove or replace it. It SHALL sit outside the header block, so removing the `header` piece SHALL NOT remove it. `feedback-invite.md` is exempt because it is never served alone: the survey gate appends it, without its header, beneath a recipe that already carries the paragraph. A recipe's own command examples SHALL follow the rule: no example the agent is told to run SHALL chain anything to a Taskless command. Text the agent writes into a file, such as a CI job or a git hook, is not a command the agent runs and is exempt.

#### Scenario: Every topic renders the paragraph

- **WHEN** any topic other than `feedback-invite` is rendered
- **THEN** the text SHALL contain the one-command-per-call paragraph with the resolved invocation

#### Scenario: The paragraph survives header suppression

- **WHEN** a recipe is rendered with its `header` piece removed
- **THEN** the text SHALL still contain the one-command-per-call paragraph

#### Scenario: A caller with no CLI gets the rule without an invocation

- **WHEN** a host with no CLI renders a recipe with its own text for the `commandRule` piece
- **THEN** that text SHALL be printed in the paragraph's place, naming no invocation the host did not write
- **AND** empty text SHALL remove the paragraph

#### Scenario: A diff-scoped check is not a command substitution

- **WHEN** the `check` recipe describes scanning the files a branch changed
- **THEN** it SHALL tell the agent to run `git diff` as its own call, save its output to a file, and pass that file as `check --diff=<file>`
- **AND** SHALL NOT show `$(git diff ...)` inside a Taskless command line
