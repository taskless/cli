## 1. Recipes

- [x] 1.1 Move shared prose and `route`'s TypeScript prose into markdown; rename markers to camelCase
- [x] 1.2 Name each quirk and worked rule
- [x] 1.3 Cover `src/agent/shared/` in the Vale rules and `.prettierignore`

## 2. Renderer and export

- [x] 2.1 `pieces.ts`: parse, include, fill, extract
- [x] 2.2 `pieces`, `variant`, `getPiece`, `listPieces`, `values`; remove the flags and old accessors
- [x] 2.3 Move the `agent`, `onboard` and `update` commands and the survey invite over

## 3. Proof

- [x] 3.1 Pin every piece; round-trip, remove and raw-render each one
- [x] 3.2 Pin the local pieces and fail on a local-only mention elsewhere
- [x] 3.3 Compare every recipe the CLI serves, outline and full, with the previous build
