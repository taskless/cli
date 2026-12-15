---
"@taskless/cli": patch
---

`taskless check --strict` exits 1 when a rule did not run. Without it, runtime rules skipped because the run is logged out, the Taskless service is unreachable, or the rule was not verified are reported and leave the exit code at 0, and so are Vale rules on a machine with no Vale binary. With it, each is named in the output and in `failures` under `--json`. Use it in a pipeline that sets `TASKLESS_TOKEN`, so a missing secret fails the job instead of passing it. Static rules that ran unverified do not count as skipped, and the default is unchanged.
