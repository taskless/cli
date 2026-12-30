## MODIFIED Requirements

### Requirement: Check scopes a run to the files a unified diff changes

`check --diff` SHALL read a unified diff from stdin, and `check --diff=<file>` SHALL read one from the named file. The flag SHALL take a value only from the `=` form: the token after a bare `--diff` SHALL NOT be read as its value. The CLI SHALL derive the run's paths from the diff's file headers and SHALL NOT invoke a version-control tool to do so.

Each file the diff adds, modifies, renames, or copies SHALL contribute its new-side path, taken from the `+++` header with its first path component removed, or from the `diff --git` header when the file has no `+++` header (a binary, mode-only, or pure-rename change). A file the diff deletes (`+++ /dev/null`) SHALL contribute no path. C-quoted paths SHALL be unquoted before use.

The derived paths SHALL then be handled as positional paths are: a path that does not exist is skipped and named in a notice, and a path outside the project is refused with `INVALID_INPUT`.

Every derived file SHALL be checked in full. The CLI SHALL report every finding in a checked file whether or not the diff changed the finding's line, unless `--changes-only` is set.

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

## ADDED Requirements

### Requirement: Check --changes-only reports only findings on changed lines

`check` SHALL accept `--changes-only` together with `--diff`. Each changed file SHALL still be scanned in full. The CLI SHALL then report only findings that overlap a new-side line the diff added or modified, and the exit code, `success`, `results`, `summary`, and human output SHALL follow the reported findings. Failures other than findings SHALL affect the exit code as they do without the flag.

A finding that spans several lines SHALL be reported when any of them changed. A finding about a whole file rather than a line SHALL be reported when any line of that file was added or modified. A finding that says a rule or a file could not be checked SHALL always be reported.

When findings are left out, the CLI SHALL give their number in a notice, and human output with nothing to report SHALL say that it covers changed lines only.

`--changes-only` without `--diff`, and `--changes-only` with a combined diff (`@@@` hunks), SHALL be refused with `INVALID_INPUT`, and nothing SHALL be checked.

#### Scenario: A one-line edit in a file with existing findings

- **WHEN** a diff changes line 3 of `src/a.ts`, and rules match lines 3 and 900
- **AND** a user pipes it into `taskless check --diff --changes-only`
- **THEN** only the finding on line 3 SHALL be reported
- **AND** a notice SHALL say that 1 finding was left out

#### Scenario: Only existing errors remain

- **WHEN** every error in the changed files is on a line the diff did not change
- **THEN** the CLI SHALL exit 0 and `summary.total` SHALL be 0
- **AND** a notice SHALL give the number of findings left out

#### Scenario: A finding over several lines

- **WHEN** a finding spans lines 10 to 14 and the diff changes line 13 only
- **THEN** the finding SHALL be reported

#### Scenario: A runtime rule that crashed

- **WHEN** a runtime rule fails to run during `check --diff --changes-only`
- **THEN** its failure SHALL be reported and the CLI SHALL exit 1

#### Scenario: No diff

- **WHEN** a user runs `taskless check --changes-only`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` and check nothing

#### Scenario: A merge's combined diff

- **WHEN** a combined diff is piped into `taskless check --diff --changes-only`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` rather than report the run as clean
