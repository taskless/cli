## Context

The maintainer decided the shape: results in the conversation, nothing uploaded by default, one question at the end, only a yes publishes. Two points were left open, and this change proposes an answer to each: how the question sits with the CI offer, and how to disclose the feedback.

## Decisions

### The CI offer becomes a statement, above the one question

Two questions in one message make a bare "yes" ambiguous, and here a wrong reading publishes a page. Two messages make the end longer, and the second is easily missed. So the closing message holds the results, then the CI recommendation as a statement ("Say 'add it to CI' and I'll set it up"), then the webpage question. A bare "yes" can only mean the page.

The cost is that CI is no longer asked as a question, so fewer users may take it up. The wording stays a strong recommendation to offset that.

Alternatives:

- **Both questions in one structured prompt.** Unambiguous where the host has a multi-question tool, ambiguous where it does not.
- **CI first, then the page in a second message.** Unambiguous, but two rounds, and the page question arrives after the CI work, far from the results.

### The feedback is disclosed in the opening question, with a way to decline

Feedback is sent before the closing question, so consent has to come first. A second closing question would break "one question at the end". The opening introduction says it will be sent and invites the user to decline.

It does not call the feedback anonymous. Survey events carry the standard telemetry properties, which include the GitHub owner name, and a signed-in user's events carry their account id. The introduction names the owner name, and says there is no code. The `rule-feedback` recipe now tells the agent to keep code and file names out, so that the statement holds.

### `--preview` on `--from`, rather than a new default

Making `--from` stop publishing would break every recipe an older skill still follows. A flag leaves it alone. The preview makes every check a publish makes, so a yes does not then fail on a bad facts file.

### The preview says more per rule than the published summary

The published summary leaves per-rule problem counts to the page. A user who declines the page has only the conversation, so the preview carries them.

### `agent report` always asks

A user who asks for "a report" may not know it is a public page. One question is a small cost, and it means there is one path to a publish rather than one per caller. The wording lives only in the `report` recipe, and onboarding points to it.

## Risks

- An agent may skip the question. Nothing in the CLI can tell; the recipe is the control, as it is for every other consent.
- The page's 30-day life is stated in the question and set by tskl.es. If tskl.es changes it, the wording has to follow.
