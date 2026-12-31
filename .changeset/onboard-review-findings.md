---
"@taskless/cli": patch
---

Onboarding now checks its new rules for false positives before the report counts what they find: `agent onboard` has the agent run `check --json --summary`, then `check --json --rule=<id>` for any rule with a surprising count, and narrow the rule. `agent create-sg-rule` and `agent create-vale-rule` name the same two commands for trying a finished rule on real code.
