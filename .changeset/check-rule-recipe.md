---
"@taskless/cli": patch
---

The `check` agent recipe (topic v12) now documents `--rule <id>`, which has existed since 0.11.3: it runs only the named rule, repeats (`--rule a --rule b`), and works with `--json` and `--summary`. For a large repository the recipe gives the order to use: `check --json --summary` to see which rules fired and how often, then `check --json --rule <id>` for one rule's findings, so an agent never has to read or filter every finding to see where one rule fired.
