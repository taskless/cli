---
"@taskless/cli": patch
---

The README now says that answering no to pnpm's prompt to run esbuild's build script is safe when installing with `pnpm dlx`. esbuild's postinstall step only checks its platform binary, and Taskless works without it.
