## MODIFIED Requirements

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
