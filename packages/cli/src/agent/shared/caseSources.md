**Where the cases come from.** Readers take fixtures as examples of
this repository's style, so a case the repository would reject in review
costs the rule its credibility however correct the rule is. Real code
also finds what the rule misses: invented cases follow your idea of how
the construct is written, real ones follow how it is actually written.

- **Copy before you invent.** Take each case from real code or prose in
  the repository, trimmed to what the case needs, keeping its names.
  A rule usually exists because the repository should not contain what
  it flags, so the failing bucket often has no real instance. Then take
  the nearest real code and change only the construct the rule flags,
  borrowing names and values from elsewhere in the repository where the
  code has no place for it. Invent a case outright only when nothing
  nearby exists, and name the invented cases in your report.
<!-- slot: caseLinters -->
- **Write every case to the repository's linters.**
  Use the `linters` list from `detect --json`: reuse the output if
  routing already ran it, otherwise run `%(TASKLESS_CLI)s detect --json`.
  For each linter that covers the rule's language, read its
  configuration files among the `evidence` paths, and write cases it
  would accept as source, even where its configuration ignores the rules
  directory. Read them, do not run them: do not run a linter
  or formatter on a fixture. Fixing what a tool reports about a fixture
  is a loop that never ends and improves nothing about the rule.
<!-- /slot -->
- **Vary only where the rule looks.** Outside the construct the rule
  checks, every case in both buckets is code the repository would
  accept: no placeholder or catch-all types such as
  `Record<string, never>` or `any`, and no nesting a reviewer would
  send back. A near-miss is still idiomatic. It differs from its failing
  twin only on the rule's axis.
