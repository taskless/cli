## ADDED Requirements

### Requirement: A reference stub's recovery line says any launcher works

A reference stub's recovery instruction SHALL follow the sentence naming the restore command with a second sentence saying that the launcher the user installed Taskless with works in place of `npx`, naming `pnpm dlx`, `yarn dlx` and `bunx`. The sentence SHALL be the same in every build and SHALL name no version and no machine, so that it does not vary per release or per installer. The sentence naming the restore command SHALL be unchanged by it.

An install that finds a stub whose recovery instruction lacks this sentence SHALL rewrite that stub once. Detection SHALL NOT depend on the build that wrote the stub.

#### Scenario: A new stub names the launchers

- **WHEN** the CLI writes a skill stub
- **THEN** its recovery instruction SHALL say that `pnpm dlx`, `yarn dlx` and `bunx` work in place of `npx`

#### Scenario: A stub with the one-sentence recovery line is rewritten once

- **WHEN** an install finds a stub whose recovery instruction names a restore command but not the launchers
- **THEN** the install SHALL rewrite that stub
- **AND** a subsequent install SHALL leave it untouched
