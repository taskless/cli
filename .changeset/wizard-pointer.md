---
"@taskless/cli": patch
---

`taskless init` run from a terminal now says it installs without asking and names the command that opens the setup wizard (`npx @taskless/cli` with no arguments), so running `init` to get the wizard back no longer leaves you guessing. Agents, scripts, CI, and `--json` don't see the line. A bare `npx @taskless/cli` in a terminal with `CI` set now says `CI` is why the wizard didn't start, where it used to tell you to run from a terminal you were already in.
