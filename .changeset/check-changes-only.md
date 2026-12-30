---
"@taskless/cli": patch
---

`taskless check --diff --changes-only` reports only findings that overlap a line the diff added or modified, so a small edit to a file with many existing findings no longer prints them all. Changed files are still scanned whole; the exit code, `--summary` and `--json` follow the findings that are reported, and a notice says how many were left out. A finding over several lines is reported when any of them changed, and a rule or file that could not be checked is always reported. It can miss a finding a change caused on a line it did not touch, so keep a full `check` on your main branch. `--diff` alone is unchanged.
