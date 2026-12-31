## Context

The report counts what each rule finds in the code. A rule with false positives therefore puts wrong numbers in front of the user, so the review has to come before the report, and before onboarding is marked complete.

## Decisions

- **The step sits before the clarifying step, not after it.** Review can delete a rule that cannot be narrowed. That can leave fewer than three rules, which is the case the clarifying step handles.
- **"Surprising" is left to the agent.** A fixed threshold would be wrong for most repositories: 75 findings is expected for one rule and a defect in another.
- **A false positive becomes a `pass` case.** Otherwise a later edit can bring it back without `verify` noticing.
- **The step says it does not cover rules in another linter.** `check` does not run them, so a missing count is not a clean result.
- **Added requirements rather than a modified one.** The standing onboarding requirement still holds in full; this adds a step to it.
- **The step stays short and its method is an on-demand section.** A recipe's default output has an 8 KB budget. Both commands are in the step itself, so an agent that opens no section still learns them. A few redundant phrases in `onboard.md` and `create-sg-rule.md` were cut to make room.
