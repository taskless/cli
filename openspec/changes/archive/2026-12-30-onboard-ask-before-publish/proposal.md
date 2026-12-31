## Why

Onboarding's opening question says it will "generate a report". It does not say that the report is a page on tskl.es that anyone with the link can read, and the recipe publishes it without asking again. The same yes covers sending onboarding feedback, which the question does not mention either. CLI survey feedback raised it: with a private repository, or a policy against external publishing, a user cannot tell what the yes includes (#768).

## What Changes

- Onboarding shows its results in the conversation and uploads no report.
- It ends with one question: does the user want a webpage version? The question says the page is unlisted and that anyone with the link can read it. Only a yes publishes.
- The CI recommendation stays, above that question, as a statement that tells the user what to say to accept it.
- The opening question says that feedback on the setup will be sent, what it carries, and that the user can decline it.
- `taskless report --from=<file> --preview` prints the finished results and publishes nothing.
- `agent report` shows the results first and asks the same question before it publishes, onboarding or not.
- `report --from=<file>` without `--preview` still publishes, unchanged.
- Delivery shape: **single PR**. One reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-onboard`: discloses the feedback, shows the results, and closes with one question.
- `cli-report`: gains `--preview`, and its recipe asks before publishing.
- `cli-feedback-survey`: onboarding feedback can be declined, and holds no code.

## Impact

- `packages/cli/src/commands/report.ts`, `src/report/summary.ts`, the `onboard`, `report` and `rule-feedback` recipes, `README.md`, and tests.
- Fewer reports will be published, since each now needs a yes.
