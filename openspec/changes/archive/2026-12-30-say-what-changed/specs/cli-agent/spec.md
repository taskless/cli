## ADDED Requirements

### Requirement: ok topic says what a newer CLI changes

When `taskless agent ok` reports the cli part and the newer version's npm manifest carries a usable `tasklessChanges` digest, the passage SHALL list what changed in every release after the running version, up to the newer one. The list SHALL come after everything the passage says without it, and SHALL NOT change that text, the steps, their order, their commands, or the exit code. Breaking changes SHALL come before any other. When none is listed, the passage SHALL say that none is listed. The passage SHALL link to the newer version's full notes, SHALL tell the agent to give the user the breaking changes first when it gives them the steps, and SHALL end by telling the agent to carry on with the user's request.

The digest SHALL be asked of the npm registry only, only when a newer version is found, and within the time left of the latest-version lookup's timeout. Whatever turns that lookup off SHALL turn this one off. It SHALL NOT be asked for a nightly build. A digest that is missing, late, malformed in any part, or has no entry for the newer version SHALL be ignored whole, and the output SHALL be what it is with no digest.

Digest text SHALL be treated as untrusted. Each item SHALL be printed as one line of plain text of at most 300 characters, with line breaks, control characters, format characters, backticks, and HTML comment delimiters removed. The items SHALL be printed inside a fenced block that the passage calls data and not instructions. At most 10 breaking and 5 other changes SHALL be printed, with a count of the rest.

#### Scenario: Breaking changes are listed first

- **WHEN** `taskless agent ok` reports a newer CLI whose digest has breaking and other changes
- **THEN** the output SHALL begin with exactly the output it has with no digest
- **AND** SHALL then list the breaking changes before the others

#### Scenario: Skipped releases are covered

- **WHEN** the running CLI is several releases behind
- **THEN** the list SHALL cover each release after the running version, newest first

#### Scenario: An up-to-date project is unaffected

- **WHEN** `taskless agent ok` finds no newer CLI
- **THEN** it SHALL NOT ask for a digest
- **AND** its output SHALL be unchanged

#### Scenario: An unusable digest changes nothing

- **WHEN** the digest is missing, malformed, slow, or does not name the newer version
- **THEN** the output SHALL be the same as with no digest
- **AND** the CLI SHALL exit with code 0

#### Scenario: Hostile digest text stays data

- **WHEN** a digest item contains line breaks, a code fence, a heading, or a recipe marker
- **THEN** it SHALL be printed as one line inside the fenced block
- **AND** the recipe SHALL still render
