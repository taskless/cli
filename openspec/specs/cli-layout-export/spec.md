# cli-layout-export Specification

## Purpose

The rule layout published as data rather than as knowledge a consumer copies. Where a rule lives, and what shape it has, can be read instead of transcribed.

## Requirements

### Requirement: The rule layout is published as data

The CLI SHALL publish its rule-layout table — the known engines, each engine's rule file, config
file and captures directory, and the rules and tests directory names — as an importable module,
so that a service building a rule payload validates against the table rather than transcribing it.

A shape documented in prose drifts: the same layout was described in seven stale code comments and
in the runtime-execution spec, all naming a pre-migration path. A shape published as data does not.

#### Scenario: The layout is importable

- **WHEN** a consumer imports the published layout entry
- **THEN** it SHALL receive the engine list and each engine's layout as values
- **AND** the values SHALL be the same ones the CLI itself dispatches on

### Requirement: The published layout carries no CLI runtime

The published entry SHALL NOT reach the filesystem, the network, telemetry, or the command tree,
so a Worker can import it. This SHALL be enforced by the build — the published chunk graph is
checked at build time, failing the build rather than relying on review — matching how the prompts
entry is already constrained.

#### Scenario: A runtime import fails the build

- **WHEN** the published layout graph reaches a host capability
- **THEN** the build SHALL fail
- **AND** the artifact SHALL NOT be emitted

### Requirement: The shapes a consumer parses are published as data

The CLI SHALL publish the schemas describing its `--json` output as an
importable module, so that a consumer parsing that output validates against the
schema the CLI emits from rather than transcribing it into a hand-written type.

This is the layout table's argument applied to the other half of the contract. A
consumer of `verify --json` today writes its own interface for the envelope, and
a hand-written interface is a copy that nothing checks: the CLI can add a field,
change a field's meaning, or rename an error code, and the copy stays confidently
wrong until something downstream misbehaves.

The published module SHALL carry no host capability. A schema is data, and a
consumer wanting to know the shape of the CLI's output SHALL NOT thereby acquire
a dependency on the filesystem, a process spawn, or the command tree.

The CLI SHALL remain the execution surface. Publishing the shapes does not
publish the operations: a consumer runs `taskless verify --json` and parses the
result, and no function that performs verification is exported.

#### Scenario: A consumer parses verify output against the published schema

- **WHEN** a consumer runs `taskless verify --json` and parses its output
- **THEN** the schema that output was produced against SHALL be importable
- **AND** parsing SHALL fail loudly on output the schema does not describe, rather than silently yielding a partially-typed value

#### Scenario: The schema module reaches no host capability

- **WHEN** the package is built
- **THEN** the schema entry's import graph SHALL reach no filesystem, process, or network capability
- **AND** it SHALL NOT reach the CLI entry

### Requirement: The ast-grep rule schema is published as data

The CLI SHALL publish the ast-grep rule schema it validates rules against as an importable entry, `@taskless/cli/ast-grep-rule-schema`, so that a host generating ast-grep rules teaches and checks the same rule format `validate` enforces rather than a copy from another ast-grep release.

The rule shape SHALL have one source inside the package: a zod schema generated from ast-grep's own `rule.json` for the pinned release. `validate` SHALL parse with it, and every JSON Schema the CLI hands out SHALL be compiled from it, keeping upstream's definition names. The vendored `rule.json` SHALL be read only by the generator and the tests that measure its output.

The entry SHALL publish the schema as zod and as JSON Schema, each in two forms: with the Taskless constraints folded in (as `validate` applies it), and with no Taskless additions, for tooling that cannot read `if`/`then`. It SHALL publish the type the zod schema parses to, the function that adds the constraints to the JSON Schema, the check that reports a `regex` without a `kind` (the constraint the upstream forms drop), and the ast-grep version every form comes from.

The entry SHALL carry no host capability, enforced by the build in the same way as the other library entries, so a Worker can import it.

#### Scenario: A host reads the schema validate applies

- **WHEN** a consumer imports `astGrepRuleJsonSchema` from the entry
- **THEN** it SHALL be the same schema `validate` checks rules against, including the `sg-regex-needs-kind` `if`/`then` on `$defs.SerializableRule` and `$defs.Relation`

#### Scenario: A host whose tooling cannot read if/then

- **WHEN** a consumer imports `upstreamAstGrepRuleJsonSchema`
- **THEN** it SHALL be ast-grep's schema compiled from the zod schema, carrying no `if`/`then` and no Taskless definition
- **AND** `findRegexWithoutKind` SHALL report every rule object the constrained schema would reject for `sg-regex-needs-kind`

#### Scenario: The compiled schema says what upstream's says

- **WHEN** the package is built from a vendored ast-grep `rule.json`
- **THEN** the JSON Schema compiled from the generated zod schema SHALL carry the same definitions under the same names, and the same properties, constraints and annotations, differing from upstream's only in spelling

#### Scenario: A host parses with zod

- **WHEN** a consumer imports `astGrepRuleSchema` or `upstreamAstGrepRuleSchema`
- **THEN** it SHALL receive the zod schema the JSON Schemas are compiled from, with and without the Taskless constraints, and its parsed type SHALL be the published `AstGrepRule`

#### Scenario: The schema names its ast-grep version

- **WHEN** a consumer reads `AST_GREP_VERSION` from the entry
- **THEN** it SHALL equal the ast-grep release the CLI runs, and the release the vendored schema was fetched from

#### Scenario: The entry reaches no host capability

- **WHEN** the package is built
- **THEN** the entry's import graph SHALL reach no filesystem, process, or network capability and SHALL NOT reach the CLI entry
