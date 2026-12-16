## Context

`countFindings` attributes each scan result to a rule by id and refuses to count when an id matches no rule. `unused-suppression` is a name ast-grep reserves for nothing: `isValidRuleId` accepts it, and measured on ast-grep 0.51.3, a user's rule with that id runs, with its matches and the built-in hints both reported under the one id.

## Decisions

- **Recognize the hint by its message as well as its id.** Skipping the id alone would hide the matches of a user's rule that has it, publishing a false 0, and would disable the mismatched-directory guard for that id. The message, `Unused 'ast-grep-ignore' directive.`, is ast-grep's fixed text. If a later version rewords it, reports return to unmeasured rather than to a wrong count, and the vendor contract test, which now pins the wording, fails on the upgrade.
- **Filter in the count, not in the scan.** `check` shares the scan, and its output must not change.
- **Pass the reason to the summary beside the report.** The ReportV1 payload has no field for it, and the vendored schema refuses unknown keys. The legacy reason is read from the report's own rules.
