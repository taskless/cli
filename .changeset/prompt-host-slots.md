---
"@taskless/cli": patch
---

`@taskless/cli/prompts` lets a host assemble a recipe from parts. `create-sg-rule`, `create-vale-rule` and `route` mark named slots, such as how the rule format is learned, where cases and evidence come from, and how the output is written and checked. A host replaces one with `slots: { "learn-format": "…" }` or transforms it with a function, and a slot over a numbered step keeps its number. `sections: { include | exclude }` prints only some sections. `listPromptSlots` and `listPromptSections` name what a topic carries. With neither option the text is unchanged.
