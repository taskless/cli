## 1. Slots

- [x] 1.1 Add `src/prompts/slots.ts`: find `<!-- slot: name -->` / `<!-- /slot -->` outside fences (refusing nested, unclosed, repeated and malformed markers), and apply host text, keeping a numbered step's marker and indentation; validate markers when a recipe loads
- [x] 1.2 Apply slots in the shared render path after `sprintf`, so every rendering (the `agent` command included) removes the markers; strip them from raw instructions
- [x] 1.3 Mark the slots in `create-sg-rule.md`, `create-vale-rule.md` and `route.md`; verify against an `origin/main` build that every exported topic renders byte-identically for unchanged options

## 2. Sections and API

- [x] 2.1 Add `selectSections` (include/exclude, links to omitted sections reduced to labels, unknown names throw) and a `sections` render option
- [x] 2.2 Export `listPromptSlots`, `listPromptSections` and the `PromptSlot`, `PromptSectionFilter`, `PromptSlotInfo`, `PromptSectionInfo`, `RawPromptOptions` types from `@taskless/cli/prompts`
- [x] 2.3 Test: pinned slot names per topic, no marker in any output, identity round-trip for every slot, replacement, extension, removal, indentation, unknown names, section include/exclude/link rewriting, the built entry

## 3. Release and checks

- [x] 3.1 Add a `patch` changeset; run `pnpm typecheck`, `pnpm lint` and the test suite
