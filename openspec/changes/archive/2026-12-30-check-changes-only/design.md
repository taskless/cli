## Context

`check-diff-scope` left out a changed-lines mode on purpose: it would report a file clean that is not. The objection is to a silent narrowing. Here the caller asks for it by name, the default is unchanged, and the output counts what it left out.

## Decisions

**Filter after the scan.** Engines run exactly as for `--diff`; findings are split afterwards. The exit code is recomputed from the reported findings with the function `runEngines` itself uses, so engine failures still fail the run.

**A finding's extent is more than its `range`.** ast-grep's end is exclusive, so a match ending at column 0 does not reach that line. Vale's range names only the first line of a match, so the newlines in the matched text extend it. The printed `range` is not changed.

**Findings with no line.** A runtime finding without a line, and Vale's `metric` and `readability`, carry a placeholder position at line 1. They are about the whole file, so any changed line in it overlaps them. Comparing the placeholder would report them only when line 1 changed.

**A check that did not happen is always reported.** A runtime rule that crashed and a file Vale could not parse arrive as error findings, positioned in the rule's own file or at line 1. Filtering them would turn a broken rule into a passing run.

Both cases are marked on the internal `CheckResult` (`about`), which the finding schema does not carry.

**Combined diffs are refused.** The parser reads file names from a merge's `@@@` diff but not its lines, so every finding would be left out and the run would pass. `--diff` alone needs no lines and still accepts one.

## Risks / Trade-offs

- [A change causes a finding on a line it did not touch] → Left out. The recipes and README say so and recommend a full `check` on the main branch.
- [A Vale `occurrence` rule with `min` reports a missing token at the start of its scope] → It has a real-looking position, so it is reported only when that line changed. The full `check` covers it.
- [The diff describes other content than the working tree] → Line numbers do not match. The `check` recipe says so.
- [The organization's run report cannot tell this mode from `--diff`] → Its counts are the printed ones and its scope says `diff`. A separate scope field needs the service to accept it first.
