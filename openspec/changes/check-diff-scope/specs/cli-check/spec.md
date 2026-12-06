## ADDED Requirements

### Requirement: Check scopes a run to the files a unified diff changes

`check --diff` SHALL read a unified diff from stdin, and `check --diff=<file>` SHALL read one from the named file. The flag SHALL take a value only from the `=` form: the token after a bare `--diff` SHALL NOT be read as its value. The CLI SHALL derive the run's paths from the diff's file headers and SHALL NOT invoke a version-control tool to do so.

Each file the diff adds, modifies, renames, or copies SHALL contribute its new-side path, taken from the `+++` header with its first path component removed, or from the `diff --git` header when the file has no `+++` header (a binary, mode-only, or pure-rename change). A file the diff deletes (`+++ /dev/null`) SHALL contribute no path. C-quoted paths SHALL be unquoted before use.

The derived paths SHALL then be handled as positional paths are: a path that does not exist is skipped and named in a notice, and a path outside the project is refused with `INVALID_INPUT`.

Every derived file SHALL be checked in full. The CLI SHALL report every finding in a checked file whether or not the diff changed the finding's line, and SHALL NOT offer a mode that reports only findings on changed lines.

#### Scenario: Piped diff scopes the check

- **WHEN** a user runs `git diff --staged | taskless check --diff`
- **AND** the diff modifies `src/a.ts` and adds `src/b.ts`
- **THEN** the check SHALL run over `src/a.ts` and `src/b.ts` only

#### Scenario: A finding on an unchanged line of a changed file is reported

- **WHEN** a diff changes line 3 of `src/a.ts`
- **AND** a rule matches line 900 of `src/a.ts`, which the diff did not change
- **THEN** the finding on line 900 SHALL be reported
- **AND** SHALL count toward the exit code as any finding does

#### Scenario: Deleted files contribute nothing

- **WHEN** the diff deletes `src/old.ts` and modifies `src/a.ts`
- **THEN** the check SHALL run over `src/a.ts` only
- **AND** SHALL NOT name `src/old.ts` as a skipped path

#### Scenario: A rename checks the new path

- **WHEN** the diff renames `src/old.ts` to `src/new.ts`
- **THEN** the check SHALL run over `src/new.ts`

#### Scenario: The diff is read from a file

- **WHEN** a user runs `taskless check --diff=change.patch`
- **THEN** the check SHALL be scoped to the files `change.patch` changes
- **AND** `change.patch` SHALL NOT itself be treated as a path to check

#### Scenario: Prefixes other than a/ and b/ are stripped the same way

- **WHEN** the diff's headers read `--- i/src/a.ts` and `+++ w/src/a.ts`
- **THEN** the check SHALL run over `src/a.ts`

### Requirement: A diff-scoped check excludes Taskless and VCS directories

Paths a diff contributes that lie under a `.taskless/` or `.git/` directory, at any depth, SHALL NOT be checked. The CLI SHALL name the excluded paths in one notice. This exclusion SHALL apply only to paths derived from a diff; a positional path the caller names SHALL be checked as named, as before.

When no path survives the exclusions and existence filtering, the CLI SHALL exit 0 with no findings and with the notices that explain why.

#### Scenario: A diff that adds a rule checks none of the rule's files

- **WHEN** a diff adds `.taskless/rules/sg/no-eval/rule.yml` and `.taskless/rules/sg/no-eval/tests/fail/case/handler.ts`
- **AND** `handler.ts` contains code the rule matches
- **THEN** `taskless check --diff` SHALL exit 0 with no findings
- **AND** a notice SHALL name the two excluded paths

#### Scenario: Positional paths keep their meaning

- **WHEN** a user runs `taskless check .taskless/rules/sg/no-eval`
- **THEN** the named directory SHALL be checked as it is today

#### Scenario: A nested Taskless directory is excluded

- **WHEN** a diff changes `packages/app/.taskless/rules/vale/x/tests/fail/c/README.md` and `packages/app/src/a.ts`
- **THEN** only `packages/app/src/a.ts` SHALL be checked

### Requirement: Check refuses diff input that cannot describe a change

The CLI SHALL distinguish a diff that changes nothing from input that is not a diff:

- Input that is empty or only whitespace SHALL exit 0 with no findings and a notice saying the diff changed no files.
- Input that is not empty and contains no file header SHALL be refused with `INVALID_INPUT`, and nothing SHALL be checked.
- `--diff` while stdin is a terminal SHALL be refused with `INVALID_INPUT` naming the piped form, rather than waiting for input.
- `--diff`, in either form, together with positional paths SHALL be refused with `INVALID_INPUT`.
- `--diff=<file>` naming a file that cannot be read SHALL be refused with `INVALID_INPUT`.

Each refusal SHALL use the standard error envelope under `--json` and exit 1.

#### Scenario: Nothing staged

- **WHEN** a user runs `git diff --staged | taskless check --diff` with nothing staged
- **THEN** the CLI SHALL exit 0
- **AND** SHALL NOT scan the whole project

#### Scenario: Output that is not a unified diff

- **WHEN** a user pipes the output of a structural diff tool that prints no `diff --git`, `---`, or `+++` headers into `taskless check --diff`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT`

#### Scenario: The token after a bare --diff is a path, not a diff file

- **WHEN** a user runs `taskless check --diff change.patch` with a diff piped on stdin
- **THEN** `change.patch` SHALL be read as a positional path, not as the diff
- **AND** the CLI SHALL exit 1 with `INVALID_INPUT` because a diff and positional paths were given together
- **AND** SHALL NOT report the run as clean

#### Scenario: Interactive stdin

- **WHEN** a user runs `taskless check --diff` in a terminal with nothing piped
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` without reading stdin

#### Scenario: Diff and positional paths together

- **WHEN** a user runs `git diff | taskless check --diff src/a.ts`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT`

#### Scenario: The token after a bare --diff is a path, not a diff file

- **WHEN** a user runs `taskless check --diff change.patch` with a diff piped on stdin
- **THEN** `change.patch` SHALL be read as a positional path, not as the diff
- **AND** the CLI SHALL exit 1 with `INVALID_INPUT` because a diff and positional paths were given together
