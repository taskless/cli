## Decisions

- **Ask the engine what a rule reads.** `verify` already tells a read file from an unread one with ast-grep's `--inspect` and a Vale probe rule. The report uses the same two, so a glob is never matched a second way.
- **An exclusion case is one that holds an excluded file.** That is a fact about the case, so nothing depends on what an author called it. A file in another language beside the example is not an exclusion.
- **The same rule on both sides.** A `fail/` case can hold an excluded file too, and one selection serves both.
- **A named case that cannot be published is refused.** Falling back to another case would publish something the agent did not ask for. With no name given, a side the CLI cannot read is left without an example, because nothing then says which file is safe to show.
- **Stop at the first ordinary case.** Each case costs up to two engine runs, and most rules' first case is ordinary.
