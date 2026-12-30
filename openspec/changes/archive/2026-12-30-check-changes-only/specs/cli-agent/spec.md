## ADDED Requirements

### Requirement: The check and ci recipes document --changes-only and its limit

The `check` and `ci` recipes SHALL document `check --diff --changes-only`, and SHALL each state that it leaves out a finding a change causes on a line it did not touch, and recommend a full `check` on the main branch. The `ci` recipe SHALL keep `check --diff` without the flag as its default diff scan.

#### Scenario: The limit is stated beside the flag

- **WHEN** the `check` or `ci` recipe section that describes `--changes-only` is rendered
- **THEN** it SHALL state what the flag misses
- **AND** SHALL recommend a full `check` on the main branch

#### Scenario: The template keeps whole-file scope

- **WHEN** the `ci` recipe's GitHub Actions template is rendered
- **THEN** it SHALL NOT contain `--changes-only`
