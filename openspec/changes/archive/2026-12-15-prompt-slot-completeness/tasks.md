## 1. Slots

- [x] 1.1 Let slots nest in `src/prompts/slots.ts`, and remove a section's heading when its last passage goes, with or without a blank line under the heading
- [x] 1.2 Split the shared fixture passage so `case-linters` sits inside `case-sources`, and word the `mechanics: false` bullet for a host with or without evidence
- [x] 1.3 Mark every passage taskless/cli#756 lists, and the ones the completeness test finds beyond it
- [x] 1.4 Compare every exported topic's rendering with an `origin/main` build

## 2. Completeness

- [x] 2.1 Test each recipe with every slot empty: on-demand sections excluded, then only the pinned local ones; no link into a pinned section; no empty section left
- [x] 2.2 Confirm the test fails when a local-only passage is added outside a slot

## 3. Release and checks

- [x] 3.1 Extend the pending `prompt-host-slots` changeset; run `pnpm typecheck`, `pnpm lint` and the test suite
