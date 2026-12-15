# Topic: improve-rule     (CLI v%(CLI_VERSION)s / topic v14)

<!-- include: commandRule -->

## Goal
Iterate on an existing Taskless rule. The CLI submits the user's
guidance to the Taskless API iterate endpoint, which returns an
updated rule that overwrites the original on disk. The agent's job
is to gather the right rule id + guidance + supporting references and
to report the result.

If the user wants the local-only flow (no API call), fetch
`%(TASKLESS_CLI)s agent improve-rule --local` instead.

## Preconditions
- User is logged in.
- The project has a GitHub owner. Improvement runs through the same
  service path as generation, so it carries the same constraint. Check
  `ghOwner` from `%(TASKLESS_CLI)s info --json`: if it is the literal
  `[unknown]`, stop and say the tier is unavailable rather than
  submitting. `auth login` does not fix it, no GitHub owner is a
  property of the project, not the session.
- The target rule exists at `.taskless/rules/<engine>/<id>/`, and the
  Taskless service issued it. Its **rule id is its directory name**
  (for example `no-eval-3fa9c21b`), which is what the iterate endpoint
  is addressed by. A rule you wrote locally, or one generated before
  CLI 0.12.0, is not known to the service: improving it fails with
  `RULE_NOT_FOUND`, so fetch the local-mode variant instead.

## Steps

1. **Confirm auth.** Run `%(TASKLESS_CLI)s info --json` and check
   `loggedIn`. If false, read `authState`: for `none` or `rejected`
   (a token the service refused), fetch `%(TASKLESS_CLI)s agent auth`.
   For `unreachable`, tell the user the service could not be reached
   and stop; logging in again cannot fix it. For `upgrade_required`,
   tell the user to upgrade the CLI.

2. **Identify the rule to improve.** If the user named one, use it.
   Otherwise, list the rule directories under `.taskless/rules/<engine>/`
   and ask which one. Read the existing rule files so you can summarize
   what the rule does.

3. **Take the rule id from the directory name.** It is the `<id>` in
   `.taskless/rules/<engine>/<id>/`, and the same value
   `%(TASKLESS_CLI)s rule create --json` listed in `rules`. It is never
   the `requestId` that command printed. You do not need
   `%(TASKLESS_CLI)s rule meta` for it; that command has nothing to read.

4. **Gather improvement guidance.** Ask the user what should change:
   - Are there false positives we need to exclude?
   - Are there missed cases we need to catch?
   - Is the message confusing or misleading?
   - Should the severity change?

   Before you write guidance that says "it doesn't fire on X", read
   [Missed cases](#missed-cases) first.

5. **Collect supporting references.** Ask the user for any code
   examples that should be:
   - **Not flagged** (currently flagged but shouldn't be): false
     positive references.
   - **Flagged** (currently passing but should be caught): false
     negative references.

   Each reference is `{ filename: string, content: string }`. Multiple
   references are an array.

   Prefer references copied from the repository; read
   [Reference quality](#reference-quality) for what a good one is.

6. **Confirm the request.** Summarize the rule, the guidance, and
   the references before submitting.

7. **Write the JSON payload.** Build a JSON object matching the schema
   in [Input schema](#input-schema) and write it to
   `.taskless/.tmp-improve-request.json`.

8. **Invoke the CLI.** Run:
   ```
   %(TASKLESS_CLI)s rule improve --from=.taskless/.tmp-improve-request.json --json
   ```
   This may take 30-60 seconds while the API generates the update.

9. **Clean up.** Delete `.taskless/.tmp-improve-request.json`
   regardless of success or failure.

10. **Report results.** The CLI overwrites the rule directory, its
    `tests/` included, with the updated version. Show the file paths and a
    summary of what changed. Suggest fetching `%(TASKLESS_CLI)s agent check`
    to validate.

    **Read `notices` if it is present.** It is an optional array of
    advisory messages about a delivery that was written anyway. A rule
    arriving with no `tests/` fixtures is the one to expect. Surface any notice
    rather than reporting an unqualified success. Under `--json` these
    do not go to stderr, so the envelope is the only place they appear.

    **Confirm both fixture buckets still hold a case the rule behaves
    on.** `verify` fails a rule whose `tests/pass/` or `tests/fail/` is
    empty, and narrowing a pattern to kill a false positive is exactly
    how `tests/fail/` ends up with nothing the rule still matches. Run
    ```
    %(TASKLESS_CLI)s verify .taskless/rules/sg/<id> --json
    ```
    on the returned files rather than trusting them, and add a fixture
    the new pattern does match if that bucket came back empty.

<!-- on-demand -->
## Missed cases

**"It doesn't fire on X" is often the `$$$` separator, not a pattern
that is merely too narrow.** Read the rule's pattern for a `$$$`
sitting next to a comma before you write that guidance. The comma is
itself an AST node that has to match, so `f($A, $$$)` never sees a
one-argument call and `f($$$, $A)` sees only one-argument calls, the
pattern reads as variadic and is not.
`%(TASKLESS_CLI)s agent create-sg-rule --section=pattern-quirks` carries the arity
table and both remedies. Guidance that asks to
widen the rule when the fix is `strictness: ast` sends the iterate
endpoint after the wrong change, and it will oblige.

<!-- on-demand -->
## Reference quality

Prefer references copied from the repository over invented ones, and
name any you invented. Hold them to the repository's idiom outside
the construct the rule checks. A not-flagged reference should be
code the linters in `detect --json` would accept, with no placeholder
types and no nesting a reviewer would send back.

<!-- on-demand -->
## Input schema

The `--from` JSON file conforms to:

```json
%(INPUT_SCHEMA)s
```

`ruleId` is the rule's directory name under `.taskless/rules/<engine>/`,
as `%(TASKLESS_CLI)s rule create --json` lists it in `rules`. It is not
the `requestId` from that output.

## Errors

When `--json` is set, failures emit `{ ok: false, code, message }`:

| code                     | meaning                             | fix                                           |
|--------------------------|-------------------------------------|-----------------------------------------------|
| `AUTH_REQUIRED`          | not logged in                       | fetch `%(TASKLESS_CLI)s agent auth`           |
| `NO_GITHUB_REMOTE`       | no GitHub origin remote             | retained for compatibility; treat as below    |
| `NOT_A_GIT_REPOSITORY`   | not a git repository                | tell the user; `auth login` cannot fix it     |
| `NO_ORIGIN_REMOTE`       | git repository, no `origin`         | tell the user; `auth login` cannot fix it     |
| `UNSUPPORTED_REMOTE_HOST`| `origin` is not GitHub              | tell the user; `auth login` cannot fix it     |
| `INVALID_INPUT`          | `--from` JSON failed validation     | re-read input schema, fix, retry              |
| `RULE_NOT_FOUND`         | the service did not issue this rule | re-check the directory name; a local or pre-0.12.0 rule needs the local-mode flow |
| `NETWORK_ERROR`          | API submit/poll failed              | the CLI already retried transient failures. If the message names a `--resume` command, run that to keep waiting on the same request; re-running with `--from` submits a NEW request, so confirm with the user first |
| `CLI_UPGRADE_REQUIRED`   | the service no longer serves this CLI version | tell the user to upgrade with the command in `message`; do not retry |
| `RULE_GENERATION_FAILED` | API returned a generation failure   | report; suggest enriching guidance/references |
| `RULE_UNSUPPORTED`       | plan lacks this generation type     | tell the user to enable it; do not retry      |

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent improve-rule --local`: local-only flow
- `%(TASKLESS_CLI)s agent route`: make a new rule from scratch
- `%(TASKLESS_CLI)s agent check`: validate the updated rule
