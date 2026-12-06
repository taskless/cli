## MODIFIED Requirements

### Requirement: Rules subcommand group exists

The CLI SHALL expose the rule operations under the `rule` (singular) subcommand group. The user-facing surface SHALL be `taskless rule create`, `taskless rule improve`, `taskless rule delete`, and `taskless rule meta`. Rule validation is not part of this group — it is addressed by path through the top-level `validate` and `verify` commands, specified by the `cli-rule-validation` capability. The internal source filename (`packages/cli/src/commands/rules.ts`) MAY remain plural — only the user-visible subcommand name changes.

The previous plural form `taskless rules <subcommand>` SHALL NOT work in v0.7.0 — there is no compatibility alias.

#### Scenario: Singular subcommand registers correctly

- **WHEN** a user runs `taskless rule create --from=req.json`
- **THEN** the CLI SHALL invoke the rule-create handler

#### Scenario: Plural subcommand is no longer recognized

- **WHEN** a user runs `taskless rules create --from=req.json`
- **THEN** the CLI SHALL exit with an error indicating the subcommand is unknown
- **AND** the error message SHOULD suggest `taskless rule create`

### Requirement: Rules create reads request from stdin

The `taskless rule create` command SHALL accept a `--from=<file>` flag specifying a JSON file containing the rule request. (Note: previously named `rules create`; renamed to singular.)

#### Scenario: rule create with --from file

- **WHEN** a user runs `taskless rule create --from=.taskless/.tmp-rule-request.json --json`
- **THEN** the CLI SHALL read the JSON file and submit it to the API

### Requirement: Rules create requires authentication

`taskless rule create` SHALL require authentication unless the new `--anonymous` flag is set. When `--anonymous` is set, the command SHALL invoke the local-only flow (see "Rule create supports anonymous local-only flow" below) instead of submitting to the API. (Renamed to singular; new anonymous branch.)

#### Scenario: rule create without --anonymous requires auth

- **WHEN** a user runs `taskless rule create --from=req.json` without being logged in
- **THEN** the CLI SHALL exit with code 1 and an `AUTH_REQUIRED` error

#### Scenario: rule create --anonymous skips auth

- **WHEN** a user runs `taskless rule create --from=req.json --anonymous` without being logged in
- **THEN** the CLI SHALL invoke the local-only flow without checking auth

### Requirement: Rule generation tolerates transient service failures

While `taskless rule create` or `taskless rule improve` polls a submitted request, and while it
fetches the rules that request produced, an `unavailable` outcome marked `retryable` (a network
failure, `408`, `429`, or a `5xx`) SHALL NOT end the command. The CLI SHALL report the failure as
progress and try again after the poll interval, and SHALL give up only after 8 such outcomes in a
row. Any other answer SHALL reset that count. A non-retryable `unavailable` (an undocumented `4xx`
or a malformed body), a documented `error`, a refusal, or a `401` SHALL still fail on the first
occurrence. When the CLI gives up, the message SHALL name the request id, SHALL say the request
was not cancelled and may still complete, and SHALL name the `--resume` command that picks it up
again. All rules SHALL still be fetched before any is written, so a fetch that gives up writes
nothing.

#### Scenario: A transient run is ridden out

- **WHEN** polling answers `503`, `429`, and a network failure before reaching `generated`
- **THEN** the CLI SHALL keep polling and deliver the rules
- **AND** SHALL have submitted exactly one request

#### Scenario: Persistent failure gives up without implying a resubmit

- **WHEN** polling answers a retryable failure 8 times in a row
- **THEN** the CLI SHALL fail with `NETWORK_ERROR`
- **AND** the message SHALL name the request id, say it may still complete, and name
  `taskless rule <create|improve> --resume=<requestId>`

#### Scenario: An answer in between resets the count

- **WHEN** polling answers 7 retryable failures, then `building`, then 7 more, then `generated`
- **THEN** the CLI SHALL deliver the rules

#### Scenario: A non-retryable failure fails at once

- **WHEN** polling answers an undocumented `4xx`, or `401`
- **THEN** the CLI SHALL fail on that answer without polling again

#### Scenario: Fetching a generated rule is retried the same way

- **WHEN** `GET /cli/api/v2/rule/{ruleId}` answers a retryable failure 8 times in a row
- **THEN** the CLI SHALL fail with `NETWORK_ERROR`, write no rules, and name the `--resume` command

### Requirement: Rules create and improve resume a submitted request

`taskless rule create` and `taskless rule improve` SHALL accept `--resume=<requestId>`, the request
id a previous run of the same command printed. With it, the CLI SHALL NOT submit anything: it SHALL
poll that request and fetch, verify, and write what it produced exactly as it would have after
submitting it, and SHALL report the same output, with `requestId` set to the resumed id.
`--resume` SHALL NOT be combined with `--from`, and its value SHALL be a UUID; either mistake SHALL
fail with `INVALID_INPUT` before any service call.
A `requestId` the service returns from submit or iterate SHALL also be a UUID, since the CLI prints
it inside a `--resume` command an agent is told to run; any other value SHALL be treated as an
invalid response body and SHALL NOT be printed.

#### Scenario: A resumed request is not resubmitted

- **WHEN** a user runs `taskless rule create --resume=<requestId>` after a run that gave up on it
- **THEN** the CLI SHALL poll `GET /cli/api/v2/request/{requestId}` and write the produced rules
- **AND** SHALL NOT call `POST /cli/api/v2/request`

#### Scenario: Improve resumes without iterating again

- **WHEN** a user runs `taskless rule improve --resume=<requestId>`
- **THEN** the CLI SHALL NOT call `POST /cli/api/v2/rule/{ruleId}/iterate`

#### Scenario: --resume with --from is refused

- **WHEN** a user runs `taskless rule create --resume=<requestId> --from=req.json`
- **THEN** the CLI SHALL fail with `INVALID_INPUT` without calling the service

#### Scenario: A server-authored request id is never put on a command line

- **WHEN** submit answers `200` with a `requestId` that is not a UUID, such as `x; rm -rf ~`
- **THEN** the CLI SHALL fail with `NETWORK_ERROR` as an invalid response body
- **AND** SHALL NOT print that value or poll it

#### Scenario: A rule id is not a request id

- **WHEN** a user runs `taskless rule improve --resume=no-eval-3fa9c21b`
- **THEN** the CLI SHALL fail with `INVALID_INPUT` without calling the service

### Requirement: Rules improve reads request from file

`taskless rule improve` SHALL accept a `--from=<file>` flag specifying a JSON file containing the
iterate request `{ ruleId, guidance, references? }`, where `ruleId` is the rule's directory name
under `.taskless/rules/<engine>/`, the id v2 addresses a rule by. (Renamed to singular.)

#### Scenario: The request is read from the named file

- **WHEN** a user runs `taskless rule improve --from=request.json`
- **THEN** the CLI SHALL read the iterate request from that file

#### Scenario: The rule id is the directory name

- **WHEN** the request names `ruleId: "no-eval-3fa9c21b"`
- **THEN** the CLI SHALL iterate the rule at `.taskless/rules/<engine>/no-eval-3fa9c21b/`

### Requirement: Rule create supports anonymous local-only flow

When `taskless rule create --anonymous` is invoked, the CLI SHALL execute the local-only rule-creation flow (previously implemented as the `taskless-create-rule-anonymous` skill body). The flow SHALL:

1. NOT submit any request to the Taskless API
2. Generate the ast-grep rule using local logic (Claude SDK, agent-driven generation, or whatever the migrated implementation prefers — see design.md)
3. Write the rule file to `.taskless/rules/sg/<id>/<id>.yml`
4. Write any generated test files into that rule's own directory, under `.taskless/rules/sg/<id>/tests/`
5. NOT write a metadata sidecar (neither does the API-backed branch: the
   service never populates the `meta` block a sidecar would be written from,
   so no branch of `rule create` has ever written one)
6. Return the same output format as the API-backed branch (paths to created files)

#### Scenario: rule create --anonymous skips API

- **WHEN** a user runs `taskless rule create --from=req.json --anonymous`
- **THEN** the CLI SHALL NOT make any HTTP request to the Taskless API
- **AND** SHALL produce a rule file under `.taskless/rules/`

#### Scenario: rule create --anonymous produces no metadata sidecar

- **WHEN** `taskless rule create --anonymous` succeeds
- **THEN** no file under `.taskless/rule-metadata/` SHALL be written for the new rule

### Requirement: Rule improve supports anonymous local-only flow

When `taskless rule improve --anonymous` is invoked, the CLI SHALL execute the local-only rule-improvement flow (previously implemented as the `taskless-improve-rule-anonymous` skill body). The flow SHALL:

1. NOT submit any request to the Taskless API iterate endpoint
2. Update the rule file in place using local logic
3. Support the validate feedback loop by exposing the top-level `validate` primitive that the agent invokes between edits
4. Return the same output format as the API-backed branch

#### Scenario: rule improve --anonymous skips API

- **WHEN** a user runs `taskless rule improve --from=iterate.json --anonymous`
- **THEN** the CLI SHALL NOT make any HTTP request to the Taskless API
- **AND** SHALL update the target rule file

**API contract.** The requirements below describe the service endpoints the
`rule` subcommands call. They are grouped by a bold line rather than a
heading: a second `##` inside this section ends it, and everything after it
stops being read as a requirement.

### Requirement: Rule-writing commands refuse a scaffold that is not current

`taskless rule create`, `taskless rule improve`, `taskless rule restore` and `taskless rule rollback` SHALL NOT migrate `.taskless/`. Before resolving identity or calling the service, each SHALL refuse a scaffold whose schema version is below the latest migration with `SCAFFOLD_MIGRATION_REQUIRED`, naming `taskless init`, and one whose version is above it with `SCAFFOLD_VERSION_MISMATCH`, unless `--allow-version-mismatches` (or `TASKLESS_ALLOW_VERSION_MISMATCHES`) is set. The refusal SHALL exit non-zero and be reported as the command reports any other error: on stderr, or as the `{ ok: false, code, message }` envelope under `--json`. A `.taskless/` that is absent SHALL still be created when the first rule is written, as before. `rule create --resume` and `rule improve --resume` SHALL refuse the same way.

#### Scenario: Rule create refuses a scaffold that is behind the CLI

- **WHEN** `.taskless/taskless.json` records a schema version below the latest migration and a user runs `taskless rule create --from=<path> --json`
- **THEN** stdout SHALL be the envelope `{ ok: false, code: "SCAFFOLD_MIGRATION_REQUIRED", message }`, and the message SHALL name `taskless init`
- **AND** the command SHALL NOT call the service
- **AND** SHALL leave every file under `.taskless/` as it was

#### Scenario: Rule improve, restore and rollback refuse the same way

- **WHEN** `.taskless/` is behind the CLI and a user runs `taskless rule improve`, `taskless rule restore <id>`, or `taskless rule rollback <id> <revision>`
- **THEN** the command SHALL exit non-zero with `SCAFFOLD_MIGRATION_REQUIRED`
- **AND** SHALL leave every file under `.taskless/` as it was

#### Scenario: Rule-writing commands refuse a scaffold newer than the CLI

- **WHEN** `.taskless/taskless.json` records a schema version above the latest migration and none of the version-mismatch overrides is set
- **THEN** each of these commands SHALL exit non-zero with `SCAFFOLD_VERSION_MISMATCH`, saying to upgrade the CLI

#### Scenario: An absent scaffold is still created by the write

- **WHEN** a project has no `.taskless/` directory and `taskless rule create` delivers a rule
- **THEN** the command SHALL create `.taskless/` at the latest schema version and write the rule into it
