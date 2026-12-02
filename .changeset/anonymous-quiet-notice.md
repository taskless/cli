---
"@taskless/cli": patch
---

`check --anonymous` no longer prints "Rules were not verified" on every run in a project with no runtime rules. The flag already asks for an unverified run, so the notice only repeated it back into every local and CI log. Static rules still run unverified exactly as before. A project with runtime rules keeps the notice, since it is what says those rules were skipped, and every other unverified cause (no token, no repository URL, a reconcile that cannot complete) still prints its notice and remedy.
