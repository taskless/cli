# Topic: improve-rule (local mode)     (CLI v%(CLI_VERSION)s / topic v8)

%(ONE_COMMAND_PER_CALL)s

## Goal
Iterate on an existing ast-grep rule **locally** without contacting
the Taskless API. You (the agent) edit the rule YAML directly, then
check it with `validate` and `verify` in a feedback loop.

## Preconditions
- `.taskless/` directory exists and contains the target rule.
- The agent can read/write files and run shell commands.
- No auth required.

## Steps

1. **Identify the target rule.** If the user named one, use it.
   Otherwise, list `.taskless/rules/sg/` and ask which one. Read the
   rule file and its cases under `.taskless/rules/sg/<id>/tests/`.

2. **Gather improvement guidance.** Ask:
   - Are there false positives (cases currently flagged but
     shouldn't be)? Get concrete examples.
   - Are there false negatives (cases passing but should be
     caught)? Get concrete examples.
   - Should the message, severity, or note change?

3. **Plan the change.** Decide whether to:
   - Tighten the `rule` (add `inside`, `not`, more specific `kind`)
   - Loosen the `rule` (relax constraints, add `any` alternatives)
   - Add `ignores` patterns for files/paths to skip
   - Adjust `message`/`severity`/`note`
   Summarize the planned change before editing.

4. **Edit the rule file.** Make the change directly in
   `.taskless/rules/sg/<id>/<id>.yml`. Preserve the existing `id`,
   `language`, and `severity` unless the user explicitly asked to
   change them.

5. **Update test cases.** Add each new false-positive example as a case
   under `.taskless/rules/sg/<id>/tests/pass/` and each new
   false-negative example as a case under `tests/fail/`, one directory
   per case, named for what it shows. Read [Fixtures](#fixtures) for
   how cases are laid out and judged and where to take them from.

6. **Run the feedback loop.** Run:
   ```
   %(TASKLESS_CLI)s verify .taskless/rules/sg/<id> --json
   ```
   - If `success: true`: report success.
   - If `success: false`: read the per-layer errors, fix, re-run.
     Repeat up to 3 times. After 3 failed attempts, report to the
     user with the latest errors and ask for guidance.

   Common fixes:
   - New tests fail → the rule still doesn't catch the case;
     refine the pattern.
   - Old tests broke → the new rule is too aggressive; add an
     `ignores` clause or constrain `kind`.
   - Schema errors → the YAML structure drifted; check fields.

7. **Report results.** Show:
   - The updated rule file path
   - The cases added or changed under `tests/`
   - A diff-style summary of what changed
   Suggest fetching `%(TASKLESS_CLI)s agent check` to validate against the
   broader codebase.

<!-- on-demand -->
## Fixtures

How step 5's cases are laid out and judged, then where to take them
from.

   %(FIXTURE_LAYOUT)s

   %(FIXTURE_SOURCES)s
   %(FIXTURE_LINTERS)s
   %(FIXTURE_VARIATION)s

## Important Notes

- Rules created in local mode have no metadata sidecar: that's
  fine. This recipe doesn't need or write metadata.
- If the rule was originally created via the API path (has metadata),
  you can still use this local-mode recipe to iterate locally. The
  metadata sidecar is preserved untouched.
- Do NOT make any HTTP requests to taskless.io.

## Errors

The validate primitive returns structured errors per layer:

| layer          | what failure means                 | fix                                   |
|----------------|------------------------------------|---------------------------------------|
| `schema`       | YAML doesn't match ast-grep schema | Fix rule structure                    |
| `requirements` | Missing Taskless-required field    | Add `id`/`language`/`severity`/etc.   |
| `tests`        | A test case behaved unexpectedly   | Fix the rule pattern OR the test case |

## See Also

- `%(TASKLESS_CLI)s agent improve-rule`: API-backed flow (auth required)
- `%(TASKLESS_CLI)s agent create-sg-rule`: make a new rule locally
- `%(TASKLESS_CLI)s agent check`: validate the updated rule
