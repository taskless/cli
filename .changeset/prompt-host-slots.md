---
"@taskless/cli": patch
---

`@taskless/cli/prompts` breaks a recipe into named, nested pieces that a host can reuse, replace or remove. The header, each section, each marked passage and each shared passage is a piece. `getPrompt(topic, { pieces: { header: "", steps: { learnFormat: "…" }, readingKinds: "" } })` changes a recipe in place, with a string, a function, or an object that goes inside. `getPiece(file, slot?, raw?)` returns any piece on its own, `listPieces(file)` names them, and `values` renders raw text.

This replaces the Boolean options and the instruction accessors. To update:

- `header: false` is `pieces: { header: "" }`.
- `mechanics: false` is gone. Replace or remove the pieces that name a command.
- `directive: true` is gone. Append to the header with a `header` function.
- `anonymous: true` is `variant: "local"`.
- `getInstructions(topic).text` is `getPrompt(topic)`.
- `getRawInstructions(topic)` is `getPiece(topic, undefined, true)`, rendered with `values` where `defaults` was.

Every passage in `create-sg-rule`, `create-vale-rule` and `route` that only a local agent can follow sits in a piece a host can remove, and a test keeps it that way. `route` now names other recipes by topic, with the command that fetches one given once.
