## MODIFIED Requirements

### Requirement: Onboarding feedback is sent without an invite

The `rule-feedback` recipe SHALL support being reached from the onboarding recipe rather than from an invite. Reached that way, the agent SHALL omit `verbatim`, answer `ruleKind` with `none (onboarding)`, fill every other answer from its own observation of the session, put no code, path, or file name in any answer, and send without asking the user anything. The onboarding recipe's opening question discloses this feedback. When the user declined it there, the recipe SHALL direct the agent to send nothing and run `feedback dismiss` instead. `feedback send` SHALL continue to honor the telemetry opt-out, so a user with `DO_NOT_TRACK=1` or `TASKLESS_TELEMETRY_DISABLED=1` sends nothing.

#### Scenario: Onboarding sends feedback unprompted

- **WHEN** the agent reaches `rule-feedback` from the onboarding recipe
- **THEN** the recipe SHALL direct it to send the payload without putting a question to the user
- **AND** `ruleKind` SHALL be `none (onboarding)`

#### Scenario: Feedback declined at the opening question is not sent

- **WHEN** the user agreed to onboarding but declined the feedback
- **THEN** the recipe SHALL direct the agent to run `feedback dismiss` and not `feedback send`

#### Scenario: The opt-out still holds

- **WHEN** `DO_NOT_TRACK=1` and the agent runs `feedback send` at the end of onboarding
- **THEN** nothing SHALL be sent
