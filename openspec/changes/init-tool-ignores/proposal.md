## Why

Issue #732, the first of its "two smaller things". After `taskless init`, a project's formatter (prettier) and type-aware linter (typescript-eslint) failed on files Taskless installed: `.taskless/bin/cli.mjs`, `cli.lock.json`, `taskless.json`, the skill file, and the rule fixtures under `.taskless/rules`. The person had to find and exclude each one by hand. A formatter that rewrites an installer-owned file also churns, because the next `init` writes it back; a fixture is code meant to trip a rule, outside any `tsconfig`, so a type-aware linter cannot parse it at all.

## What Changes

- `init` (batch and wizard) names, for each formatter or linter `detect` already recognises that walks the whole tree (prettier, eslint, biome, oxlint, ruff, black), the ignore entries it needs: `.taskless/` for every one, plus each tool directory's Taskless skill stub for prettier, which formats markdown. Each entry carries the file it goes in and a snippet in that tool's syntax.
- A tool is left out once its root config or ignore file mentions `.taskless` (for black, the escaped `\.taskless` its regex needs), so the notice disappears once the project has dealt with it and is not a permanent line in every `init`.
- `init --json` carries the same list as `ignores`, always present. The `init` recipe tells an agent to offer the edit, in the same commit as the install, and to make it only when the user agrees.
- `init` prints and never writes. These are the person's configs; several are code (`eslint.config.js`, `oxlint.config.ts`) or JSON with comments, none is a file `init` owns, and `init`'s only writes outside `.taskless/` are its own skill stubs and permission rules.
- `detect` is unchanged: it runs before anything is installed, so there is nothing yet to ignore and no stub paths to name.

Not breaking. The bump is `patch`.

## Delivery shape

**Single PR.** One module, its call sites in `init` and the wizard, the recipe text and tests; the spec, implementation, and archive land together.
