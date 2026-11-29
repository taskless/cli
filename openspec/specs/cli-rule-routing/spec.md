# cli-rule-routing Specification

## Purpose

How the CLI decides where a new rule belongs, which engine authors it, and when it asks the user rather than guessing.

## Requirements

### Requirement: Route is the local authoring classifier

The CLI SHALL provide a `route` help recipe that instructs the agent to classify a rule-authoring request into one of five destinations — `create-legacy-rule`, `create-sg-rule`, `create-vale-rule`, `create-runtime-rule`, or `create-remote-rule` — using `taskless detect --json` signals plus the user's intent. The `route` recipe SHALL read the user's login state before dispatching, since it determines which destinations are reachable. It SHALL remain biased to stay local: local authoring that works SHALL NOT be abandoned for the service.

`route` SHALL decide the engine as part of this classification rather than deferring it to a separate topic. There is one decision, made from one reading of the evidence: whether a rule is expressible locally and which engine can express it are answered from the same signals, so splitting them costs a second fetch and a handoff without adding information.

Each destination SHALL be a topic an agent can fetch by name, so classifying produces a command to run rather than a category to interpret.

#### Scenario: Route fetches detection before classifying

- **WHEN** the agent fetches the `route` recipe to author a rule
- **THEN** the recipe SHALL direct the agent to run `taskless detect --json` and
  use its signals as input to the classification

#### Scenario: Route classifies into one of five destinations

- **WHEN** the agent follows `route`
- **THEN** it SHALL select exactly one of `create-legacy-rule`, `create-sg-rule`, `create-vale-rule`, `create-runtime-rule`, or `create-remote-rule`
- **AND** it SHALL fetch the corresponding recipe to perform the authoring

#### Scenario: Every destination resolves to a recipe

- **WHEN** any destination `route` can name is fetched
- **THEN** a recipe of that exact name SHALL exist

#### Scenario: Service generation is offered only where it is a choice

- **WHEN** the rule is expressible locally AND the user is logged in
- **THEN** `route` MAY offer `create-remote-rule` as an alternative and ask the user
- **AND WHEN** the user is not logged in, or the rule is not expressible locally
- **THEN** `route` SHALL NOT pose service generation as a choice, because it is not one

#### Scenario: A logged-in runtime request routes straight to the service

- **WHEN** the rule requires the runtime engine AND the user is logged in
- **THEN** `route` SHALL name `create-remote-rule`
- **AND** no recipe SHALL forward the agent from one destination to another

#### Scenario: A logged-out runtime request reaches the explanation

- **WHEN** the rule requires the runtime engine AND the user is not logged in
- **THEN** `route` SHALL name `create-runtime-rule`

#### Scenario: The engine is decided without a second fetch

- **WHEN** the agent follows `route`
- **THEN** it SHALL arrive at an engine-specific recipe without fetching a separate engine-selection topic

### Requirement: Route states reasoning before naming a destination

The `route` recipe SHALL require the agent to write an explicit rationale before
naming a destination. The rationale SHALL cover what the `detect` signals show,
whether an existing linter plausibly already covers the request, whether the
pattern is expressible as a simple static ast-grep rule, and the resulting
confidence that the request is locally solvable. The destination SHALL be emitted
only after this rationale, and SHALL follow from it.

#### Scenario: Rationale precedes the route decision

- **WHEN** the agent follows `route` to classify a request
- **THEN** it SHALL produce a written rationale covering the detection signals,
  existing-linter coverage, ast-grep expressibility, and local-solvability
  confidence
- **AND** it SHALL name the destination (`existing`, `static`, or `remote`) only
  after that rationale

#### Scenario: Route is not named before reasoning

- **WHEN** the agent has not yet articulated its reasoning
- **THEN** the recipe SHALL NOT permit committing to a destination
- **AND** the destination SHALL be a conclusion of the rationale, not asserted
  ahead of it

### Requirement: Route commits to the believed-correct path on reasonable confidence

The `route` recipe SHALL determine the destination upfront from `detect` signals
and the user's intent, committing to the path it believes is correct. The bar to
commit to a local path SHALL be **reasonable confidence**, not certainty. Routing
distinguishes three states: reasonable confidence the request IS locally solvable
selects a local path; reasonable belief the request is NOT locally solvable selects
`remote` directly, without first attempting a local rule; genuine inability to
judge either way is uncertainty, which SHALL be resolved by asking the user (see
the clarifying-question scenario) and SHALL NOT by itself select `remote`. The
recipe SHALL NOT use a deliberate local attempt-and-fail with no genuine belief of
success as the mechanism for choosing `remote`.

#### Scenario: Reasonably-confident-local commits locally without a justification probe

- **WHEN** `route` is reasonably confident the request fits an existing linter or
  a simple static ast-grep pattern
- **THEN** it SHALL select `existing` or `static` and proceed locally
- **AND** it SHALL NOT run a throwaway local attempt whose only purpose is to
  justify the choice

#### Scenario: Believed-not-local routes remote upfront

- **WHEN** `route` reasonably believes the request cannot be solved locally — a
  positive judgment, not mere inability to tell
- **THEN** it SHALL select `remote` directly
- **AND** it SHALL NOT manufacture a deliberate local failure to reach that
  decision

#### Scenario: Uncertainty biases toward asking, not toward login

- **WHEN** `route` cannot reasonably place a request as local or remote
- **THEN** it SHALL prefer clarifying with the user over defaulting to `remote`
- **AND** uncertainty alone SHALL NOT be treated as a reason to consume a
  generation via `remote`

### Requirement: A believed-local path that fails escalates only after confirmation

The `route` recipe SHALL treat try-verify-escalate as a legitimate failure
fallback: when it committed to a local path on reasonable confidence and the
authored rule then fails verification against the user's success/failure cases, it
SHALL surface the failure and SHALL obtain explicit user confirmation before
calling the Taskless service. The recipe SHALL NOT silently fall through from a
failed local attempt to a service call.

#### Scenario: Failed local attempt prompts before spending a generation

- **WHEN** a `static` rule the agent committed to fails verification
- **THEN** the recipe SHALL inform the user the local rule could not capture the
  cases
- **AND** SHALL state that generating via the Taskless service uses a generation
  and requires login
- **AND** SHALL call the service only after the user confirms

#### Scenario: No silent fall-through to the service

- **WHEN** a believed-local attempt fails
- **THEN** the recipe SHALL NOT invoke `remote` / the service without an explicit
  user confirmation step

### Requirement: Existing recipe authors in the detected linter's dialect

The CLI SHALL provide a `create-legacy-rule` help recipe that instructs the agent to solve a request with a linter already detected in the repository, in that tool's own dialect. The recipe SHALL direct the agent to look first for a rule the tool already ships, and to write a new custom rule only from the repository's own existing rules for that linter. The recipe MAY carry a short, curated, linked list of rule sources, such as a tool's catch-all rules or a set of well-known plugins. It SHALL NOT embed a catalog of individual linter rules.

The recipe is named for the artifact it produces. "Existing" described the repository's state rather than the rule being written, which is not something an agent can address by name.

#### Scenario: Repo-first knowledge sourcing

- **WHEN** the agent follows `create-legacy-rule` to write a new custom rule
- **THEN** it SHALL read the repository's own rules for that linter before consulting any external source

#### Scenario: A shipped rule is looked for first

- **WHEN** the agent follows `create-legacy-rule`
- **THEN** it SHALL establish whether a rule the tool already ships solves the request before writing anything new

### Requirement: Static recipe authors a verified local ast-grep rule

The CLI SHALL provide a `create-sg-rule` help recipe that instructs the agent to author a
local ast-grep rule on-device, without calling the Taskless service, and to
verify it against the user's success and failure cases before reporting success.
The recipe SHALL produce the canonical on-disk rule shape and paths used by remote
generation so that `check`, `improve`, and `validate` see a single dialect.

The recipe SHALL be named for the artifact it produces rather than for a trust tier. "Static" describes when a rule runs, which is a different axis from which engine enforces it, and naming the ast-grep authoring path after the tier taught the conflation that engine selection exists to correct.

#### Scenario: Local authoring without the service

- **WHEN** the agent follows `create-sg-rule`
- **THEN** it SHALL write the rule on-device without requiring login or the
  Taskless API

### Requirement: Remote recipe collects inputs and delegates to the service

The CLI SHALL provide a `create-remote-rule` help recipe that instructs the agent to gather the inputs required to call the Taskless service and to invoke the existing rule generation backend, which runs the service-side classifier and returns either a static or a runtime rule. The recipe SHALL require authentication and SHALL NOT itself decide static versus runtime.

#### Scenario: The remote recipe requires authentication

- **WHEN** the agent follows `create-remote-rule` while logged out
- **THEN** the recipe SHALL direct the agent to `auth` rather than calling the service

### Requirement: Available code context outranks the phrasing of the request

Where code or diff context is available, `route` SHALL weigh the concrete syntactic form present in the repository above the wording of the request, since the same request routes differently depending on the form the code actually takes.

This bound the standalone engine-selection topic. That topic is gone, but the reasoning is not — it now binds the place the decision is actually made.

#### Scenario: Concrete form changes the engine

- **WHEN** a rule is statically correlatable in the form the repository actually contains
- **THEN** `route` selects `create-sg-rule`
- **AND WHEN** the equivalent rule requires normalizing a captured value to match a declaration elsewhere
- **THEN** it selects a runtime destination, despite an identically phrased request

### Requirement: Ambiguity resolves to an engine known to be available

When no engine is clearly indicated, `route` SHALL direct the reader to choose an engine whose availability can be asserted in the situation at hand, and to give that availability as the reason for the call. It SHALL NOT name a fixed fallback engine. Both `sg` and `vale` ship as platform binaries, so either can be the missing one on an unsupported architecture or where an install was blocked; server-side the constraint is different again, `sg` being the only ungated route. A named default is wrong in whichever of those situations it failed to anticipate, which is why the requirement is stated as a property rather than as a fact about any one engine.

#### Scenario: Ambiguous request resolves to an assertably available engine

- **WHEN** the available context does not disambiguate which engine can enforce a rule
- **THEN** `route` selects an engine whose availability it can assert, and states that availability as the reasoning that made the call close

#### Scenario: The default is never an unavailable engine

- **WHEN** an engine is unavailable in the current environment, such as the Vale binary being absent
- **THEN** the ambiguity default SHALL NOT name it

### Requirement: Trust tier is not an engine-selection input

Engine reasoning SHALL NOT treat login, reconciliation, or signing as inputs to the engine choice: `sg` and `vale` are both static-tier, and only `runtime` carries those concerns, so trust tier is a distinct axis from which engine can express a rule.

#### Scenario: Trust tier is not an engine-selection input

- **WHEN** the reasoning distinguishes `sg` from `vale`
- **THEN** it does so on the prose-versus-structure axis, not on any auth, reconcile, or signing property, since both are static-tier

### Requirement: Engine reasoning lives in route and in each destination

The engine criterion SHALL be stated once, in `route`'s destination table, which is where the comparison between engines is made. It SHALL NOT be stated in a separate chooser topic, and SHALL NOT be restated in the destination recipes.

One statement is the point. A criterion copied into each destination is five copies of one test, and the first edit to any of them is a divergence nobody notices — the drift this merge exists to remove, reappearing one level down. Destinations orient the reader to their own scope instead, which needs nothing about the other engines.

#### Scenario: The comparison lives in one place

- **WHEN** the embedded recipe set is inspected
- **THEN** exactly one recipe SHALL state the criterion distinguishing the engines from each other

#### Scenario: No separate chooser topic exists

- **WHEN** the embedded recipe set is inspected
- **THEN** there SHALL be no topic whose only purpose is selecting among engines

### Requirement: Route states each local engine's reach from the pinned engine versions

The `route` recipe SHALL state what each local engine can actually read, so
that an agent choosing between `create-sg-rule`, `create-vale-rule`, and the
runtime destinations is not left to guess whether an engine parses the language
in front of it.

The recipe SHALL state, for the ast-grep engine, the set of languages the
pinned ast-grep release parses, spelled as a rule's `language:` field must
spell them. It SHALL state, for the Vale engine, that Vale treats a file
according to its extension in tiers — markup, comment text only, and a
plaintext fallback that lints an unparsed file as whole-file prose — and that a
set of formats fails rather than lints because Vale delegates their parse to an
external converter this CLI does not ship. The recipe SHALL state that such a
failure aborts the entire Vale pass rather than skipping the offending file.

These statements SHALL be **derived from the pinned engine versions rather
than transcribed into the recipe text**. The recipe SHALL carry substitution
markers resolved at render time from constants that name the engine version
they were taken from, and those constants SHALL be pinned to the engines'
observable behaviour by tests that invoke the engine binaries. A transcribed
list would go stale on the next engine bump with nothing to detect it, and a
stale claim about engine reach is more harmful than no claim, because an agent
acts on it.

The recipe SHALL NOT treat a language absent from both engines' reach as
automatically requiring the runtime tier. It SHALL direct the agent to consider
`create-legacy-rule` first, since a linter the repository already runs may
cover the language, and that destination requires no login.

The recipe SHALL distinguish an engine's reach from an engine's availability.
Reach is a property of the pinned engine version; availability is a property of
the host on which the CLI is running, and a language within reach is still
unusable where the engine's platform binary did not resolve.

#### Scenario: Route names ast-grep's languages

- **WHEN** the rendered `route` recipe is read
- **THEN** it SHALL name the languages the pinned ast-grep release parses, including `Yaml`
- **AND** an agent SHALL be able to conclude from it that a rule over a GitHub Actions workflow is expressible as an `sg` rule

#### Scenario: Route names Vale's tiers and its unreadable formats

- **WHEN** the rendered `route` recipe is read
- **THEN** it SHALL name the extensions Vale parses as markup, the extensions where Vale lints comment text only, and the plaintext fallback that applies to everything else
- **AND** it SHALL name the formats whose parse Vale delegates to an absent external converter
- **AND** it SHALL state that one such file fails the whole Vale pass rather than only itself

#### Scenario: The reach statements carry no unresolved marker

- **WHEN** the `route` recipe is rendered
- **THEN** no `%(…)s` substitution marker SHALL remain in the text an agent receives

#### Scenario: A bumped engine cannot leave the recipe stale

- **WHEN** an engine binary is upgraded to a version whose reach differs from the constants the recipe renders
- **THEN** a vendor-contract test that invokes the engine SHALL fail
- **AND** the recipe SHALL NOT be able to state the superseded reach without that failure

#### Scenario: An unreachable language is not routed to runtime by default

- **WHEN** the rule's language appears in neither engine's reach
- **THEN** `route` SHALL direct the agent to consider `create-legacy-rule` before escalating to a runtime destination

### Requirement: Route omits remote generation when no GitHub owner is identifiable

`route` SHALL NOT offer remote rule generation as a destination when no GitHub owner can be identified for the project. It SHALL state why the path is unavailable, so a reader can tell an unavailable capability from an overlooked option.

#### Scenario: No GitHub owner

- **WHEN** an agent runs `route` in any of the three no-remote populations
- **THEN** remote generation SHALL NOT appear among the offered destinations
- **AND** the reason SHALL be stated

#### Scenario: A GitHub owner is present

- **WHEN** an agent runs `route` in a repository with a GitHub `origin`
- **THEN** remote generation SHALL remain available as a destination

#### Scenario: The availability test has one source

- **WHEN** `route` determines whether remote generation is available
- **THEN** it SHALL rely on the `ghOwner` reported by `info` rather than re-deriving the remote independently

### Requirement: Route applies the legacy ladder in order

For a request in a repository where `detect --json` reports a linter, the `route` recipe SHALL apply these steps in order and stop at the first that solves the request:

1. A rule the detected linter already ships, including its catch-all rules, solves it.
2. The repository has five or more of its own custom rules for that linter, and a new one modeled on them is maintainable.
3. A Taskless static rule.
4. A Taskless runtime rule.

Step 1 SHALL be taken whenever a detected linter could host the rule, regardless of how much custom configuration the repository has. Step 2 SHALL NOT be taken below the five-rule threshold.

#### Scenario: A shipped rule wins over a Taskless rule

- **WHEN** a detected linter ships a rule that solves the request
- **THEN** `route` SHALL name `create-legacy-rule` for that linter

#### Scenario: No shipped rule and no examples falls to Taskless

- **WHEN** no shipped rule solves the request AND the repository has fewer than five custom rules for any linter that could host it
- **THEN** `route` SHALL continue to a Taskless destination

### Requirement: Route describes each detected linter

The `route` recipe SHALL include, for each linter `detect` reports that can host a legacy rule, one paragraph saying what the tool is for, what the agent always checks first in it, and the recipe command to fetch for it. The paragraphs SHALL be rendered when the recipe is served, and SHALL appear only for linters detected in the repository.

A detected tool that can host a legacy rule and has no paragraph SHALL be named in the recipe with the command to fetch the generic recipe for it, and the recipe SHALL state that steps 1 and 2 of the legacy ladder still apply to it. `route` SHALL NOT state or imply that a linter `detect` reported is absent. Formatters and Taskless's own engines are not legacy hosts and SHALL NOT be named this way.

When the recipe is rendered from a scan, it SHALL state that `detect` recognizes a fixed list of tools, so the repository may run others.

#### Scenario: Only detected linters are described

- **WHEN** `detect` reports Ruff and no other linter
- **THEN** the served `route` recipe SHALL contain the Ruff paragraph
- **AND** SHALL NOT contain a paragraph for any other linter

#### Scenario: A tool with no legacy recipe gets no paragraph

- **WHEN** `detect` reports only `prettier`
- **THEN** the served `route` recipe SHALL contain no linter paragraph

#### Scenario: Oxlint is described when detected

- **WHEN** `detect` reports `oxlint` and no other linter
- **THEN** the served `route` recipe SHALL contain the Oxlint paragraph
- **AND** SHALL NOT say that no linter was found

#### Scenario: A detected linter with no paragraph is still named

- **WHEN** `detect` reports `eslint` and `stylelint`
- **THEN** the served `route` recipe SHALL contain the ESLint paragraph
- **AND** SHALL name `stylelint` with the command to fetch `create-legacy-rule` for it

#### Scenario: A formatter is not offered as a legacy destination

- **WHEN** `detect` reports `eslint` and `prettier`
- **THEN** the served `route` recipe SHALL NOT name `prettier` as a linter to fetch a recipe for

#### Scenario: golangci-lint is described when detected

- **WHEN** `detect` reports `golangci-lint` and no other linter
- **THEN** the served `route` recipe SHALL contain the golangci-lint paragraph, naming `forbidigo` and `depguard` as its catch-alls
- **AND** SHALL NOT list golangci-lint among the tools with no guide of their own

### Requirement: Route asks the user only when the ladder does not decide

The `route` recipe SHALL present the viable options to the user with their
trade-offs, rather than silently selecting one, whenever more than one destination
genuinely fits a request. The order of the legacy ladder SHALL decide between a
legacy rule and a Taskless rule, so that pair SHALL NOT be posed as a choice. The
trade-off framing SHALL note that `remote` consumes a generation and requires
login, so it is appropriate when a request cannot be solved locally rather than as
a default.

#### Scenario: A legacy rule and a static rule are not posed as a choice

- **WHEN** the repository has a detected linter that ships a rule solving the
  request AND the pattern is also a clean local static ast-grep rule
- **THEN** `route` SHALL name the legacy destination without asking the user to
  choose between it and `create-sg-rule`

#### Scenario: Trade-off framing names the generation cost of remote

- **WHEN** `route` presents options that include `remote`
- **THEN** it SHALL state that `remote` consumes a generation and requires login
- **AND** SHALL frame `remote` as the path for what cannot be solved locally
