## 1. Regions

- [x] 1.1 Read `taskless-ignore-start` and `taskless-ignore-end` in `ignore-comments.ts`, and find both halves
- [x] 1.2 Pair them per file and rule id in `ignore-regions.ts`
- [x] 1.3 Apply them in `apply-ignores.ts`, with the hints for a half pair and an unused one
- [x] 1.4 Test the pairing, each engine, a missing half, JSX, Markdown, and a file no parser reads

## 2. Docs

- [x] 2.1 Document the region in the recipes, within the size budget, and in the README
- [x] 2.2 Add the `patch` changeset

## 3. Verification

- [x] 3.1 Run `pnpm typecheck`, `pnpm lint` and `pnpm test`
- [x] 3.2 Archive the change, and check that no scenario was lost
