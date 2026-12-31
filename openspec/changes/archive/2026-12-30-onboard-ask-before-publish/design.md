## Context

The maintainer decided the shape: results in the conversation, nothing uploaded by default, a question before publishing, only a yes publishes. Two points were left open and settled in review: how the question sits with the CI offer, and how to disclose the feedback.

## Decisions

### Two closing questions, never in one message

Two questions in one message make a bare "yes" ambiguous, and here a wrong reading publishes a page. So onboarding shows the results and asks only about the webpage, waits, and publishes or does not. Only then does it ask about CI. The page comes first because it is about the results the user has just read.

Alternatives:

- **CI as a statement above a single webpage question.** Unambiguous and one round shorter, but it asks for CI less directly, and CI is what makes the rules useful.
- **Both questions in one structured prompt.** Unambiguous only where the host has a multi-question tool.

### The feedback is disclosed in the opening question, with a way to decline

Feedback is sent before the closing question, so consent has to come first. The opening introduction says it will be sent and invites the user to decline.

It does not call the feedback anonymous. Survey events carry the standard telemetry properties, which include the GitHub owner name, and a signed-in user's events carry their account id. The introduction says it is tagged with the owner name, and holds no code. The `rule-feedback` recipe now tells the agent to keep code and file names out, so that the statement holds.

### `--preview` on `--from`, rather than a new default

Making `--from` stop publishing would break every recipe an older skill still follows. A flag leaves it alone. The preview makes every check a publish makes, so a yes does not then fail on a bad facts file.

### The preview says more per rule than the published summary

The published summary leaves per-rule problem counts to the page. A user who declines the page has only the conversation, so the preview carries them.

### `agent report` always asks

A user who asks for "a report" may not know it is a public page. One question is a small cost, and it means there is one path to a publish rather than one per caller. The wording lives only in the `report` recipe, and onboarding points to it.

## Risks

- An agent may skip the question. Nothing in the CLI can tell; the recipe is the control, as it is for every other consent.
- The page's 30-day life is stated in the question and set by tskl.es. If tskl.es changes it, the wording has to follow.
