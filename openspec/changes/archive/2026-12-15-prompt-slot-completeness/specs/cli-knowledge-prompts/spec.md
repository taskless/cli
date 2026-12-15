## MODIFIED Requirements

### Requirement: The host-bound steps are suppressible

`PromptOptions` SHALL accept `mechanics`, defaulting to `true`. When `false`, a recipe's steps that gather evidence by running this CLI SHALL render as a statement of what the caller supplies instead of as a command to run.

The substitution SHALL include the connective the step's own prose continues from, so the step reads as a sentence in both modes. Replacing only the command leaves the prose depending on a clause that is no longer there.

The evidence SHALL NOT be dropped along with the command. A recipe's criteria are stated in terms of what those steps gather, so a consumer told only that the step does not apply loses the inputs rather than the commands.

A rendering with `mechanics: false` SHALL NOT assert, outside the steps that gather it, that the caller supplied evidence. The shared fixture passage applies to a host with or without linter evidence, so there it SHALL say what to do with the evidence where it was given and what to do where it was not.

**Rationale.** `invocation` cannot serve this. It substitutes the launcher inside a command, so a consumer with no CLI that sets it to a phrase renders an instruction to execute something that does not parse — a malformed rendering, which is worse than either honest answer.

#### Scenario: The default renders the command

- **WHEN** a consumer calls `getPrompt(t)` for a topic with host-bound steps
- **THEN** the step SHALL render the command to run, unchanged from what the `agent` command prints

#### Scenario: Suppressing them names what the caller supplies

- **WHEN** a consumer calls `getPrompt(t, { mechanics: false })`
- **THEN** no command to run SHALL appear in those steps
- **AND** the step SHALL name the evidence the caller is expected to provide
- **AND** the surrounding prose SHALL remain grammatical

#### Scenario: The fixture passage holds for a host with no detection evidence

- **WHEN** a consumer renders `create-sg-rule` or `create-vale-rule` with `mechanics: false`
- **THEN** the linters bullet SHALL NOT say the caller supplies detection evidence, and SHALL NOT name `detect`
- **AND** it SHALL say what to follow when neither the linters nor their configuration were given

### Requirement: A host can supply the passages a recipe marks as slots

An authoring recipe SHALL mark the passages a host may supply itself as named slots, and the prompts export SHALL accept a `slots` option mapping a slot name to replacement text or to a function from the recipe's own passage to the text to print. An empty result SHALL remove the passage.

A slot over a numbered step SHALL keep the step's number, with the host's text placed after it and indented under it, so the recipe's references to step numbers stay correct.

Slots MAY nest. Inner slots SHALL be filled first: an outer slot's function SHALL receive the passage with its inner slots filled, and an outer string SHALL replace the passage whatever its inner slots held. When removed passages leave a `## ` section with no body, its heading SHALL be removed too.

The host's text SHALL be printed as written and SHALL NOT be interpreted as a template.

#### Scenario: Rendering with no slots filled is unchanged

- **WHEN** a host renders a topic with no `slots`, or with `slots: {}`
- **THEN** the text SHALL be byte-identical to the same topic rendered from the recipe without its markers, and SHALL carry no slot marker

#### Scenario: A host replaces a step

- **WHEN** a host renders `create-sg-rule` with `slots: { "learn-format": "<text>" }`
- **THEN** step 1 SHALL read `1. <text>`, with continuation lines indented under the item
- **AND** the recipe's own step 1 text SHALL NOT appear

#### Scenario: A host extends a passage

- **WHEN** a host passes a function for a slot
- **THEN** the function SHALL receive the recipe's own passage without its step number or indentation
- **AND** returning that text unchanged SHALL render the recipe byte for byte

#### Scenario: A host names a slot the recipe does not carry

- **WHEN** a host passes a slot name the topic does not carry
- **THEN** rendering SHALL throw, naming the slots the topic does carry

#### Scenario: A host replaces one bullet inside a larger slot

- **WHEN** a host renders `create-sg-rule` with `slots: { "case-linters": "<bullet>" }`
- **THEN** the host's bullet SHALL stand between the passage's other two bullets, which SHALL be unchanged
- **AND** filling `case-sources` with a string SHALL replace the whole passage, `case-linters` included

## ADDED Requirements

### Requirement: Every local-only passage is one a host can reach

In `create-sg-rule`, `create-vale-rule` and `route`, rendered with `mechanics: false`, every passage that mentions a CLI command, a `.taskless/` path, a `.vale.ini` file, the `detect` command, the login state, or the user SHALL sit inside a slot, or inside an on-demand section that is local from end to end and that a host excludes whole.

A test SHALL enforce this by rendering each recipe with every slot empty, rather than by listing passages. It SHALL check both the rendering with every on-demand section excluded, and the rendering with only a pinned list of wholly local sections excluded, so a local-only passage inside a section a host wants fails even though that section could be left out. Text that matches a marker and is right for every host SHALL be exempted by its exact phrase.

With every slot empty, no section outside the pinned list SHALL link to a section on it.

#### Scenario: A recipe edit adds a local-only passage

- **WHEN** a recipe edit adds a paragraph naming `<taskless-cli>` to the `quirks` section, outside any slot
- **THEN** the test SHALL fail, quoting the passage

#### Scenario: A host renders a recipe with no local-only text

- **WHEN** a host renders one of the three recipes with `mechanics: false`, every slot supplied, and the wholly local sections excluded
- **THEN** no local-only text of the recipe's own SHALL remain
