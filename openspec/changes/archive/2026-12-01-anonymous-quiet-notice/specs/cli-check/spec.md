## MODIFIED Requirements

### Requirement: Check accepts --anonymous as a no-op

The `taskless check` command SHALL accept the global `--anonymous` flag (per the `cli`
capability). Because `check` reconciles against the Taskless API when authenticated,
`--anonymous` SHALL force the logged-out path: it SHALL suppress the reconcile network call
and run all local static rules. Aside from forcing the logged-out path, `--anonymous` SHALL NOT
change scan behavior, output shape, or exit codes relative to an unauthenticated `check`. The
not-verified notice SHALL name `--anonymous` as its cause rather than authentication, and SHALL
be omitted when the project has no runtime rules (see the requirement on unverified runs).

#### Scenario: check --anonymous skips reconciliation

- **WHEN** a user runs `taskless check --anonymous`
- **THEN** the CLI SHALL NOT call `POST /cli/api/v2/reconcile`
- **AND** SHALL scan all local static rules

#### Scenario: check --anonymous matches an unauthenticated check

- **WHEN** a user runs `taskless check --anonymous`
- **THEN** its scan behavior, output shape, and exit code SHALL match `taskless check` run with
  no available token
- **AND** only the not-verified notice SHALL differ: its cause and remedy, and its absence when
  the project has no runtime rules

### Requirement: Check names the remedy when rules run unverified

Whenever `taskless check` runs rules without verifying them, because `--anonymous` is set,
no token is available, no GitHub repository URL resolves, or reconciliation cannot complete,
it SHALL emit exactly one notice that says the rules were not verified, states the cause, and
names what would let verification happen. The notice SHALL be emitted whether or not the
project has runtime rules, with one exception: when `--anonymous` is set and the project has no
runtime rules, `check` SHALL emit no not-verified notice, because the person asked for an
unverified run and nothing they wrote was skipped. It SHALL NOT change the exit code. It SHALL be a single line, cause
and remedy together, so that under `--json` it is one entry in the `notices` array; in human
output it SHALL be written to stderr marked as a notice. `--dangerously-run-scripts` is excluded: it carries its own warning.

The remedy SHALL be specific to the cause:

- `--anonymous`: run `check` without `--anonymous`.
- No token: `taskless auth login`, or a `TASKLESS_TOKEN` where `check` runs in CI.
- No repository URL: which of the three problems applies (not a git repository, no `origin`
  remote, or an `origin` that is not GitHub) and the step for that problem.
- A rejected token: re-authenticate with `taskless auth login`, or replace the token.
- `404 organization_not_found`: the same steps `rule create` gives for that code, confirming
  the Taskless GitHub App installation covers the repository and re-authenticating with
  `taskless auth login`.

#### Scenario: Logged out with no runtime rules still says so

- **WHEN** a user runs `taskless check` with no available token in a project with no runtime rules
- **THEN** the CLI SHALL emit one notice that the rules were not verified
- **AND** the notice SHALL name `auth login`
- **AND** the exit code SHALL NOT change because of the notice

#### Scenario: Anonymous names the flag, not authentication

- **WHEN** a user runs `taskless check --anonymous` in a project with runtime rules
- **THEN** the notice SHALL name `--anonymous` as the cause and running without it as the remedy
- **AND** the notice SHALL say how many runtime rules did not run

#### Scenario: Anonymous with no runtime rules prints no notice

- **WHEN** a user runs `taskless check --anonymous` in a project with no runtime rules
- **THEN** the CLI SHALL emit no not-verified notice, in text output or in the `--json` `notices` array
- **AND** SHALL still scan all local static rules with an unchanged exit code

#### Scenario: A missing origin is named as such

- **WHEN** an authenticated `check` runs in a git repository with no `origin` remote
- **THEN** the notice SHALL say the repository has no `origin` remote and how to add one

#### Scenario: Organization not found carries the installation remedy

- **WHEN** reconciliation returns `404 organization_not_found`
- **THEN** the notice SHALL name confirming the Taskless GitHub App installation and re-authenticating with `auth login`

#### Scenario: The notice is a notices entry under --json

- **WHEN** `taskless check --json` runs unverified
- **THEN** the `notices` array SHALL contain the notice
- **AND** `success`, `results`, and `skipped` SHALL keep their existing meaning
