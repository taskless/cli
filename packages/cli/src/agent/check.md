# Topic: check     (CLI v%(CLI_VERSION)s / topic v17)

<!-- include: commandRule -->

## Goal
Run the applicable rules against the codebase and report matches. Two
rule kinds run: **static** ast-grep rules in `.taskless/rules/sg/`, and
**runtime** rules in `.taskless/rules/runtime/` (a directory of ast-grep
capture rules plus a `check.ts`). Used standalone (full scan), in CI
(diff scan), or after rule create/improve to validate.

## Preconditions
- `.taskless/` directory exists.
- At least one rule exists in `.taskless/rules/sg/` or
  `.taskless/rules/runtime/`. (If none exist, the CLI exits 0 and
  suggests `%(TASKLESS_CLI)s rule create`.)
- No auth required. Static rules always run; whether runtime rules run
  depends on auth state. See [What runs](#what-runs).

## Flags
- `--json`: machine output (`{ success, results, summary, suppressed?, skipped?, failures?, notices?, integrity?, entitlement? }`).
- `--summary`: per-rule counts instead of every finding. With `--json`
  it omits `results` and keeps `summary`, so the output stays small. Use
  it when the question is "how many", not "where".
- `--rule=<id>`: run only the named rule (its directory name);
  repeatable. Works with `--json` and `--summary`.
- `--diff[=<file>]`: scope to a diff ([Diff scope](#diff-scope)).
- `--changes-only`: with `--diff`, only findings on changed lines.
- `--local`: run only static rules; skip runtime rules.
- `--dangerously-run-scripts`: run runtime `check.ts` unverified.
- `--strict`: exit 1 when a rule did not run ([What runs](#what-runs)).
- `--timeout=<seconds>`: per-runtime-check wall-clock bound (default 10).
- `--preserve-logs` / `-l`: keep this run's directory under
  `.taskless/.run/` (the snapshot that ran, the engine configs, and
  `engine.log`, `sg.log`, `vale.log`, `runtime.log`) instead of removing it.
  Its path is printed on stderr, or returned as `runDirectory` under
  `--json`. The logs hold matched source. It survives a day, until the
  `keepUntil` (unix ms) in its `preserve` file: raise it to keep the run
  longer, or delete the file so the next run removes it.

## Steps

1. **Decide scope.** Default is a full project scan. If the user
   specified files, pass them as positional arguments.

2. **Invoke the CLI.** Either:
   ```
   %(TASKLESS_CLI)s check --json
   ```
   or, scoped to specific paths:
   ```
   %(TASKLESS_CLI)s check --json src/foo.ts src/bar.ts
   ```
   or, against a git diff: run `git diff --no-ext-diff --no-color
   main...HEAD` as its own call, save its output to
   `.taskless/.tmp-diff.patch` with your file tools, then:
   ```
   %(TASKLESS_CLI)s check --json --diff=.taskless/.tmp-diff.patch
   ```
   Delete it afterwards. A missing named path is skipped and named in
   `notices`.

   A path outside the project (the working directory, or `--dir`),
   existing or not, is refused with `INVALID_INPUT` and nothing is
   scanned.

   When runtime rules were present but not run (e.g. logged out), the
   JSON carries `"skipped": [{ "rule": "<name>", "reason": "…" }]`
   alongside `success`/`results`. Surface it. It affects the exit
   code only under `--strict`; an
   accompanying `entitlement` with a non-empty `withheld` does (see
   [Withheld for the plan](#withheld-for-the-plan)), and so does a
   `failures` entry for an edited rule (see
   [An edited rule](#an-edited-rule)).

3. **Parse the JSON output.** Shape:
   ```json
   {
     "success": false,
     "results": [
       {
         "source": "ast-grep",
         "ruleId": "no-eval",
         "severity": "error",
         "message": "Avoid eval()",
         "note": null,
         "file": "src/foo.ts",
         "range": {
           "start": { "line": 12, "column": 4 },
           "end":   { "line": 12, "column": 14 }
         },
         "matchedText": "eval(input)",
         "fix": null
       }
     ],
     "summary": {
       "total": 1,
       "files": 1,
       "severities": { "error": 1, "warning": 0, "info": 0, "hint": 0 },
       "rules": [
         { "engine": "sg", "ruleId": "no-eval", "total": 1, "files": 1,
           "severities": { "error": 1, "warning": 0, "info": 0, "hint": 0 } }
       ]
     }
   }
   ```

   Each `results` entry has the same shape as a finding in
   `verify --json`'s `rules[].findings` (which adds `bucket`), so one
   parser reads both. `summary` is always present; its `rules` lists
   only rules that fired, most findings first, keyed by `engine` and
   `ruleId` as `verify` keys `rules[]`.

   **On a large repository, run `check --json --summary` first** to see
   which rules fired, then `check --json --rule=<id>` for one rule's
   findings, since `results` can run to hundreds of kilobytes. Do not
   count `results` yourself, and do not read an absent `results` as
   clean: read `summary.total`.

4. **Report findings to the user.** Group by `file`. Show `severity`,
   `message`, and `ruleId` for each finding; `range.start` is the
   line/column to surface. The `success` field reflects
   error-severity findings: `success: false` means at least one
   `severity: "error"` finding exists, runtime rules were withheld for
   the plan (check `entitlement`), or a rule was edited, copied from an
   issued rule, unaccounted for, or not run under `--strict` (check
   `failures` and `integrity`, and see
   [A copied or renamed rule](#a-copied-or-renamed-rule))
   (exit code 1); `success: true` with a non-empty `results` array
   means there are only
   warning/info/hint findings (exit code 0); `success: true` with an
   empty `results` array means the codebase is clean, unless a notice
   says findings were left out (`--changes-only`), or the supplied paths
   were skipped, in which case nothing was scanned. Findings are
   never reported via the `{ ok: false, code, message }` envelope:
   the envelope only appears when the scan itself fails (e.g.
   `SCAN_FAILED`) and the normal results payload is absent.
   `results` is whole even when `CI` is set: only the human output
   hides findings below error there, and `--include-warnings` shows them.

## Exit codes

- `0`: All checks passed, no rules configured, or all supplied
  paths missing (named in a notice)
- `1`: Errors detected, scan failed, runtime rules withheld because
  the plan does not include them, an issued ast-grep or Vale rule was
  edited or copied under a new id, a rule was unaccounted for, two
  engines share a rule id, a supplied path is outside the project, a
  `--rule` id names no rule, or a rule did not run under `--strict`

## Errors

When `--json` is set, failures emit `{ ok: false, code, message }`:

| code             | meaning                       | fix                                       |
|------------------|-------------------------------|-------------------------------------------|
| `SCAN_FAILED`    | ast-grep scan errored         | Report; check rule YAML validity          |
| `INVALID_INPUT`  | a path is outside the project | Run from the project that holds the files |
| `RULE_NOT_FOUND` | a `--rule` id names no rule   | Use the rule's directory name             |

<!-- on-demand -->
## Suppressing a finding

Suppress a finding when the rule is right and this one place is an
exception, and only with the user's agreement. When a rule is wrong in
many places, change the rule instead (`%(TASKLESS_CLI)s agent improve-rule`).
One comment works for a rule of any engine. Run `check` again afterwards
to see that the finding is gone.

<!-- include: ignoreComment -->

A run that ignored something says how many findings in a notice, and
`--json` lists each in `suppressed`, with its reason.

**A runtime finding** is ignored in the file it names, which can differ
from the file the rule matched. One with no line is about the whole file
and needs `taskless-ignore-file`. A rule that failed to run cannot be
ignored.

**Where no comment works,** in plain text or a format without comments
such as `package.json`, exclude the file in the rule: `ignores:` in an
ast-grep rule, or a later `[glob]` section in a Vale rule's `.vale.ini`
holding `tskl) rule = <id>` and `<id>.<id> = NO`. Without the `tskl)`
line Vale does not run. Do this only to a rule written locally. A rule
Taskless issued does not run once edited, and `check` fails
([An edited rule](#an-edited-rule)), so use `improve-rule` for it.

<!-- on-demand -->
## Engine directives

The engines' own comments keep working, and each applies before Taskless
sees a finding, so `check` does not count what they hide. Prefer
`taskless-ignore`. Use these where the engine also runs outside
Taskless, such as in an editor, or for a long passage of prose.

**ast-grep:** `// ast-grep-ignore: <rule-id>` directly above the line the
finding starts on, or at the end of it.

- Always name the rule. With no id it silences **every** ast-grep rule
  there, including rules written later.
- A comment or a blank line between it and the code stops it working.
- For a match over several lines, it goes at the first line, not beside
  the inner line that looks wrong.
- In JSX only the end of the line works. Markdown has no form of it.
- On the first line of a file, followed by a blank line, it covers the
  file.
- Never use it for a runtime rule: it hides code from the rule's
  `check.ts` rather than suppressing its finding.

**Vale:** turn the rule off before the prose and on again after it. The
rule id is written twice, joined by a dot:

| file             | off                                   | on                                     |
|------------------|---------------------------------------|----------------------------------------|
| Markdown, HTML   | `<!-- vale <id>.<id> = NO -->`        | `<!-- vale <id>.<id> = YES -->`        |
| MDX              | `{/* vale <id>.<id> = NO */}`         | `{/* vale <id>.<id> = YES */}`         |
| reStructuredText | `.. vale <id>.<id> = NO`              | `.. vale <id>.<id> = YES`              |
| AsciiDoc         | `pass:[<!-- vale <id>.<id> = NO -->]` | `pass:[<!-- vale <id>.<id> = YES -->]` |
| LaTeX            | `%% vale <id>.<id> = NO`              | `%% vale <id>.<id> = YES`              |
| Org              | `# vale <id>.<id> = NO`               | `# vale <id>.<id> = YES`               |

- Give each marker its own line. In Markdown the pair also works inside
  one line, around a few words or in a table cell. In reStructuredText,
  put a blank line before and after each marker.
- In a list, indent both markers to the item's text. At the margin they
  end the list.
- With no `YES`, the rule stays off for the rest of the file.
- A pair that suppresses nothing is not reported.
- Vale reads no marker in Typst, in plain text, or in the comments of a
  source file.

<!-- on-demand -->
## What runs

`check` never requires auth. What it verifies depends on whether you are
logged in:

- **Logged in** (token or API key): `check` copies `.taskless/rules/`
  aside, signs every file of every rule (ast-grep, Vale, and runtime),
  and asks the Taskless service which of them are exactly what it
  issued. Every engine then runs from that copy, so what runs is what
  was checked. What happens to each rule:

  | Verdict | ast-grep / Vale | runtime |
  |---|---|---|
  | issued and unchanged | runs | runs |
  | **edited** since it was issued | **does not run, and `check` exits 1** | does not run (reported, exit unchanged) |
  | issued but missing from disk | warning only | warning only |
  | written locally (never issued) | runs, silently | does not run |
  | a **copy** of an issued rule under a new id | **does not run, and `check` exits 1** | does not run |
  | withheld for the plan | never happens | does not run, and `check` exits 1 |

  `check` also exits 1 if the service's answer leaves out a rule it was
  asked about, or if two engines hold a rule with the same id.
- **Logged out, `--local`, no GitHub remote, or service
  unavailable**: nothing is verified. ast-grep and Vale rules run as they
  are on disk, runtime rules are **skipped** (reported, never run), and
  the exit code is unaffected unless `--strict` is set. `check` prints
  ONE notice saying the rules were not verified and naming the fix:
  `%(TASKLESS_CLI)s auth login` (or a `TASKLESS_TOKEN` secret in CI), dropping `--local`, the specific
  remote problem, or the GitHub App installation. It prints whether or not
  the project has runtime rules, because the static rules ran unverified
  either way. Pass the fix on to the user rather than ignoring it.
- **`--dangerously-run-scripts`**: nothing is verified and no network
  call is made, logged in or not. Every rule of every engine runs,
  runtime included, behind a prominent warning. This is the only way to
  run runtime rules unverified.

**`--strict`** exits 1 when a runtime rule is in `skipped`, whatever the
reason, or when the machine has no Vale binary for the Vale rules. Each is
named with its cause in `failures`. With `--rule`, only the named rules
count. A static rule that ran unverified did run, so it does not count.

`check` NEVER changes `.taskless/rules/`. An edited or missing rule is
reported with the command that repairs it:
`%(TASKLESS_CLI)s rule restore <ruleId>`, or, when the organization's
plan does not include restoring rules, the git steps that do instead
(see
[When the plan does not include restoring rules](#when-the-plan-does-not-include-restoring-rules)).

Notices about skipped runtime rules are human-readable stderr only.
Under `--json` they do NOT appear as warnings; instead an additive
optional `skipped: [{ rule, reason }]` array is included alongside the
unchanged `{ success, results, summary }`, the not-verified notice is an entry
in `notices`, and the CI backstop
(`%(TASKLESS_CLI)s agent ci`) is the enforcement point.

<!-- on-demand -->
## An edited rule

When `check` fails because a rule was edited, `failures` names the rule
and each file that differs (changed, removed, or added), and `integrity`
carries the same as data:

```json
"integrity": [
  { "ruleId": "no-simply-1a2b3c4d", "engine": "vale", "verdict": "unsafe",
    "files": [{ "path": ".vale.ini", "expected": "1;h=…", "got": "1;h=…" }] }
]
```

**Do not edit the rule back by hand, and do not delete it.** Run
`%(TASKLESS_CLI)s rule restore <ruleId>` (see
`%(TASKLESS_CLI)s agent recover-rule`). If the edit was intended, the
rule has to be improved through the service (`improve-rule`) or
rewritten as a local rule under a new id. An edited rule is exactly what
an agent tuning a rule until its own violation passes looks like, which
is why `check` refuses it.

<!-- on-demand -->
## A copied or renamed rule

A rule under a new id that still carries a file Taskless issued to
another rule of this repository is a copy, not a local rule. The
service names the rule it came from. An ast-grep or Vale copy does not
run and `check` exits 1; a runtime copy does not run either (no exit
change). When the source rule is also missing from disk, the two are
one rename and are reported once, in place of the source's missing
warning:

```
vale rule bar-2 is a copy of Taskless rule foo-1, which was deleted (changed .vale.ini), so it did not run and `check` fails. Run `%(TASKLESS_CLI)s rule restore foo-1` to put back the issued rule, then delete .taskless/rules/vale/bar-2/.
```

In `integrity` the copy is `unknown` with a `copyOf`, and `files` is
what differs from the source (a file carried unchanged under a new name
is not listed). The source keeps its own `missing` entry:

```json
"integrity": [
  { "ruleId": "bar-2", "engine": "vale", "verdict": "unknown",
    "files": [{ "path": ".vale.ini", "expected": "1;h=…", "got": "1;h=…" }],
    "copyOf": { "ruleId": "foo-1", "revisionId": "…", "sourceMissing": true } },
  { "ruleId": "foo-1", "engine": "vale", "verdict": "missing", "revisionId": "…" }
]
```

**Restore the source and delete the copy.** Run
`%(TASKLESS_CLI)s rule restore <copyOf.ruleId>`, then remove
`.taskless/rules/<engine>/<ruleId>/`. Do not restore the copy's own id:
it was never issued. If the source is still present
(`sourceMissing: false`), just delete the copy. If the user genuinely
wants a new local rule, it must not carry Taskless's files unchanged;
write it from scratch. Renaming an issued rule is not a way to edit it.

`integrity` also lists `missing` rules (with the `revisionId` restore
would bring back), runtime rules the service never issued and copies of issued rules
(`unknown`),
rules the answer did not account for (`unaccounted`), and ids shared
across engines (`duplicate`). Locally written ast-grep and Vale rules
are never listed; they run. A copy is listed with its `copyOf`.

<!-- on-demand -->
## When the plan does not include restoring rules

When the organization's plan is known not to include restoring rules,
every notice above gives git steps where it would name `rule restore`:

```
sg rule no-eval-3fa9c21b was edited since Taskless issued it (changed no-eval-3fa9c21b.yml), so it did not run and `check` fails. Restoring rules is not included in your organization's plan, so recover no-eval-3fa9c21b from git. If the change is not committed yet, `git restore --source=HEAD -- .taskless/rules/sg/no-eval-3fa9c21b/` puts it back. If it is, `git log -- .taskless/rules/sg/no-eval-3fa9c21b/` lists the commits that changed it, newest first, and `git restore --source=<commit>~1 -- .taskless/rules/sg/no-eval-3fa9c21b/` puts it back as it was before <commit>.
```

Follow the git steps, then run `check` again. Do not run
`rule restore` or `rule rollback` instead: the service refuses both on
this plan and answers with the same git steps. `integrity` is the same
on every plan.

Choosing the commit: `<commit>` is the commit that made the change,
and `~1` restores from its parent, the last commit that still held the
rule as issued. Restoring from `<commit>` itself puts back nothing for a
deleted rule, because the rule is not in that commit. When `git log`
lists several edits since the rule was issued, use the oldest of them.
For a change that is not committed yet, use the `HEAD` step. A rule
whose engine is not known is given as a quoted pathspec,
`'.taskless/rules/*/<ruleId>/*'`; pass it to git as written. For a
rename, recover the source, then delete the copy, as above.

<!-- on-demand -->
## Withheld for the plan

When the organization's Taskless plan does not include runtime rules,
reconcile answers normally but declines to run them. `check` then:

- does not run them, and reports each in `skipped` with the reason
  `not included in your Taskless plan` (never as edited or drift);
- prints ONE notice naming the rules, the reason code, and the upgrade
  URL;
- **exits 1**, and under `--json` sets `success: false` and adds:
  ```json
  "entitlement": {
    "runtimeSignatures": false,
    "reason": "RUNTIME_SIGNATURES_NOT_IN_PLAN",
    "upgradeUrl": "https://…",
    "withheld": ["<rule name>"]
  }
  ```

Report this to the user as a plan problem, not a code problem: the
rules did not stop matching, they stopped running. Do not edit or
delete the rules to make `check` pass, and do not suggest
`--dangerously-run-scripts` as a fix. Show the `upgradeUrl`. An
`entitlement` with an empty `withheld` does not fail the run.

<!-- on-demand -->
## Diff scope

`check --diff` reads a unified diff on stdin; `check --diff=<file>`
reads one from a file. The value only ever comes after `=`, so in
`check --diff src/a.ts` the path is a path, and the pair is refused.

Every file the diff adds or modifies is checked whole, including lines
the diff did not change: a changed file has to be clean. Deleted files
are skipped. Files under `.taskless/` or `.git/` are never checked from
a diff and are named in `notices`. An empty diff exits 0 having checked
nothing.

**`--changes-only`** narrows what is reported, not what is scanned:
`check --diff=<file> --changes-only` still checks each changed file
whole, then reports only findings that overlap a line the diff added or
modified. A finding that spans several lines counts when any of them
changed, and one about a whole file counts when any line of it changed.
`success`, the exit code, `results` and `summary` all follow what is
reported. When findings are left out, a notice gives their number, so
do not tell the user the files are clean. A rule or file that could not
be checked is always reported. The diff has to describe the files as
they are on disk, or its line numbers will not match.

It misses a finding the change caused on a line it did not touch, such
as when a guard was removed and a later line relied on it. A full
`check` on the main branch catches those, so recommend one wherever
`--changes-only` is used.

Refused with `INVALID_INPUT`, nothing checked: input with no file
headers (an external diff tool or colored output; produce the diff
with `git diff --no-ext-diff --no-color`), `--diff` while stdin is a
terminal, `--diff` together with paths, a `--diff=<file>` that
cannot be read, `--changes-only` without `--diff`, and `--changes-only`
with the combined diff (`@@@`) git prints for a merge.

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent route`: add a rule if none exist
- `%(TASKLESS_CLI)s agent ci`: wire `check` into a CI pipeline
- `%(TASKLESS_CLI)s agent hooks`: run `check` on staged files before a commit
