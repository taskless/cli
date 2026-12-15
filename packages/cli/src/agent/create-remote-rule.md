# Topic: create-remote-rule     (CLI v%(CLI_VERSION)s / topic v12)

<!-- include: commandRule -->

## You are here
This is `create-remote-rule`. It helps you have the Taskless service
write a rule, when the rule is beyond what you can express on-device or
the user has chosen to spend a generation on it.
If that is not the kind of check you need, re-run `%(TASKLESS_CLI)s agent route`
and follow its decision rather than adapting this recipe.

## Goal
Enrich the user's description into a request the service can act on,
submit it, and report what came back. The service generates the rule and
writes the rule files; your job is everything on either side of that
call.

This recipe is the whole path, the boundary and the procedure. Do not
go looking for a second topic to perform the submission.

## Preconditions
- `.taskless/` directory exists.
- The user is logged in. This path requires auth.
- The project has a GitHub owner. **Check this yourself before collecting
  anything**, see below.
- The request reached here through `route`, or through a local attempt
  that failed and a user who confirmed the escalation. If you are not
  sure which, read [Cost, and when this path is right](#cost-and-when-this-path-is-right).

### Check the GitHub owner first

Generation runs against a verifiable org, which comes from a GitHub
`origin` remote. Run:
```
%(TASKLESS_CLI)s info --json
```
If `ghOwner` is the literal `[unknown]`, **stop here**. Do not enrich the
request, do not collect examples, and do not submit: the call cannot
succeed, and everything before it is wasted work for the user.

Say the tier is unavailable and why, then route to a local recipe:
`create-sg-rule`, `create-vale-rule`, or `create-legacy-rule` by the
rule's shape, or `create-runtime-rule` if it is only expressible at
runtime. **`auth login` does not fix it.** [No GitHub owner](#no-github-owner)
says why, and what each cause looks like.

<!-- on-demand -->
## No GitHub owner

Why the owner check under Preconditions stops the recipe.

`route` already drops this destination when there is no owner, so
normally you never arrive here without one. This check is for the times
that does not hold: reached directly, from a cached plan, or from a copy
of the routing guidance older than this constraint. An omission upstream
is advisory; this is the point of use.

`auth login` does not fix it: no GitHub owner is a property of the
project, not the session, so do not send the user to log in for it. The
causes are: not a git repository, no `origin` remote, an `origin` that is
not GitHub, and git not being installed at all. The first three each have
their own error code; a missing `git` binary cannot be told apart from
the first, because the probe that would distinguish them is itself a
`git` call, so it reports `NOT_A_GIT_REPOSITORY`. If the user says the
directory *is* a repository, check whether `git` is on their `PATH`
before believing the code.

<!-- on-demand -->
## Cost, and when this path is right

A generation costs the user something and requires an account. That is
why `route` prefers a local rule it can write and verify, and why this
recipe is not a default.

Two ways to legitimately be here:

- **`route` sent you.** Either the rule is not expressible on-device, or
  it is expressible and the user was offered the choice and took it.
- **A local attempt failed and the user confirmed.** If you came from
  `create-sg-rule`'s failure path, that recipe has already deleted the
  broken candidate and asked. If it has not been asked, ask now, a
  silent fall-through from a failed local attempt to a paid service call
  is not acceptable, even when the service would do better.

## Steps

1. **Confirm auth.** Run:
   ```
   %(TASKLESS_CLI)s info --json
   ```
   Check `loggedIn`. If false, read `authState`: for `none` or
   `rejected` (a token the service refused), fetch
   `%(TASKLESS_CLI)s agent auth` and follow the login recipe before
   continuing. For `unreachable`, the service could not be reached:
   tell the user and stop, since logging in again cannot fix it. For
   `upgrade_required`, tell the user to upgrade the CLI. Do not build a
   request you cannot submit.

2. **Check for a rule that already covers this.** Scan
   `.taskless/rules/sg/` and read each rule's `message`, `note`, and
   `rule` fields. If one overlaps, show the user and ask whether they
   would rather iterate on it with `%(TASKLESS_CLI)s agent improve-rule`.

3. **Gather the request**: the exact pattern to flag, with concrete
   examples, the language, and the contexts where it is acceptable. Ask
   even when the user supplied a description. From a failed local
   attempt, reuse the cases you already gathered.

4. **Enrich it.** This decides the quality of what comes back. Follow
   [Enriching the request](#enriching-the-request): real instances from
   the codebase, near-miss cases, the repo's own exclusions, the primary
   language.

5. **Confirm before spending the generation.** Summarize the full
   prompt, the success cases, the failure cases, and the exclusions.
   This is the last point at which a misunderstanding is free.

6. **Write the payload** to `.taskless/.tmp-rule-request.json`, matching
   [Input schema](#input-schema).

7. **Submit.** Run:
   ```
   %(TASKLESS_CLI)s rule create --from=.taskless/.tmp-rule-request.json --json
   ```
   This may take 30-60 seconds while the service generates the rule.
   On failure, look the `code` up in [Errors](#errors).

8. **Clean up.** Delete `.taskless/.tmp-rule-request.json` whether the
   call succeeded or failed.

9. **Report.** Show the user the paths of the rules the CLI wrote under
   `.taskless/rules/<engine>/<id>/`, surface any `notices`, and suggest
   `%(TASKLESS_CLI)s agent check`. Read
   [Reading the result](#reading-the-result) first: a rule id is not a
   `requestId`, and a notice can mean nothing tests the rule.

<!-- on-demand -->
## Enriching the request

What steps 2 to 4 ask for in full.

**Check for a rule that already covers this.** Scan
`.taskless/rules/sg/` and read each rule's `message`, `note`, and
`rule` fields. If one overlaps, show the user and ask whether they
would rather iterate on it, `%(TASKLESS_CLI)s agent improve-rule` refines an
existing rule and is usually the better answer than a second rule
that half-overlaps the first.

**Gather the request.** Even when the user supplied a description,
ask:
- What exact pattern should be flagged? Get concrete examples.
- In what language?
- Where is the pattern acceptable: are there contexts to exclude?

If you arrived from a failed local attempt, reuse the cases you
already gathered rather than asking again.

**Enrich it.** This is the part that decides the quality of what
comes back:
- Search the codebase for real instances and show the user what you
  found. Real matches beat invented ones.
- Ask for further success and failure cases, especially near-misses.
- Hold every case to the bar a fixture meets, since the generator
  works from what you send. Copy cases from the
  repository rather than inventing them. Write success cases that the
  linters in `detect --json` would accept. Outside the construct the
  rule checks, keep each case in the repository's idiom, with no
  placeholder types and no nesting a reviewer would send back.
- Read `.gitignore`, the linter configs, and `tsconfig.json`'s
  `exclude` for exclusion patterns the repo already believes in.
  Present them as proposed defaults rather than applying them.
- Infer the primary language from the codebase and confirm it. Put it
  in the `prompt` field.

<!-- on-demand -->
## Reading the result

What step 9 reports, in full.

The CLI writes each generated rule, fixtures included,
to `.taskless/rules/<engine>/<id>/`, replacing anything already in
that directory. These are the same paths and the same shape a
locally authored rule uses, so `check`, `improve-rule`, `validate`, and
`verify` treat them identically. Nothing is written under
`.taskless/rule-metadata/`. Show the user the paths and suggest
`%(TASKLESS_CLI)s agent check`.

**`rules` in the `--json` output lists each written rule's id**, and
the id is the rule's directory name (for example
`no-eval-3fa9c21b`). It is what `rule improve`, `rule restore`, and
`rule rollback` take, and it is on disk, so nothing needs recording.
`requestId` names the generation request only. The one command that
takes it back is `rule create --resume=<requestId>` (see [Errors](#errors));
passing it to `rule improve` as a rule id fails with `RULE_NOT_FOUND`.

**Read `notices` if it is present.** It is an optional array of
advisory messages about a delivery that was written anyway. A rule
arriving with no `tests/` fixtures is the one to expect. That rule works, but
nothing exercises it: `verify` reports a pass over zero cases, which
reads exactly like a rule proven to work. Surface any notice to the
user rather than reporting an unqualified success. Under `--json`
these do not go to stderr, so the envelope is the only place they
appear.

<!-- on-demand -->
## Input schema

The `--from` JSON file conforms to:

```json
%(INPUT_SCHEMA)s
```

Each entry in `successCases` and `failureCases` is a separate string.
Multi-line code goes in one string with literal newlines.

## Important Notes

- Do NOT pre-build the rule yourself here. Submit the request and let
  the service generate it; a hand-written rule attached to a generation
  request is neither reviewed nor used.
- The service owns rule-type selection. Today it generates ast-grep
  rules under `.taskless/rules/sg/`, the same shape `create-sg-rule`
  produces locally.

<!-- on-demand -->
## Errors

With `--json`, failures emit `{ ok: false, code, message }`:

| code                     | meaning                         | fix                                          |
|--------------------------|---------------------------------|----------------------------------------------|
| `AUTH_REQUIRED`          | not logged in                   | fetch `%(TASKLESS_CLI)s agent auth`          |
| `NO_GITHUB_REMOTE`       | no GitHub origin remote         | retained for compatibility; treat as below   |
| `NOT_A_GIT_REPOSITORY`   | not a git repository            | route to a local recipe; `auth login` cannot fix it |
| `NO_ORIGIN_REMOTE`       | git repository, no `origin`     | route to a local recipe; `auth login` cannot fix it |
| `UNSUPPORTED_REMOTE_HOST`| `origin` is not GitHub          | route to a local recipe; `auth login` cannot fix it |
| `INVALID_INPUT`          | `--from` JSON failed validation | re-read the input schema, fix, retry         |
| `NETWORK_ERROR`          | submit/poll failed              | the CLI already retried transient failures. If the message names a `--resume` command, run that to keep waiting on the same request; re-running with `--from` submits a NEW request, so confirm with the user first |
| `CLI_UPGRADE_REQUIRED`   | the service no longer serves this CLI version | tell the user to upgrade with the command in `message`; do not retry |
| `RULE_GENERATION_FAILED` | the service failed to generate  | report the message; suggest enriching prompt |
| `RULE_UNSUPPORTED`       | plan lacks this generation type | tell the user to enable it; do not retry     |

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent route`: the routing decision that leads here
- `%(TASKLESS_CLI)s agent auth`: log in before generating
- `%(TASKLESS_CLI)s agent create-sg-rule`: author a rule locally instead
- `%(TASKLESS_CLI)s agent improve-rule`: iterate on a rule that already exists
- `%(TASKLESS_CLI)s agent check`: validate the generated rule
