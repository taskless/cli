# cli-knowledge-prompts Specification

## Purpose

The CLI's `agent/*.md` recipes are the authoritative guidance Taskless gives an
agent about authoring and operating rules. Until now the only way to read them
was to run `taskless agent`, which puts them out of reach of anything that cannot
spawn the CLI — notably the service-side generator, which needs the same text to
brief a model.

This capability publishes those recipes as a typed subpath export,
`@taskless/cli/prompts`, rendered through the same embed and the same render
path the `agent` command uses. One source and one renderer means the two surfaces
cannot drift into giving different guidance. The export carries no CLI runtime,
so a Worker can import it without dragging in the command tree, and topic
membership is an explicit hand-maintained list so a new recipe file cannot
silently become public API.

## Requirements

### Requirement: The package exposes knowledge prompts via a dedicated import

The package SHALL expose its knowledge prompts (the `agent/*.md` recipes) through a subpath export `@taskless/cli/prompts`, built into `dist` and listed in `files`, so consumers can import them without invoking the CLI.

#### Scenario: Importing a prompt by topic

- **WHEN** a consumer imports `getPrompt` (or `PROMPTS`) from `@taskless/cli/prompts`
- **THEN** it receives the recipe text for a known topic (e.g. `static`) as a string

### Requirement: The prompt export is typed

The export SHALL provide a `PromptTopic` union of the available canonical topics, a `PROMPTS: Record<PromptTopic, (options?: PromptOptions) => string>` map of render functions, and a `getPrompt(topic, options?)` accessor over the same. Referencing an unknown topic SHALL be a compile-time error against `PromptTopic`.

#### Scenario: Typed access to topics

- **WHEN** a consumer calls `getPrompt("static")`
- **THEN** it type-checks and returns the `static` recipe; `getPrompt("nope")` fails type-checking against `PromptTopic`

#### Scenario: A topic is callable from the map

- **WHEN** a consumer calls `PROMPTS.static()` with no arguments
- **THEN** it returns the same string as `getPrompt("static")`

### Requirement: The export and the agent command share one source and one renderer

The prompt export SHALL be sourced from the same embedded `agent/*.md` content that `commands/agent.ts` serves, and SHALL render it through the same render path, with no duplicated embedding and no duplicated interpolation logic. Both surfaces SHALL return identical text for the same topic and equivalent options. The `agent` command serves a fetch, so it adds the fetch-time directive to the `header` piece, through the same `pieces` option a consumer uses. The export adds nothing to it.

#### Scenario: Parity between import and agent command

- **WHEN** the `agent` command renders topic `T` and a consumer calls `getPrompt("T")` with a `header` function that appends the same directive
- **THEN** the two texts are identical, including under a non-prod build target where the CLI invocation is rewritten
- **AND** `getPrompt("T")` with default options is the same text without the directive line

### Requirement: The export returns fully-rendered prompt text

Calling a prompt SHALL return finished text with every `%(KEY)s` placeholder substituted — `CLI_VERSION` from the build-time version, `INPUT_SCHEMA` from the corresponding Zod input schema, `PACKAGE_MANAGER_DLX` from `PromptOptions.packageManagerDlx` or its default agent-fill marker, and `TASKLESS_CLI` from `PromptOptions.invocation`, the non-prod build-target invocation, or its default agent-fill marker `<taskless-cli>` — and with the build-target CLI invocation applied. The returned text SHALL NOT require further templating by the consumer.

`PromptOptions.invocation` SHALL be the only way a consumer influences `TASKLESS_CLI`. The render path SHALL NOT read `process`, the environment, or `argv` to discover the answer for itself: the module is imported by Workers without `nodejs_compat`, where a module-scope `process` read throws at import time, and a build-graph check cannot catch that because `process` is a global rather than an import. Detection therefore lives in the CLI, which passes the result in.

#### Scenario: Placeholders are resolved

- **WHEN** a consumer calls a prompt for a recipe whose source contains `%(CLI_VERSION)s`
- **THEN** the returned string contains the rendered version and no literal `%(...)s` placeholder

#### Scenario: Schema-bearing topics render their input schema

- **WHEN** a recipe carrying `%(INPUT_SCHEMA)s` is rendered (today `create-remote-rule` and `improve-rule`, both internal topics)
- **THEN** the placeholder is replaced by the JSON Schema rendered from that topic's Zod input schema

#### Scenario: Agent-fill marker defaults and overrides

- **WHEN** a recipe carrying `%(PACKAGE_MANAGER_DLX)s` is rendered without options (today `ci`, an internal topic)
- **THEN** the placeholder renders as the default `<package-manager-dlx>` marker; supplying `packageManagerDlx` substitutes that value instead

#### Scenario: A host importing the export gets the marker

- **WHEN** a consumer imports `@taskless/cli/prompts` from a prod build and renders a topic without supplying `invocation`
- **THEN** every `%(TASKLESS_CLI)s` occurrence renders as `<taskless-cli>`, leaving the host free to substitute the launcher it actually offers

#### Scenario: A supplied invocation is used verbatim

- **WHEN** a consumer supplies `invocation: "pnpm dlx @taskless/cli@latest"`
- **THEN** every `%(TASKLESS_CLI)s` occurrence renders as that string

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

### Requirement: The prompts import is free of CLI runtime dependencies

The `@taskless/cli/prompts` module SHALL contain only embedded prompt data, types, and the render path — no `citty` command tree, telemetry, filesystem, or network imports — so importing it does not load `@taskless/cli`'s main entry. Its permitted runtime imports are the templating library and the leaf Zod input schemas required for rendering.

#### Scenario: Worker-safe import

- **WHEN** a consumer imports `@taskless/cli/prompts`
- **THEN** the module resolves without pulling in `dist/index.js` or its CLI runtime dependencies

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

### Requirement: Topic membership is explicit and verified against the recipe files

`PromptTopic` SHALL be derived from an explicit, hand-maintained list of exported topics rather than inferred from whatever recipe files are present, so that adding or removing an `agent/*.md` file cannot silently change the public API. Recipe files deliberately withheld from the export SHALL be recorded in an explicit internal-topics list.

An automated check SHALL assert that the set of canonical `agent/*.md` topics on disk is exactly the union of the exported topics and the internal-topics list, failing when the two diverge in either direction.

#### Scenario: A new recipe file is added without being classified

- **WHEN** a new canonical `agent/<topic>.md` is added and appears in neither the exported topics nor the internal-topics list
- **THEN** the completeness check SHALL fail, requiring the author to either export the topic or record it as internal

#### Scenario: An exported topic loses its recipe file

- **WHEN** a topic remains in `PromptTopic` but its canonical `agent/<topic>.md` no longer exists
- **THEN** the completeness check SHALL fail, rather than the topic rendering empty or undefined at runtime

#### Scenario: A deliberately internal recipe stays unexported

- **WHEN** a recipe file is listed as internal
- **THEN** the check SHALL pass and the topic SHALL NOT be a member of `PromptTopic`

### Requirement: Exported topics cover every engine a rule can be routed to

`TOPICS` SHALL export `route`, the recipe that chooses an authoring destination, and the authoring recipe for each engine it can choose — `create-sg-rule`, `create-vale-rule`, and `create-runtime-rule`.

A consumer that can decide a rule belongs to an engine must be able to reach the procedure for authoring one, and a consumer that can author for each engine must be able to reach the choice between them. Exporting either half alone strands the other, and the two are not symmetric in their consequences: a consumer missing a destination stops, while **a consumer missing the chooser writes its own**, which is the divergence this export exists to prevent.

`route` was withheld on the grounds that it contains local mechanics a service consumer cannot run, and that such a consumer could adjudicate a genuinely ambiguous call from the three destinations. The first is true and does not follow: a consumer ignores the mechanics, which is a smaller adaptation than restating the criteria. The second was tried and failed in production — the platform generator hand-wrote the same judgement, reached a two-value classification with no way to name `vale`, and generated every prose rule as an ast-grep rule while its own delivery layer could already serve a Vale one.

`engine-selection` leaves the export because it stops existing: the criterion it carried now lives in `route`, stated once.

#### Scenario: The chooser is reachable from the export

- **WHEN** a consumer imports `TOPICS`
- **THEN** it SHALL contain `route`
- **AND** `route` SHALL be a member of `PromptTopic`

#### Scenario: Every engine's authoring path is reachable from the export

- **WHEN** a consumer imports `TOPICS`
- **THEN** it SHALL contain `create-sg-rule`, `create-vale-rule`, and `create-runtime-rule`

#### Scenario: The exported set follows the rename

- **WHEN** a consumer imports `TOPICS`
- **THEN** it SHALL NOT contain `static` or `engine-selection`, neither of which names a recipe any more

### Requirement: The variable list is derived from the template parser

The names in `values`, and the variables the `agent` command asks a template for, SHALL be obtained from `sprintf-js`'s own parse of the template, by rendering it against a value source that records which names are requested. They SHALL NOT be reconstructed by pattern-matching the template text.

The recorded pass's rendered output SHALL be discarded. `sprintf-js` collapses an escaped `%%` to a literal `%` while parsing, so text that has been through it is no longer a valid template. Raw text SHALL therefore come from the source template, never from the recording pass's output.

#### Scenario: Escaped percent signs survive in raw text

- **WHEN** a topic whose template contains `%%` is requested raw
- **THEN** the returned text SHALL still contain `%%`, and rendering it SHALL yield a single `%`

#### Scenario: Variables are reported without a regex

- **WHEN** the variable list for a topic is computed
- **THEN** it SHALL come from the templating library's parse, so a name the library resolves is reported and text that merely resembles a placeholder is not

### Requirement: Host tool state is a render option, never an ambient read

`PromptOptions` SHALL accept `hostTools`, an optional list of the command-line tools the host was found to have. Each entry SHALL carry the tool `name`, a `present` boolean, and an `applicable` boolean, and MAY carry the `path` at which it was found and a `reason` explaining an `applicable: false` verdict.

`reason` SHALL be optional, because the type is published surface and a required field would break every caller already building the array. A passage rendering an inapplicable tool SHALL print that tool's own `reason` and SHALL NOT supply one of its own: absent a reason the render SHALL fall back to a statement that names no cause. A renderer that infers a cause will assert it for tools it does not hold for, which is the defect this field replaces.

The render path SHALL NOT discover this for itself. It SHALL NOT read `PATH`, SHALL NOT call the filesystem, and SHALL NOT spawn a process, for the same reason it does not read `process` for `invocation`: the module is imported by Workers without `nodejs_compat`, and the build refuses to emit a prompts entry whose graph reaches a node builtin. Detection lives in the CLI, which passes the result in.

Omitting `hostTools` SHALL render every host-tool-conditional passage at its default, which is the recipe's full text with no source dropped and no claim made about what is installed. A consumer of `@taskless/cli/prompts` has no `PATH` worth describing, so a recipe trimmed against the host's tooling would be describing the wrong machine.

When `hostTools` is supplied, a passage conditioned on a tool SHALL be selected on both fields. `applicable: false` SHALL take precedence over `present: false`, so a tool that could accomplish nothing here is reported as inapplicable rather than as missing, whether or not it is installed.

#### Scenario: No host tools supplied renders the full text

- **WHEN** a consumer calls `getPrompt("onboard")` with no options
- **THEN** every source in the recipe's menu SHALL be present
- **AND** the text SHALL make no claim about which tools the host has

#### Scenario: A supplied present tool renders as present, not verified

- **WHEN** a consumer calls `getPrompt("onboard", { hostTools: [{ name: "gh", present: true, applicable: true }] })`
- **THEN** the corresponding passage SHALL state that the tool is on the PATH
- **AND** SHALL state that Taskless did not run it

#### Scenario: Inapplicable outranks absent

- **WHEN** a consumer supplies a tool with `present: true` and `applicable: false`
- **THEN** the passage SHALL render the inapplicable reason
- **AND** SHALL NOT render the reason used for a tool that is merely missing

#### Scenario: An inapplicable tool renders its own reason

- **WHEN** a consumer supplies a tool with `applicable: false` and a `reason`
- **THEN** the rendered passage SHALL state that reason
- **AND** SHALL NOT state a reason belonging to a different tool

#### Scenario: A missing reason renders no cause at all

- **WHEN** a consumer supplies a tool with `applicable: false` and no `reason`
- **THEN** the rendered passage SHALL state that the tool has nothing to do here
- **AND** SHALL NOT name any cause, GitHub included

#### Scenario: The prompts entry graph stays host-free

- **WHEN** the package is built
- **THEN** the `prompts` entry chunk graph SHALL reach no node builtin and no host capability, the host-tool option notwithstanding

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
