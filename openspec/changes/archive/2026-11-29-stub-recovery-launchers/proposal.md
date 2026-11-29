## Why

Issue #717. Every reference stub ends with a recovery sentence naming `npx @taskless/cli init`. The command is fixed to `npx` on purpose: stubs are committed, and a pinned version or a per-machine launcher would rewrite them on every release or every teammate's install (#200, #227). In a repository whose agent settings deny `npx`, that leaves the agent at a command it cannot run. A CLI PMF survey run on 0.13.8 in a pnpm repo hit this. The agent recovered with `pnpm dlx`, but the stub never said that was an option.

## What Changes

- The recovery line gains a second sentence: `Use the same launcher you installed Taskless with: \`pnpm dlx\`, \`yarn dlx\` and \`bunx\` work in place of \`npx\`.`The first sentence is unchanged, so the recorded invocation is still read back from between "run`" and "` from the project root".
- The new sentence names no version and no machine, and is the same in every build, so it does not make stubs move per release or make builds rewrite one another's stubs.
- One-time migration: a stub whose recovery line lacks the new sentence is rewritten once by the next install, through the same check that already rewrites a stub with no recovery line.

Not breaking. The bump is `patch`.

## Delivery shape

**Single PR.** One sentence, its migration and tests; the spec, implementation, and archive land together.
