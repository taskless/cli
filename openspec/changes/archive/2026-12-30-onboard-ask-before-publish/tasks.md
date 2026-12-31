## 1. Command

- [x] 1.1 Add `report --from --preview`, and refuse `--preview` without `--from`
- [x] 1.2 Render the results, with what each rule found

## 2. Recipes

- [x] 2.1 `report`: show the results, ask, and publish only on a yes
- [x] 2.2 `onboard`: disclose the feedback, and close with the results and the webpage question, then a separate CI question
- [x] 2.3 `rule-feedback`: honor a decline from the opening question, and keep code out

## 3. Docs and tests

- [x] 3.1 Update the README's "The onboarding report" section
- [x] 3.2 Test the preview against a fake tskl.es, and the recipes' wording and order

## 4. Changeset and verification

- [x] 4.1 Add the `patch` changeset
- [x] 4.2 Run `pnpm typecheck`, `pnpm lint`, and the full suite
- [x] 4.3 Archive the change
