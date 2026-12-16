## Decisions

- **The rules `check` would find.** The list comes from `listRuleIds`, which `check` uses, so the two cannot disagree about what is a rule. Nothing is parsed, and a broken rule is still listed; `validate` says what is wrong with it.
- **One entry per directory.** An id two engines hold appears twice, and `path` tells them apart.
- **Refuse an older scaffold.** Older layouts keep rules elsewhere, so listing one would report no rules for a project that has some. An absent `.taskless/` has none, and stays absent.
