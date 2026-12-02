---
"@taskless/cli": patch
---

`--local` is the new name for `--anonymous`. It runs a command in local mode: no Taskless API call, no auth lookup, and only rules that can run without the service. `--anonymous` keeps working as an alias on every command, so existing scripts, CI configs and git hooks need no change, but docs, recipes and the Taskless skill now use `--local`, and messages the CLI prints name it (for example the `check` notice now reads "`--local` was set"). `info --json` still reports `authState: "anonymous"` when the probe is skipped.
