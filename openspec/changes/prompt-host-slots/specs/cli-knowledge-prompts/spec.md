## ADDED Requirements

### Requirement: A host can supply the passages a recipe marks as slots

An authoring recipe SHALL mark the passages a host may supply itself as named slots, and the prompts export SHALL accept a `slots` option mapping a slot name to replacement text or to a function from the recipe's own passage to the text to print. An empty result SHALL remove the passage.

A slot over a numbered step SHALL keep the step's number, with the host's text placed after it and indented under it, so the recipe's references to step numbers stay correct.

The host's text SHALL be printed as written and SHALL NOT be interpreted as a template.

#### Scenario: Rendering with no slots filled is unchanged

- **WHEN** a host renders a topic with no `slots`, or with `slots: {}`
- **THEN** the text SHALL be byte-identical to the same topic rendered before slots existed, and SHALL carry no slot marker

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

### Requirement: A host can render a subset of a recipe's sections

The prompts export SHALL accept a `sections` option that prints only the named `## ` sections (`include`) or all but the named ones (`exclude`), keeping the text before the first section. A link to a section that is not printed SHALL be reduced to its label. A section name the topic does not have SHALL throw, naming the sections it does have.

The export SHALL list a topic's sections, by the names the option takes, and SHALL list its slots with each one's text for given render options.

#### Scenario: A host takes only reference sections

- **WHEN** a host renders `create-sg-rule` with `sections: { include: ["languages", "quirks"] }`
- **THEN** the text SHALL contain those two sections and no other `## ` section

#### Scenario: Selecting every section changes nothing

- **WHEN** a host includes every section `listPromptSections` reports
- **THEN** the text SHALL be identical to the same render without `sections`
