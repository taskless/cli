# Topic: validate-rule     (CLI v%(CLI_VERSION)s / topic v15)

<!-- include: commandRule -->

## Goal
Check that a rule is well-formed (`validate`), then run its tests
(`verify`). Both address rules **by path**, so one command works the same
for every engine. Primary consumer is the create/improve feedback loop,
but agents can call either directly.

The names say which question each one answers. `validate` asks whether
the rule is well-formed and decides it from the rule's files alone, so
it is quick and deterministic: run it in a loop and in CI. `verify`
asks whether the rule checks what its author wants, which only the
fixtures can answer. Before CLI 0.13 these were called `verify` and
`test`. A hook, script, or note that still says `test` needs `verify`,
and one that says `verify` meaning the quick check needs `validate`.

## Preconditions
- The rule exists at `.taskless/rules/<engine>/<id>/`.
- Tests are optional for `validate` and are what `verify` runs.
- No auth required.

## The two commands

```
%(TASKLESS_CLI)s validate <path> --json
%(TASKLESS_CLI)s verify   <path> --json
```

`validate` asks whether the rule has the components its engine requires.
It never runs the rule against anything, so it works on a rule whose
tests do not exist yet. That is the point of splitting the two: an
agent part-way through authoring needs to know the rule itself is valid
before it can write a meaningful test for it.

`verify` runs the rule's tests. **It runs `validate` first and stops on
failure**, so a rule that is both malformed and under-fixtured reports
the malformation. The fixture complaint is the less useful of the two
and would otherwise bury the reason the rule could never have run.

Each engine's checks, and where its fixtures live, are in
[What each engine checks](#what-each-engine-checks).

A runtime rule's fixtures execute its `check.ts`, so they run only when
you pass `--dangerously-run-scripts`. Nothing else runs them: `verify`
makes no network request and does not reconcile, so a signature the
service blessed does not count here. Without the flag, that rule prints `○` rather than a tick, names the reason
and the flag, and is reported as `"status": "refused"` with a `refused`
string saying why. It is counted under "did not run" rather than among the
rules verified.

`verify` exits 0 only when every rule you asked for was verified:

| exit | meaning                                               | top-level `ok` |
|------|-------------------------------------------------------|----------------|
| `0`  | every rule ran and passed                             | `true`         |
| `1`  | at least one rule failed                              | `false`        |
| `2`  | nothing failed, but at least one rule did not run     | `false`        |

Exit `2` is not a broken rule. Read `status` on each rule to see which
ones did not run, and rerun them with the flag if you mean to execute them.
A runtime rule that did not run is not a rule that passed, and treating
the two alike is the defect this reporting exists to prevent.

Paths are explained in [What a path means](#what-a-path-means).

## Output

Both commands answer in the same shape, one entry per rule:

```json
{
  "ok": false,
  "rules": [
    {"engine":"sg","ruleId":"no-eval","ok":true,"errors":[]},
    {"engine":"vale","ruleId":"no-simply","ok":false,
     "errors":["no-simply/.vale.ini never enables no-simply.no-simply, so the rule is present but off."]}
  ]
}
```

- `ok` at the top is true only when every rule passed.
- `errors` is one string per problem, written to be read by a person.
- `verify` adds `status`, the field to branch on. It is one of
  `passed` (the tests ran and passed), `failed` (they ran and something
  failed), `not-run` (`validate` failed, so the tests never executed),
  or `refused` (the execution policy declined to run them, with the
  reason in `refused`). `validate` runs no tests and reports no
  `status`. The older `ran` and `refused` fields are still there and
  agree with it, but `ok` alone would mislead you on a refused rule.
- `notice` is something true about the rule that is not a failure, and
  it is reported on a pass as well. For a Vale rule it carries what
  Vale wrote to stderr on a run that still exited zero, such as the
  `W101` warning about an assignment placed above any matcher: the rule
  validates, Vale ignores it, and only this field says so. For an `sg`
  rule it names the silent traps the rule's shape matches, such as
  `$$$` beside a comma. For both, it names a message that YAML cut
  short at an unquoted ` #`. Read it before `ok`, the same as `status`. The
  traps are described in
  `%(TASKLESS_CLI)s agent create-sg-rule --section=quirks`,
  `%(TASKLESS_CLI)s agent create-sg-rule --section=pattern-quirks` and
  `%(TASKLESS_CLI)s agent create-sg-rule --section=relational-quirks`.
- A trap notice repeats on every run until the rule changes. If you
  have checked that a trap cannot bite the rule, list its id under
  `metadata.taskless.acknowledge` in the rule file and it stops; the
  ids are under "Acknowledging a notice" in the `quirks` section. Do
  not acknowledge a trap to quiet a rule you have not checked.
  `acknowledged` lists each notice a rule silenced this way, with the
  id and the text it would have printed, so a quiet rule can be told
  from one that never drew the notice. It is always present, empty
  when nothing was acknowledged.

A green Vale `verify` also assumes Vale read every fixture. A fixture
whose front matter Vale cannot parse is excluded from the run and
reported as a `vale-parse-error` finding under `check`, but `verify`
counts only findings from the rule under test. Measured: such a
document under `fail/` reports `fail fixture did not fire`, which is
loud; the same document under `pass/` stays green even when it holds a
violation, because a rule that never ran cannot fire. When a `fail/`
fixture reports not firing and the pattern looks right, check the
fixture's front matter before the rule.

Without `--json` the same information prints as a `✓`/`✗`/`○` line per
rule with its errors indented beneath. `○` is a rule that did not run.

## Exit codes

- `0`: every rule in scope passed. An empty rules tree also exits 0: a
  project that has not written a rule yet is an ordinary state, and
  failing there would make `validate` unusable in CI on a fresh install.
- `1`: any rule failed, or the path could not be resolved.

## In a feedback loop

Run `validate` as soon as the rule file exists, fix what it names, then
write tests and run `verify`. Cap at 3 attempts and report to the user if
it still fails.

<!-- on-demand -->
## What each engine checks

What each engine is checked for:

| engine    | `validate` checks                                                                                                                    | `verify` runs                                                |
|-----------|--------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------|
| `sg`      | ast-grep schema, plus `id`/`language`/`severity`/`message`/`rule`, `regex` accompanied by `kind`, no top-level `strictness`, then ast-grep loads the rule on its own | each case under `tests/pass/` and `tests/fail/`, scanned as its own root |
| `vale`    | style parses, `extends` and `message` present, `level` in vocabulary, and the rule's `.vale.ini` enables `<id>.<id>` under a matcher | each case under `tests/pass/` and `tests/fail/`, linted as its own root under the rule's matchers |
| `runtime` | `check.ts` present, at least one capture rule in `captures/`                                                                         | each case under `tests/pass/` and `tests/fail/`, as the check's `root` |

   <!-- include: fixtureLayout -->

<!-- on-demand -->
## What a path means

The path is a location under `.taskless/rules/`, and the `<engine>`
segment is what decides the engine. Nothing parses a rule file to work
out who owns it, so the same id under two engines is never ambiguous.

| Path                             | Scope                                               |
|----------------------------------|-----------------------------------------------------|
| `.taskless/rules/vale/no-simply` | that one rule                                       |
| `.taskless/rules/vale`           | every Vale rule                                     |
| `.taskless/rules`                | every rule (also the default when you pass no path) |

A path outside `.taskless/rules/` is an error naming the path. So is a
path inside it that holds no rule.

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent create-sg-rule`: author an ast-grep rule
- `%(TASKLESS_CLI)s agent create-vale-rule`: author a Vale rule
- `%(TASKLESS_CLI)s agent improve-rule`: iterate on a rule that already exists
