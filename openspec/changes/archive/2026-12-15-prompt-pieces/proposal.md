## Why

A host that builds its own prompt from our recipes had six ways to change one: the Boolean flags `header`, `mechanics`, `directive` and `anonymous`, and the options `slots` and `sections`, each with its own flat list of kebab-case names. The flags decided for the host what it meant, and there was no way to take one passage and use it elsewhere. Inside the package, prose was split between markdown and TypeScript strings with no rule for which went where.

## What Changes

- **One tree of pieces.** The header, every section, every slot and every shared passage is a piece, nested as the document is and named in camelCase.
- **BREAKING: one option, `pieces`**, nested the same way, replaces `slots`, `sections`, `header` and `mechanics`. `directive` was the `agent` command's own and is now a `header` function there. `anonymous: true` is `variant: "local"`.
- **BREAKING: `getPiece(file, slot?, raw?)`, `listPieces(file)` and `values`** replace `getInstructions`, `getRawInstructions`, `listPromptSlots` and `listPromptSections`.
- **Shared prose moves to `src/agent/shared/*.md`**, pulled in with `<!-- include: name -->`: `commandRule`, `fixtureLayout`, `caseSources`. `route`'s commands and its paragraph per linter move from TypeScript into `route.md`. Placeholders are left for values and computed text.
- Each quirk of `create-sg-rule` and each worked rule of `create-vale-rule` is a piece of its own.
- `route` cites recipes by name where it repeated the fetch command, gives that command once in See Also, and no longer says nothing local validates a rule's `language:`. No other recipe's served text changes.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `cli-knowledge-prompts`: the piece tree, the `pieces` option and the `getPiece`, `listPieces` and `values` accessors replace flags, slots, sections and instruction accessors.
- `cli-agent`: the fetch-time directive and the one-command-per-call rule are pieces.

## Delivery shape

**Single PR.** The marker names, the files they are in, the option that addresses them and the tests that pin them change together, and no part is correct without the rest. It is past the usual size because prose moves from TypeScript to markdown unchanged and the old option's code and tests are deleted in the same step.

## Impact

- `packages/cli/src/prompts/` (`pieces.ts` replaces `slots.ts`), every `src/agent/*.md`, and the commands and the survey invite that render recipes.
- The only consumer of the export is Taskless's own service, which updates its calls when it takes the release, so this ships as a patch.
