## ADDED Requirements

### Requirement: Check counts what a newer CLI breaks

When the out-of-date notice names the cli part and a usable digest was read, on the same terms as `taskless agent ok`, the notice SHALL carry one more sentence. It SHALL say how many breaking changes are listed since the running version, and that `<invocation> agent ok` says what changed. With none, it SHALL say that no breaking changes are listed. The sentence SHALL come before the fixing command, so the command stays last in its step, and the notice SHALL remain a single line. It SHALL NOT contain any text from the digest. With no usable digest, the notice SHALL be unchanged.

#### Scenario: Breaking changes are counted

- **WHEN** `taskless check` runs outside CI and a newer CLI lists two breaking changes
- **THEN** the notice SHALL say that 2 breaking changes are listed since the running version
- **AND** SHALL name `<invocation> agent ok`
- **AND** SHALL contain no line break

#### Scenario: No digest leaves the notice alone

- **WHEN** `taskless check` runs outside CI, a newer CLI is published, and its digest cannot be read
- **THEN** the notice SHALL be the one published without a digest
