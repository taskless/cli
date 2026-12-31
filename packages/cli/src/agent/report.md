# Topic: report     (CLI v%(CLI_VERSION)s / topic v15)

<!-- include: commandRule -->

## Goal
Show the user a Taskless report: what this repository's Taskless rules
catch, built from what the CLI can measure plus what you learned in this
session. The results are shown in the conversation. On a yes to one
question, and only then, publish them as an unlisted page on tskl.es.
The same recipe regenerates a report later and deletes one on request.

## Preconditions
- At least three working Taskless rules: `sg` or `vale` rules under
  `.taskless/rules/`, or rules you wrote into the repository's own
  linter. The CLI enforces this and tells you when it is not met.
- No auth required. Showing a report publishes nothing, and publishing
  does not log in and is not tied to an account.
- tskl.es does NOT redact anything. Whatever you put in the facts file,
  and every fixture the CLI publishes, is visible to anyone with the
  link. The CLI withholds what its patterns catch; anything you cannot
  vouch for beyond that is yours to withhold.

## Steps

1. **See what the CLI already knows.** Run:

   ```
   %(TASKLESS_CLI)s report
   ```

   It prints a JSON draft: the repository scope, every rule under
   `.taskless/rules/` with its engine, language, test status and first
   fixtures, and `missing`, the facts only you can supply. Read
   `missing`; it is the checklist for the next step.

   The draft also carries what the rules find in the code today:
   `violations` and `files` on each rule, and `findings` across all of
   them, counted by the CLI's own scan. You cannot supply or change
   these. When they are absent, `unmeasured` says why, and the report
   says so instead. A `legacy` rule in the facts also leaves them out,
   since the CLI does not run another linter's rules. Not counted is
   not zero: never tell the user the rules found nothing.

2. **Supply what is missing.** Write
   `.taskless/.tmp-report.json` following
   [Facts schema](#facts-schema). Every entry comes from this session
   or from sources you can reach now, never from guesswork you present
   as measurement:

   - `window`: the span of history you mined, as dates.
   - `history`: what that window held. Merged pull or merge requests,
     review comments, the ones an agent helped write, and how many
     recurring review patterns were rule-shaped versus judgment calls.
     A zero is honest only for a source you read and found empty, not
     for one you did not read.
   - `rules`: one entry per rule the draft listed, with a title a
     reader understands, an `explain` written as
     [Explaining a rule](#explaining-a-rule) says, its `surfaced`
     counts, and its `sources` and `evidence`, all counted as
     [Counting evidence](#counting-evidence) says. The draft's
     `tests` hold the code the report will show and, in `examples`, the
     case it came from. If another case shows the rule better, name it
     in the entry's `examples`.
   - `legacy`: rules you wrote into the repository's own linter, which
     the CLI cannot see. Each one needs an `explain` too.
   - `cloud`: runtime-shaped candidates you judged better solved by a
     runtime rule and did not author. Count their `surfaced`,
     `sources` and `evidence` the same way, and give each one an
     `explain`. Give each one
     `estimatedViolations`: how many instances of its pattern you
     estimate are in the code today, made as
     [Estimating violations](#estimating-violations) says. No rule has
     run, so this is an estimate, and it is published as one.
   - `redaction`: what you removed yourself, by kind, and any fixture
     you choose not to publish. Names of people and customers are
     yours to judge; the CLI's patterns cannot see them.

3. **Show the results.** Run:

   ```
   %(TASKLESS_CLI)s report --from=.taskless/.tmp-report.json --preview
   ```

   It makes every check a publish makes, publishes nothing, and prints
   the results: each rule with its evidence by kind and what it found, the
   total in the code today (or that it was not counted, and why), and
   what review raised over the window. Relay it to the user as ordinary
   chat text, NOT inside a code block or quote. Keep its content and
   order; do not add, drop, or reword facts, and render the rules as a
   list.

   If you restate any of the report's numbers in your own words, keep
   the kinds apart and label each: counts the CLI found **in the code
   today**, counts mined **from review over the window**, and a cloud
   candidate's instances, which are **your estimate**. A rule with 75
   violations today that was raised in 23 pull requests has two
   different numbers, and neither is the other.

   On failure it prints `Error (<code>): <message>`. Handle the code
   as [Errors](#errors) says.
   `REPORT_INSUFFICIENT` is the only one that may involve the user: if
   you are unsure what further rules to write, ask the user only what
   would let you write the rules the message says are missing, write
   them, and run this step again. Otherwise write the rules without
   asking.

4. **Ask before publishing.** Put exactly this to the user, word for
   word, as the last thing in the message that shows the results:

   Would you like a webpage version of this report? I'd publish it to tskl.es as an unlisted page: anyone with the link can read it, with no login. It names this repository and shows the rules, their example code, and the counts above. It expires after 30 days, and I can delete it sooner if you ask.

   If your host has a structured question tool, ask it through that
   tool. Ask even when the user requested a report: they may not know
   that it is a public page. Then stop and wait. Only a yes to this
   question publishes. An earlier yes, such as the one that started
   onboarding, does not. On anything else, publish nothing, do not ask
   again, and go to step 6; the results are already shown.

5. **Publish, on a yes.** Run:

   ```
   %(TASKLESS_CLI)s report --from=.taskless/.tmp-report.json
   ```

   Handle a failure as in step 3. On success it prints the summary
   again, with the link and when it expires. The user has seen the
   results, so do not repeat them: give the link on its own line, as a
   plain URL or a Markdown link and NOT inside a code block, with the
   expiry date, and say that you can delete the page if they ask.

6. **Clean up.** Delete `.taskless/.tmp-report.json`, whether or not
   you published. After a publish, the CLI keeps a record in
   `.taskless/reports/`, which is gitignored because it holds the URL
   that deletes the page. Do not print or paste that file's contents.

7. **Delete on request.** If the user asks to delete the report, run:

   ```
   %(TASKLESS_CLI)s report --delete=<record>
   ```

   `<record>` is the file name the publish summary named, under
   `.taskless/reports/`. The record is removed only once tskl.es
   confirms the deletion. Tell the user cached copies of the page may
   be served for up to a day afterwards.

<!-- on-demand -->
## Explaining a rule

Every rule in the facts, written or candidate, carries an `explain`:
your take on why the rule is worth holding in **this** codebase, in
one or two sentences. It is published beside the title, so a reader
who never saw the session understands what the rule protects.

- Say what goes wrong without the rule, and what holding it buys.
  "Direct fetch calls skip the retry and auth refresh the API client
  adds, so each one fails differently when a session expires." says
  both.
- Ground it in what you saw: the review comments, the code, the bug
  the pattern caused. Do not restate the title.
- No counts. The report already carries `violations`, `surfaced`,
  `evidence` and `estimatedViolations`, labelled apart; a number in
  prose is another copy that can contradict them.
- No names, hosts, or contact details. The CLI screens `explain` like
  `title` and refuses the publish if its patterns match.

<!-- on-demand -->
## Counting evidence

Every agent counts the same way, so reports from different sessions
compare. Use the list you kept while mining; do not re-read.

`surfaced` counts review comments, and only those:

- **`surfaced.prs`**: pull or merge requests merged inside `window`
  with at least one review comment asking for the change the rule
  enforces.
- **`surfaced.reviewComments`**: the review comments on those pull
  requests that ask for that change. Count inline review comments and
  review bodies.
- **Every author counts.** A comment from a bot account or from the
  pull request's own author counts the same as a reviewer's: each one
  spent cycles, tokens, time, or money.
- **Judge each comment by reading it.** A comment counts when a reader
  would say it asks for the change the rule enforces. Do not match
  keywords: "fixed" or "removed" in a reply says nothing about which
  rule it concerns.
- A comment that asks for two rules' changes counts once for each.
- **Only review comments count toward `surfaced`.** A fix-up commit, a
  `git blame` date, or a finding in the code today is not a review
  comment, however well it shows what the rule is worth.

`sources` lists the kinds a rule came from, each once, and `evidence`
counts its call-outs per kind: places that state or ask for the
pattern. Code that merely follows a pattern is not a call-out.

| Kind          | One call-out is                                         |
| ------------- | ------------------------------------------------------- |
| `reviews`     | a review comment; its count is `surfaced`, not evidence |
| `commits`     | a commit inside `window` that made the fix              |
| `issues`      | an issue, ticket, recorded decision, or comment on one  |
| `agent-files` | a line in CLAUDE.md, AGENTS.md, GEMINI.md, or similar   |
| `conventions` | a TODO, FIXME, XXX, or HACK comment asking for it       |
| `docs`        | a docs passage, `@deprecated` and the like included     |
| `tests`       | a test that pins the behaviour                          |

- Commits count inside `window`; every other kind as you found it.
- A listed `commits`, `issues`, `docs`, or `tests` needs its count.
  `agent-files` and `conventions` may be listed without one.
- Listing `reviews` needs at least one counted review comment.
- Give `sources` on every rule or on none.
- Kinds and counts only. No path, file name, commit, or issue title
  goes in the facts.

<!-- on-demand -->
## Estimating violations

A cloud candidate's `estimatedViolations` answers one question: how
likely is this pattern happening in the code now? Zero is a fine
answer, but only after you have looked. Not having searched is not
evidence that the code is clean. Make the estimate in good faith, and
quickly:

- **Spend a handful of searches, not an audit.** Do not read whole
  files or start other agents for it.
- **Start from the real shape.** If a commit fixed the pattern, look
  at what it changed and search for that, not for a form you guessed.
  A pattern fixed more than once is likely to remain somewhere.
- **Search for the problem, not the protection.** A search for the
  helper that escapes, or the guard that checks, finds the places
  already right and says nothing about the places still missing it.
- **Know which kind of pattern it is.** A syntactic one (a call, an
  import, a setting) can be searched for directly, and the count is
  close to exact. A data-flow one (input reaching an output
  unprotected) cannot: find where the data comes out, then the places
  that lack the protection. Those are suspects, not confirmed
  instances.
- **Check two or three hits by hand,** and scale the count by how
  many held up.
- **Write the low end of your range.**

<!-- on-demand -->
## Facts schema

The `--from` JSON file conforms to:

```json
%(INPUT_SCHEMA)s
```

<!-- on-demand -->
## Errors

| code                     | meaning                                                         | fix                                                                       |
|--------------------------|-----------------------------------------------------------------|---------------------------------------------------------------------------|
| `REPORT_INSUFFICIENT`    | fewer than three working Taskless rules                         | write the missing rules (step 3), then retry                              |
| `REPORT_INVALID`         | the facts file, or the assembled report, failed validation      | the message names each field; fix the facts file and retry                |
| `REPORT_REDACTION`       | a title, explanation, or label you wrote looks like it holds a secret or contact detail | rewrite the field the message names without it      |
| `REPORT_TOO_LARGE`       | the report is over tskl.es's size limit                         | withhold long fixtures or drop cloud candidates, then retry               |
| `REPORT_RATE_LIMITED`    | tskl.es is limiting publishes from this address                 | wait a minute, then retry                                                 |
| `REPORT_PUBLISH_FAILED`  | tskl.es could not store the report; nothing was published       | retry later                                                               |
| `REPORT_PUBLISH_UNKNOWN` | publishing timed out; a report may exist                        | tell the user; do not retry on your own, since a retry may duplicate it  |
| `REPORT_RECORD_FAILED`   | the report is live, but its record could not be written         | give the user the URL and delete URL the message names, since nothing else holds them; do not retry, since a retry publishes a second report |
| `REPORT_NOT_FOUND`       | no record by that name in `.taskless/reports/`                  | list the directory and use a file name from it                            |
| `REPORT_NOT_AVAILABLE`   | tskl.es has no report for that delete URL                       | it was already deleted, expired, or has not propagated yet; do not retry  |
| `REPORT_DELETE_FAILED`   | tskl.es did not delete the report                               | the record is kept; retry later                                           |

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent onboard`: the onboarding flow that ends by
  showing a report
- `%(TASKLESS_CLI)s agent route`: how to author a rule, when the report
  needs more of them
- `%(TASKLESS_CLI)s agent ci`: run the rules in CI, so they keep
  catching what the report shows
