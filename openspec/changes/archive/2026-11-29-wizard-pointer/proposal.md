## Why

Issue #708: a design partner ran `npx @taskless/cli` in a second project, saw what looked like nothing, then ran `npx @taskless/cli init` expecting the wizard back. `init` never prompts, so it did not bring the wizard back, and nothing said which command would.

On 0.13.8 a bare run starts the wizard in a fresh directory, a fresh git repository, and an already-initialized project, and a cancelled wizard already names the bare command, so the "nothing happened" report does not reproduce. Two gaps remain:

- `init` run from a terminal installs without saying the wizard exists or how to reach it.
- A bare run in a terminal with `CI` set skips the wizard and tells the person to "run from a terminal", which they already did.

The reporter's other question, whether `init` and then the onboarding prompt reach the same place, already has an answer in the output: `init` ends with the onboarding prompt, the same one the wizard ends with.

## What Changes

- `init`, when it runs where the wizard could have run (both streams a TTY, `CI` not set) and without `--json`, prints one line naming the bare command that opens the wizard. Agents, scripts, and CI never see it.
- The non-interactive preamble of a bare run says when `CI` is the reason the wizard did not start, naming the value, instead of telling the person to use a terminal.

Not breaking. The bump is `patch`.

## Delivery shape

**Single PR.** The change is two messages and their tests; the spec, implementation, and archive land together.
