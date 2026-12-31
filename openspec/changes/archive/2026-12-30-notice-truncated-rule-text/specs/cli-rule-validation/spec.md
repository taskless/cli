## ADDED Requirements

### Requirement: Validate notices rule text YAML dropped as a comment

`validate` SHALL report a notice when the unquoted value of a field a finding shows is followed by a YAML comment on the same line, because the comment may be text the author meant to keep. The fields are `message` and `note` for an `sg` rule, and `message` and `description` for a `vale` rule. Each notice SHALL name the field, the text that was kept, and the text that was dropped, and SHALL say to quote the value. `verify` runs `validate` first, and SHALL carry the same notices.

The notice SHALL NOT fail the rule and SHALL NOT affect the exit code: a trailing comment is legal YAML. A quoted value, a block scalar, a `#` with no whitespace before it, and a comment on a later line SHALL draw no notice.

#### Scenario: An sg message is cut short

- **WHEN** an `sg` rule declares `message: Do not add #private fields here`
- **THEN** `validate` SHALL report the rule as valid
- **AND** the rule SHALL carry a notice naming `message`, the kept text `Do not add`, and the dropped text `#private fields here`

#### Scenario: A Vale message is cut short

- **WHEN** a `vale` rule declares `message: Avoid #hashtags`
- **THEN** `validate` SHALL report the rule as valid
- **AND** the rule SHALL carry a notice naming `message` and the kept text `Avoid`

#### Scenario: Verify carries the notice

- **WHEN** `verify` runs the tests of a valid `sg` or `vale` rule whose message is cut short
- **THEN** the rule SHALL carry the notice `validate` reports for it
- **AND** the notice SHALL NOT change the rule's verdict

#### Scenario: A quoted message draws no notice

- **WHEN** a rule declares `message: "Do not add #private fields here"`
- **THEN** the rule SHALL carry no notice about dropped text
