## ADDED Requirements

### Requirement: The ast-grep rule schema is published as data

The CLI SHALL publish the ast-grep rule JSON Schema it validates rules against as an importable entry, `@taskless/cli/ast-grep-rule-schema`, so that a host generating ast-grep rules teaches and checks the same rule format `validate` enforces rather than a copy from another ast-grep release.

The entry SHALL publish the schema in two forms: with the Taskless constraints folded in (as `validate` applies it), and as the vendored upstream schema with no Taskless additions, for tooling that cannot read `if`/`then`. It SHALL publish the function that adds the constraints, the check that reports a `regex` without a `kind` (the constraint the upstream form drops), and the ast-grep version both forms come from.

The entry SHALL carry no host capability, enforced by the build in the same way as the other library entries, so a Worker can import it.

#### Scenario: A host reads the schema validate applies

- **WHEN** a consumer imports `astGrepRuleJsonSchema` from the entry
- **THEN** it SHALL be the same schema `validate` checks rules against, including the `sg-regex-needs-kind` `if`/`then` on `$defs.SerializableRule` and `$defs.Relation`

#### Scenario: A host whose tooling cannot read if/then

- **WHEN** a consumer imports `upstreamAstGrepRuleJsonSchema`
- **THEN** it SHALL be the vendored upstream schema, carrying no `if`/`then` and no Taskless definition
- **AND** `findRegexWithoutKind` SHALL report every rule object the constrained schema would reject for `sg-regex-needs-kind`

#### Scenario: The schema names its ast-grep version

- **WHEN** a consumer reads `AST_GREP_VERSION` from the entry
- **THEN** it SHALL equal the ast-grep release the CLI runs, and the release the vendored schema was fetched from

#### Scenario: The entry reaches no host capability

- **WHEN** the package is built
- **THEN** the entry's import graph SHALL reach no filesystem, process, or network capability and SHALL NOT reach the CLI entry
