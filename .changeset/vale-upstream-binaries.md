---
"@taskless/cli": patch
---

The bundled Vale now comes from Vale's own npm packages, `@vale-cli/vale-<os>-<cpu>`, instead of the `@taskless/vale-<os>-<cpu>` copies this project used to publish. The Vale release is unchanged and the binaries are byte-identical, so rules report what they did before. If your registry or firewall allows packages by name, allow the `@vale-cli` scope. `@taskless/vale-grammars` is still ours and is still installed.
