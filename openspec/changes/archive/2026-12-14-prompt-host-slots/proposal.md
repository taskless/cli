## Why

The Taskless cloud rule generator imports `create-sg-rule`, `create-vale-rule` and `route` whole, with `header: false, mechanics: false`. Then it appends its own section telling the model which steps to ignore: it has no terminal, cannot fetch the upstream ast-grep reference, read the repository, run `ast`, `validate` or `verify`, or ask the user. The service writes the files and runs verify itself, returning errors as tool results.

A list of steps to ignore is the weakest form of that adaptation. The model still reads the steps it is told to skip, the host restates the recipe's structure in its own prose, and nothing tells the host when a step it is countermanding is reworded or renumbered. The sprintf variables (`FIXTURE_SOURCES`, `DETECT_EVIDENCE`, `NAME_DESTINATION`) cannot do this job, because they substitute values inside text the CLI wrote, and a host needs to supply the passage itself.

## What Changes

- **Named slots (extension points) in the authoring recipes.** A recipe wraps a passage a host may supply in `<!-- slot: <name> -->` … `<!-- /slot -->` marker lines. Every rendering removes the markers, so output with no slots filled is byte-identical to today's. A host passes `slots: { name: text | (original) => text }`: a string replaces the passage, a function transforms the recipe's own text, and an empty result removes the passage. A slot over a numbered step keeps the step's number and indents the host's text under it, so the recipe's cross-references ("go to step 8") stay true.
- **Slots placed at the seams the generator named:**
  - `create-sg-rule`: `command-rule`, `preconditions`, `learn-format` (step 1), `gather-cases` and `existing-rules` (steps 2–3), `write-rule` (4), `write-tests` (6), `run-checks` (7), `report` (8), `escalate` (9), `case-sources` (the "Where the cases come from" block).
  - `create-vale-rule`: `command-rule`, `preconditions`, `write-style` (2), `write-config` (4), `write-tests` (5), `run-checks` (6), `report` (7), `case-sources`.
  - `route`: `command-rule`, `preconditions`, `read-repository` and `read-login` (the evidence steps 1–2), `offer-service` (7), `name-destination` (8).
- **A section API.** `sections: { include?, exclude? }` prints only some `## ` sections (the preamble stays), and a link to a section left out keeps its label and loses its anchor. `listPromptSections(topic)` names a topic's sections and says which `taskless agent` serves on request; `listPromptSlots(topic)` names its slots with each one's text.
- **Unknown names throw.** A slot or section a recipe does not carry is an error naming the ones it does, so a host targeting a renamed passage finds out at once instead of having its text silently dropped.
- `getRawInstructions` removes the markers and takes neither option; a host's text is never read as a template.

### Not in this change: a service render mode

The generator asked, optionally, for something like `host: "service"` that drops the steps a remote host cannot run. Slots make that a preset of slot values, and the right values are the ones the generator's evaluations favour, which nobody has measured yet. Writing them here first would ship the CLI's guess at the generator's prompt. Once the generator has moved onto slots and measured them, the winning values can move into the recipes as a named mode, reviewed with the prose around them.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `cli-knowledge-prompts`: adds host slots and section selection to the prompts export.

## Delivery shape

**Single PR.** The slot and section machinery, the markers in three recipes, the public API and their tests come to about 900 lines and are not correct apart: the API names slots that exist only with the markers.

## Impact

- `packages/cli/src/prompts/slots.ts` (new), `sections.ts` (`selectSections`, marker validation at load), `recipes.ts` (render path, `getRecipeSlots`, `getRecipeSections`), `index.ts` (public API and types).
- `packages/cli/src/agent/create-sg-rule.md`, `create-vale-rule.md`, `route.md`: marker lines only. Their rendered text is unchanged, so topic versions do not bump.
- `packages/cli/test/prompt-slots.test.ts`; `test/prompts.test.ts`'s source-import allowlist gains `./slots`.
- A `patch` changeset (the package is `0.y.z`; this adds surface).
