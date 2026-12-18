---
"@taskless/cli": patch
---

A logged-in `taskless check` reports each run to the organization the token belongs to, so it can see what its rules catch. The report holds the `check --json` `summary` (finding counts per rule, by severity and file count), the rule count, the exit code and duration, the commit and branch, whether the run was in CI, and whether `--diff` or `--rule` narrowed it. It never holds a path, code, or a finding's message. It is not telemetry, so `TASKLESS_TELEMETRY_DISABLED` and `"telemetry": false` do not stop it; logged out, or with `--local`, nothing is sent. Sending is best-effort and bounded to a few seconds: a failure never changes `check`'s output or exit code.
