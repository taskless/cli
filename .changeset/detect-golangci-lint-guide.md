---
"@taskless/cli": patch
---

golangci-lint now has its own `create-legacy-rule` recipe and a paragraph in `route`, naming `forbidigo` and `depguard` as the catch-alls to check first and saying where settings go in a v1 and a v2 config. Detection itself was already in place; an agent in a Go repository previously got only the generic recipe for it.
