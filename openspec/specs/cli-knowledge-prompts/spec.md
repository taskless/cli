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

The prompt export SHALL be sourced from the same embedded `agent/*.md` content that `commands/agent.ts` serves, and SHALL render it through the same render path, with no duplicated embedding and no duplicated interpolation logic. Both surfaces SHALL return identical text for the same topic and equivalent options. The one option the `agent` command sets that the export does not default to is `directive`: the command serves a fetch, so it asks for the fetch-time directive, and the export leaves it off. A consumer that passes `directive: true` SHALL receive exactly what the command prints.

#### Scenario: Parity between import and agent command

- **WHEN** the `agent` command renders topic `T` and a consumer calls `getPrompt("T", { directive: true })`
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

Rendered prompts SHALL begin with a header line naming the topic and the CLI version. Because that version participates in an LLM consumer's prompt-cache key, `PromptOptions.header` SHALL allow suppressing it. It SHALL default to `true`, leaving the `agent` command's output and all existing behavior unchanged.

#### Scenario: Header suppressed for a cache-stable system prompt

- **WHEN** a consumer calls a prompt with `header: false`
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

Where a `<topic>.anonymous.md` variant exists, the export SHALL make it retrievable distinctly via `PromptOptions.anonymous`, falling back to the canonical recipe when no variant exists.

#### Scenario: Anonymous variant retrieval and fallback

- **WHEN** a consumer requests the anonymous variant of a topic that has one
- **THEN** it receives the `.anonymous` text; for a topic without a variant, it receives the canonical text

### Requirement: Topic names and accessor shape are stable public API

The set of `PromptTopic` names, the `getPrompt`/`PROMPTS` shape, and the existing fields of `PromptOptions` SHALL be treated as public API; recipe _text_ MAY change freely.

The package is pre-1.0, so a backwards-incompatible change to that surface SHALL be released as a **MINOR** bump. This is what the leading zero means, and it applies to renaming a topic, removing one, or changing the accessor signature.

What the requirement actually protects is not the version number but the notice. `TOPICS` is consumed across a deploy boundary, so a downstream consumer breaks when it upgrades rather than when this package builds, and the version alone cannot warn anyone. A breaking change SHALL therefore name the removed or renamed topics explicitly in its changeset.

#### Scenario: Renaming or removing a topic

- **WHEN** a topic is removed or renamed, or the accessor signature changes
- **THEN** it SHALL be released as a MINOR bump
- **AND** the changeset SHALL name the removed or renamed topics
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

### Requirement: The export provides rendered and raw instruction accessors

The export SHALL provide `getInstructions(topic, options?)` and `getRawInstructions(topic, options?)`, each returning `{ text: string; variables: string[] }`.

`getInstructions` SHALL return finished text — the same string `getPrompt` returns for the same topic and options — alongside the names of the sprintf variables the topic's template contains. `getRawInstructions` SHALL return the **unrendered** template text alongside the same variable names, so a host that knows a value the package cannot know can render it itself.

**Not every variable is one a host can know.** The names a raw consumer receives cover two kinds: values a host may supply — `TASKLESS_CLI` and `PACKAGE_MANAGER_DLX`, each with an agent-fill marker as its default — and values only the package can resolve, which include the build version, the pinned engine capabilities, an input schema, and any pre-composed block a rendering option selects between. A host rendering the raw template itself SHALL substitute the first kind and SHALL take the second from a rendered accessor rather than composing it, because the package's own composition is what keeps the surrounding prose coherent.

`mechanics` and `header` affect the rendered form only. The raw template is what a topic contains before any option is applied, so it carries the placeholders unconditionally.

Both SHALL throw on a topic with no embedded recipe, matching `getPrompt`. The existing internal `getRecipe` accessor SHALL continue to return `undefined` for an unknown topic; the `agent` command distinguishes an unknown topic from a failure and cannot use a throwing accessor.

`variables` SHALL be identical between the two functions for the same topic, since both describe the same template.

#### Scenario: Rendered instructions match the existing accessor

- **WHEN** a consumer calls `getInstructions(t)` and `getPrompt(t)` for the same topic and options
- **THEN** `getInstructions(t).text` SHALL equal `getPrompt(t)`

#### Scenario: Raw instructions are re-renderable

- **WHEN** a consumer renders `getRawInstructions(t).text` with sprintf-js against the same variable values the package used
- **THEN** the result SHALL equal `getInstructions(t).text`

#### Scenario: An unknown topic throws

- **WHEN** either accessor is called with a topic that has no embedded recipe
- **THEN** it SHALL throw, rather than returning an empty or undefined result

#### Scenario: A package-composed variable is not a host-fillable one

- **WHEN** a consumer reads `variables` from a raw accessor
- **THEN** the list SHALL include names the package resolves itself, which a host cannot supply a correct value for

### Requirement: The variable list is derived from the template parser

The `variables` list SHALL be obtained from `sprintf-js`'s own parse of the template, by rendering it against a value source that records which names are requested. It SHALL NOT be reconstructed by pattern-matching the template text.

The recorded pass's rendered output SHALL be discarded. `sprintf-js` collapses an escaped `%%` to a literal `%` while parsing, so text that has been through it is no longer a valid template — `getRawInstructions().text` SHALL therefore be the source template verbatim, never the recording pass's output.

#### Scenario: Escaped percent signs survive in raw text

- **WHEN** a topic whose template contains `%%` is requested via `getRawInstructions`
- **THEN** the returned text SHALL still contain `%%`, and rendering it SHALL yield a single `%`

#### Scenario: Variables are reported without a regex

- **WHEN** the variable list for a topic is computed
- **THEN** it SHALL come from the templating library's parse, so a name the library resolves is reported and text that merely resembles a placeholder is not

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

### Requirement: A host can render a subset of a recipe's sections

The prompts export SHALL accept a `sections` option that prints only the named `## ` sections (`include`) or all but the named ones (`exclude`), keeping the text before the first section. A link to a section that is not printed SHALL be reduced to its label. A section name the topic does not have SHALL throw, naming the sections it does have.

The export SHALL list a topic's sections, by the names the option takes, and SHALL list its slots with each one's text for given render options.

#### Scenario: A host takes only reference sections

- **WHEN** a host renders `create-sg-rule` with `sections: { include: ["languages", "quirks"] }`
- **THEN** the text SHALL contain those two sections and no other `## ` section

#### Scenario: Selecting every section changes nothing

- **WHEN** a host includes every section `listPromptSections` reports
- **THEN** the text SHALL be identical to the same render without `sections`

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
