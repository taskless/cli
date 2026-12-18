## Context

`POST /cli/api/v2/runs` is published by `/cli/api/v2/__schema` once deployed, but the vendored `api-v2.schema.json` predates it.

## Decisions

- **Plain `fetch`, declared body type.** As reconcile's `environment` is, the body is declared in `api/v2.ts` until the schema is re-vendored, and the call goes through `settle` so its outcomes match every other v2 call.
- **Same condition as `cli_check_completed`.** A report is sent only when the scan ran, so `ruleCount` and `summary` always exist. A refused command line, a project with no rules, and an empty diff are not runs of the rules and send nothing.
- **`--local` sends nothing.** The flag promises no API call and no auth lookup; reporting would break that.
- **Its own org resolution.** The report resolves the acting org with `whoami`, as reconcile does, rather than threading it out of the plan, so a run that never reconciled still reports. `whoami` takes an `AbortSignal` so the whole exchange fits one budget (3 s).
- **Branch.** `git symbolic-ref` names the branch of an unborn HEAD and nothing for a detached one; a detached CI checkout falls back to `GITHUB_HEAD_REF`, `GITHUB_REF_NAME`, then `CI_COMMIT_REF_NAME`.
