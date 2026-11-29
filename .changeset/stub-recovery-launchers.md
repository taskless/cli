---
"@taskless/cli": patch
---

The reference stubs Taskless installs into each tool directory now say that `pnpm dlx`, `yarn dlx` and `bunx` work in place of `npx` when restoring a missing `.taskless/skills/` file. An agent whose harness denies `npx` used to be pointed at a command it couldn't run. The restore command itself is unchanged and still version-free, so stubs don't move between releases. Your next `init` or `update` rewrites existing stubs once to add the sentence, so expect a one-line change in each tool directory's `SKILL.md`.
