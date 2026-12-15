## ADDED Requirements

### Requirement: A recipe is a tree of named pieces

Every named part of a recipe SHALL be a piece: the header block (`header`), each `## ` section, named for its heading, each passage between `<!-- slot: name -->` and `<!-- /slot -->`, and each shared passage an `<!-- include: name -->` line pulls in. Pieces SHALL nest as the document does, and a name SHALL be unique among its siblings only. Piece names SHALL be camelCase, so a host writes them without quotes. Topic names, markdown anchors and `--section` values keep their kebab-case spelling.

A shared passage SHALL be one markdown file under `packages/cli/src/agent/shared/`, named for the piece, and SHALL be printed alike by every recipe that includes it. Prose an exported recipe prints SHALL live in markdown. A `%(KEY)s` placeholder SHALL carry only a value, or text computed when the recipe is rendered.

No rendering, raw text included, SHALL carry a marker. A marker that is malformed, unclosed, or crosses a section heading, an include with no file behind it, and two siblings with one name SHALL each fail when the recipes load.

#### Scenario: The same name in two sections

- **WHEN** two sections of a recipe each mark a slot `checkManyRules`
- **THEN** each SHALL be addressed through its own section

#### Scenario: A shared passage has one source

- **WHEN** `create-sg-rule` and `create-vale-rule` are rendered
- **THEN** both SHALL print `shared/caseSources.md` as their `fixtures/caseSources` piece

### Requirement: A host supplies pieces in the shape of the recipe

`PromptOptions.pieces` SHALL accept an object nested as the recipe nests its pieces. For each piece a string SHALL replace it, an empty result SHALL remove it, a function SHALL receive the recipe's own text and return the text to print, and an object SHALL leave the piece in place and address the pieces inside it. No option that selects what a prompt prints SHALL be a Boolean flag.

A slot over a numbered step SHALL keep the step's number, with the host's text indented under it. A section SHALL keep its heading, and SHALL lose it when nothing is left beneath. Removing a piece SHALL leave no doubled blank line. A link to a section that is no longer printed SHALL be reduced to its label.

A name the recipe does not carry at that place SHALL throw, naming the pieces that are there. The host's text SHALL NOT be interpreted as a template.

#### Scenario: Rendering with no pieces is unchanged

- **WHEN** a host renders a topic with no `pieces`, or with `pieces: {}`
- **THEN** the text SHALL be identical to the recipe's own

#### Scenario: A host replaces a step

- **WHEN** a host renders `create-sg-rule` with `pieces: { steps: { learnFormat: "<text>" } }`
- **THEN** step 1 SHALL read `1. <text>`, with continuation lines indented under the item

#### Scenario: A host extends a passage

- **WHEN** a host passes a function for any piece
- **THEN** the function SHALL receive the passage without its heading, step number or indentation
- **AND** returning that text unchanged SHALL render the recipe byte for byte

#### Scenario: A host replaces one bullet inside a shared passage

- **WHEN** a host renders `create-sg-rule` with `pieces: { fixtures: { caseSources: { caseLinters: "<bullet>" } } }`
- **THEN** the host's bullet SHALL stand between the passage's other two bullets, which SHALL be unchanged

#### Scenario: A host removes a section

- **WHEN** a host renders `create-sg-rule` with `pieces: { readingKinds: "" }`
- **THEN** neither the section nor a link to it SHALL be printed

#### Scenario: A host names a piece that is not there

- **WHEN** a host passes `pieces: { steps: { nope: "" } }`
- **THEN** rendering SHALL throw, naming the pieces inside `steps`

### Requirement: The export hands out pieces at any size

The export SHALL provide `getPiece(file, slot?, raw?)`, returning the text of an exported topic or a shared passage, or of the piece at the path `slot` inside it (`fixtures/caseSources/caseLinters`). With `raw` the text SHALL be the sprintf template with its `%(KEY)s` and `%%` intact, and otherwise its values SHALL be filled in as `getPrompt` fills them.

The export SHALL provide `values`, the package's value for every variable in the exported recipes, so a host renders raw text overriding only what it knows better. It SHALL provide `listPieces(file)`, the nested names of a file's pieces, in the shape `pieces` takes.

An unknown file or piece SHALL throw, naming those that exist. A topic the package withholds from the export SHALL be an unknown file.

#### Scenario: Raw text renders to the rendered text

- **WHEN** a host renders `sprintf(getPiece(file, slot, true), values)` for any piece
- **THEN** the result SHALL equal `getPiece(file, slot)`

#### Scenario: A host substitutes its own launcher

- **WHEN** a host renders a topic's raw text with `values` and its own `TASKLESS_CLI`
- **THEN** the result SHALL equal `getPrompt` for that topic with the same `invocation`

#### Scenario: A shared passage is reachable alone

- **WHEN** a host calls `getPiece("caseSources", "caseLinters")`
- **THEN** it SHALL receive that bullet, as the recipes that include the passage print it

## MODIFIED Requirements

### Requirement: The export and the agent command share one source and one renderer

The prompt export SHALL be sourced from the same embedded `agent/*.md` content that `commands/agent.ts` serves, and SHALL render it through the same render path, with no duplicated embedding and no duplicated interpolation logic. Both surfaces SHALL return identical text for the same topic and equivalent options. The `agent` command serves a fetch, so it adds the fetch-time directive to the `header` piece, through the same `pieces` option a consumer uses. The export adds nothing to it.

#### Scenario: Parity between import and agent command

- **WHEN** the `agent` command renders topic `T` and a consumer calls `getPrompt("T")` with a `header` function that appends the same directive
- **THEN** the two texts are identical, including under a non-prod build target where the CLI invocation is rewritten
- **AND** `getPrompt("T")` with default options is the same text without the directive line

### Requirement: The version header is suppressible

Rendered prompts SHALL begin with a header line naming the topic and the CLI version. Because that version participates in an LLM consumer's prompt-cache key, the header block SHALL be a piece named `header`, which `pieces: { header: "" }` removes. Without that it SHALL be printed, leaving the `agent` command's output and all existing behavior unchanged.

#### Scenario: Header suppressed for a cache-stable system prompt

- **WHEN** a consumer calls a prompt with `pieces: { header: "" }`
- **THEN** the returned text omits the `# Topic: …` line and contains no CLI version string, while the body is otherwise identical to the default rendering

#### Scenario: Header present by default

- **WHEN** a prompt is called with no options, or the `agent` command renders a topic
- **THEN** the header line is present, exactly as it renders today

#### Scenario: Build defines are inlined into the prompts entry

- **WHEN** a rendered prompt is inspected from the built `dist/prompts.js`
- **THEN** it contains no un-inlined build-define identifier (e.g. a literal `__VERSION__`)

### Requirement: Anonymous variants are accessible distinctly from canonical

Where a `<topic>.anonymous.md` variant exists, the export SHALL make it retrievable distinctly via `PromptOptions.variant`, whose one value is `"local"`, falling back to the canonical recipe when no variant exists.

#### Scenario: Anonymous variant retrieval and fallback

- **WHEN** a consumer passes `variant: "local"` for a topic that has one
- **THEN** it receives the `.anonymous` text; for a topic without a variant, it receives the canonical text

### Requirement: Topic names and accessor shape are stable public API

The set of `PromptTopic` names, the piece names `listPieces` returns, the shape of `getPrompt`, `getPiece`, `listPieces`, `values` and `PROMPTS`, and the existing fields of `PromptOptions` SHALL be treated as public API; recipe _text_ MAY change freely.

The package is pre-1.0, so a backwards-incompatible change to that surface SHALL be released as a **MINOR** bump. This is what the leading zero means, and it applies to renaming a topic or a piece, removing one, or changing an accessor signature. A maintainer MAY release such a change as a PATCH while Taskless's own service is the only consumer, and the changeset SHALL then say how that consumer updates.

What the requirement actually protects is not the version number but the notice. `TOPICS` is consumed across a deploy boundary, so a downstream consumer breaks when it upgrades rather than when this package builds, and the version alone cannot warn anyone. A breaking change SHALL therefore name what was removed or renamed explicitly in its changeset.

#### Scenario: Renaming or removing a topic

- **WHEN** a topic is removed or renamed, or the accessor signature changes
- **THEN** it SHALL be released as a MINOR bump, or as a PATCH under the exception above
- **AND** the changeset SHALL name what was removed or renamed
- **AND** a recipe text edit SHALL require neither

#### Scenario: Adding an option

- **WHEN** a new optional field is added to `PromptOptions`
- **THEN** it SHALL NOT require more than a PATCH bump, since existing call sites keep their behavior

### Requirement: The variable list is derived from the template parser

The names in `values`, and the variables the `agent` command asks a template for, SHALL be obtained from `sprintf-js`'s own parse of the template, by rendering it against a value source that records which names are requested. They SHALL NOT be reconstructed by pattern-matching the template text.

The recorded pass's rendered output SHALL be discarded. `sprintf-js` collapses an escaped `%%` to a literal `%` while parsing, so text that has been through it is no longer a valid template. Raw text SHALL therefore come from the source template, never from the recording pass's output.

#### Scenario: Escaped percent signs survive in raw text

- **WHEN** a topic whose template contains `%%` is requested raw
- **THEN** the returned text SHALL still contain `%%`, and rendering it SHALL yield a single `%`

#### Scenario: Variables are reported without a regex

- **WHEN** the variable list for a topic is computed
- **THEN** it SHALL come from the templating library's parse, so a name the library resolves is reported and text that merely resembles a placeholder is not

### Requirement: Every local-only passage is one a host can reach

In `create-sg-rule`, `create-vale-rule` and `route`, every passage that mentions a CLI command, a `.taskless/` path, a `.vale.ini` file, the `detect` command, the login state, or the user SHALL sit inside a piece that is about the local machine, so a host can replace or remove it without losing guidance it wants.

A test SHALL pin those pieces and enforce this by rendering each recipe without them. It SHALL fail on any local-only mention that remains, and on a pinned piece that has none. Text that matches a marker and is right for every host SHALL be exempted by its exact phrase.

With the pinned pieces removed, no remaining section SHALL link to a removed one.

#### Scenario: A recipe edit adds a local-only passage

- **WHEN** a recipe edit adds a paragraph naming `<taskless-cli>` to the `quirks` section, outside any pinned piece
- **THEN** the test SHALL fail, quoting the passage

#### Scenario: A host renders a recipe with no local-only text

- **WHEN** a host renders one of the three recipes with the pinned pieces replaced or removed
- **THEN** no local-only text of the recipe's own SHALL remain

## REMOVED Requirements

### Requirement: The export provides rendered and raw instruction accessors

**Reason**: `getPiece` returns rendered or raw text at any size, and `values` carries what `variables` and `defaults` did.
**Migration**: `getInstructions(t).text` is `getPrompt(t)`. `getRawInstructions(t).text` is `getPiece(t, undefined, true)`, rendered with `values` in place of `defaults`.

### Requirement: The host-bound steps are suppressible

**Reason**: The `mechanics` flag swapped several passages at once for wording the package guessed a host would want. Each of those passages is a piece now.
**Migration**: Replace or remove the pieces that name a command, such as `steps.readRepository` and `steps.readLogin` in `route`, and `fixtures.caseSources.caseLinters` in the authoring recipes.

### Requirement: A host can supply the passages a recipe marks as slots

**Reason**: Superseded by "A host supplies pieces in the shape of the recipe". Slots were a flat list of kebab-case names.
**Migration**: `slots: { "learn-format": x }` is `pieces: { steps: { learnFormat: x } }`.

### Requirement: A host can render a subset of a recipe's sections

**Reason**: A section is a piece, so `pieces` removes one without a second option.
**Migration**: `sections: { exclude: ["reading-kinds"] }` is `pieces: { readingKinds: "" }`. In place of `include`, join `getPiece` texts.
