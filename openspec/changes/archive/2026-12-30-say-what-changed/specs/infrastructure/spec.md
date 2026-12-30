## ADDED Requirements

### Requirement: The bump publishes a digest of each release

`pnpm bump` SHALL add an entry for the version being released to `tasklessChanges` in `packages/cli/package.json`, built from that version's CHANGELOG section, so that npm serves it with the version manifest. An entry SHALL hold the version, the breaking changes, up to three other headlines, and a count of the rest, as plain text. A changelog paragraph SHALL count as breaking when it opens with `**Breaking:**`. The script SHALL warn, and SHALL NOT fail, when a paragraph opens with bold text that mentions a breaking change without that marker. An entry already present SHALL be left as it is. The digest SHALL keep the 20 most recent releases.

#### Scenario: A release gains an entry

- **WHEN** `pnpm bump` applies changesets that release a new version
- **THEN** the first `tasklessChanges` entry SHALL be that version
- **AND** SHALL hold each paragraph marked `**Breaking:**`

#### Scenario: A re-run changes nothing

- **WHEN** the digest already has an entry for the current version
- **THEN** the script SHALL leave `package.json` as it is
