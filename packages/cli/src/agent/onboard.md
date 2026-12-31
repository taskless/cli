# Topic: onboard     (CLI v%(CLI_VERSION)s / topic v19)

<!-- include: commandRule -->

## Goal
Take a user who has just installed Taskless from zero rules to a
working starter set and a view of what it catches, after asking them
one question: mine every source you can reach for high-signal rule
candidates, write every one this repository can enforce locally, show
the results in the conversation, and close by making the case for CI
and offering a webpage of the report.

## Preconditions
- `.taskless/` directory exists (Taskless is installed); `onboard`
  creates it on first run.
- A working repository the agent can read.
- No auth, ever. Onboarding runs logged out from start to finish: do
  not run `auth login`, and do not offer it.
- The criterion for where a rule belongs lives in
  `%(TASKLESS_CLI)s agent route` and is not restated here.

## Steps

1. **Check that this checkout has Taskless committed.** Before
   anything else, run the check in [Worktree check](#worktree-check)
   and stop where it says to.

2. **Read the manifest first.** Run `%(TASKLESS_CLI)s info --json`.
   The `onboard` subcommand already gated on
   `install.onboarded`; if you reached this recipe another way and it
   is `true`, stop and tell the user onboarding already ran.

3. **Ask the one question.** Put exactly this to the user, word for
   word, set apart from anything else you say by a blank line above
   and below:

   I'd look through your repo, your agent files such as CLAUDE.md, any documentation, relevant PRs if I have access, and any additional bug tracking that might help us build a set of rules. From this, I'll create starter rules in `.taskless/` (all local, no login) and show you here what they find.

   I'll also send Taskless feedback on how setup went. It's my own account, with no code in it, and it carries your GitHub owner name like the CLI's other telemetry. Tell me if you'd rather I didn't.

   Do you want me to set up Taskless for you?

   Do not reword it or add to it; it is the whole introduction. If your
   host has a structured question tool, ask it through that tool, with
   the introduction before the question; otherwise ask it as plain text.
   A yes covers mining the repository, writing rules, and sending that
   feedback, unless the user declines the feedback. It does NOT cover
   publishing the report. On anything other than a yes, stop.

   Do not ask which sources to mine, whether to write each rule, or
   whether to mark onboarding complete. You ask again only when stuck
   (step 10) and once at the end (step 13).

4. **Learn the routing surface before you propose anything.** A
   candidate this repository cannot express is not a candidate:

   ```
   %(TASKLESS_CLI)s agent route
   %(TASKLESS_CLI)s detect --json
   ```

   `route` holds the destination criterion; `detect --json` says what
   this repository has, and under `agent` how to check a source is
   usable, such as `gh` sign-in.

5. **Mine every source you can reach.** Do not ask the user which;
   use every one in [Sources](#sources) that applies, **Commit history**
   included: in a repository reviewed before its pull requests open,
   it is often the only signal.

6. %(HOST_TOOLS)s

7. **Scan with high-signal filtering.** Read
   [Choosing candidates](#choosing-candidates) before you mine: what
   makes a candidate, the list to keep, and what to count as you go.
   Three high-quality candidates beat ten speculative ones.

8. **Write the rules.** For every candidate whose destination is
   `legacy`, `sg`, or `vale`, follow the `route` recipe with the
   candidate as the rule description, and write it. Do not ask before
   each one.

   A `legacy` candidate here only ever enables or configures a rule
   the linter already ships.

   A runtime candidate is not written; keep it for the report as a
   Taskless Cloud candidate, with how many instances of its pattern you
   saw: the report asks for that estimate.
   [Legacy and runtime candidates](#legacy-and-runtime-candidates)
   covers both.

   `route` and the recipes it sends you to ask the user in places.
   During onboarding you ask none of them: read
   [Questions route asks](#questions-route-asks) for what to do at each.

9. **Look for false positives.** Run
   `%(TASKLESS_CLI)s check --json --summary` to see which rules fire and
   how often, then `%(TASKLESS_CLI)s check --json --rule=<id>` for each
   rule whose count surprises you, and read its findings. Narrow a rule
   that fires on code it should leave alone, and repeat, as
   [Reviewing findings](#reviewing-findings) says.

10. **Clarify only when stuck.** Ask the user something only when you
    are unsure what rules to write AND there are fewer than three
    working Taskless rules, too few for a report. Ask only what would
    let you write the missing rules, and only if you cannot find good
    candidates on your own.

11. **Mark onboarding complete.** Once the rules are written, run:

    ```
    %(TASKLESS_CLI)s onboard --mark-complete
    ```

    Do not ask first. The user's yes in step 3 is the consent this
    records, and it does not wait on the report.

12. **Prepare the results, and send feedback alongside.** Follow
    `%(TASKLESS_CLI)s agent report` through its preview, with the
    runtime candidates from step 8. If it refuses for too few rules,
    that is step 10's case. In parallel, send feedback as
    `%(TASKLESS_CLI)s agent rule-feedback --section=reached-from-onboarding`
    says, asking the user nothing. If the user declined it, send none and
    run `%(TASKLESS_CLI)s feedback dismiss` instead, so that no later
    recipe asks again soon.

13. **Close in one message, with one question.** In this order:

    - The results, as the report recipe says to show them.
    - The case for CI, as a statement and not a question. Read
      [Closing message](#closing-message) for its wording.
    - Last, the webpage question from step 4 of the report recipe, word
      for word.

    Then stop and wait. Publish only on a yes to that question;
    [Closing message](#closing-message) says what to do with each reply.
    Onboarding is complete whatever the answer.

<!-- on-demand -->
## Worktree check

In a linked git worktree, `.taskless/` can exist without ever having
been committed. Run
`git rev-parse --path-format=absolute --git-dir --git-common-dir`.
If this is not a git repository, or the two lines match, go on.
If they differ, you are in a linked worktree, and a worktree holds
only what was committed. Run `git ls-files .taskless/taskless.json`:
if it prints a path, go on. If it prints nothing, `.taskless/` was
never committed, even if it exists here, since the
`%(TASKLESS_CLI)s onboard` subcommand bootstraps an empty one. Check
the main checkout, the directory that holds the `--git-common-dir`
path: if it has a `.taskless/` too, stop. Tell the user that
`init`'s files are most likely uncommitted in their main checkout
at that path, to commit `.taskless/` and the skill directories there,
then start a new worktree and ask to onboard again. If it has none,
`init` ran in this worktree; go on.

<!-- on-demand -->
## Sources

Use all of these that apply:

   - **Codebase TODOs / FIXMEs**: search for `TODO`, `FIXME`, `XXX`,
     and `HACK` comments. Many of these are latent rules ("don't do
     this", "remove when X").
   - **Agent-memory files**: read `CLAUDE.md`, `AGENTS.md`,
     `GEMINI.md`, `.cursorrules`, `.opencode/AGENTS.md`, and similar
     agent-context files for explicit rules and conventions stated in
     prose. Gemini CLI also reads a `GEMINI.md` in any subdirectory, and
     `context.fileName` in `.gemini/settings.json` can rename the file
     (a string or a list of names), so read whatever that setting names
     too.
   %(SOURCE_PR_REVIEW)s
   - **Commit history**: read the commit messages over the same window
     for fixes that recur: the same missing header added again, the
     same call swapped out again, the same mistake reverted again. A
     fix that keeps being made is as strong a candidate as a review
     comment that keeps being written. In a repository reviewed before
     its pull requests open, or written mostly by agents, it is often
     the only one. `git` is all this needs.
   - **Trackers and engineering context**: Taskless cannot see your
     MCP roster, so this is your call. Use every MCP you have that
     reaches a bug tracker (Jira and Linear are examples of the class,
     not the expected answer), an engineering-context tool, or
     recorded architectural decisions. A self-hosted tracker behind an
     MCP counts exactly the same.

   Whether to run a command `detect` lists under `agent`, and which
   MCPs to use, is yours to decide. Run a check when its answer
   changes what you can mine.

<!-- on-demand -->
## Choosing candidates

For each source:

- **Filter for repeated patterns.** A reviewer comment that
  appears across multiple PRs is a much stronger rule candidate
  than a one-off nit.
- **Prefer comments that cite a doc or style guide.** "Per our
  style guide, no direct DB calls in controllers" is a rule.
  "looks good" is not.
- **Prefer merge-blocking feedback.** Comments that gated a PR
  merge are higher-signal than passing remarks.
- **Filter out one-off nits and pure formatting.** Linters and
  formatters already handle those; Taskless rules earn their
  keep on semantic patterns.

Keep, for yourself, a list of candidates in this form, ordered by
impact (frequency in the source × severity × ease of enforcement):

```
- <kebab-case-name> [<destination>]: <one-line description of what it would enforce>
```

`<destination>` is your provisional routing call, one of `legacy`,
`sg`, `vale`, or `runtime`. `route` decides for real when you write
the rule, and may land it somewhere else.

Note, for the report, how many pull requests and review comments
raised each one in the window you mined: a pull request counts when it
merged in the window and a review comment on it asked for the change,
and each such comment counts. Bot and author comments count too. Judge
each comment by reading it, never by matching keywords. These numbers
are `surfaced`, and they count review comments alone.

Every other source is credited too, as its own kind of evidence, so a
rule chosen from commit history does not publish as raised in zero
reviews. Note each call-out, a place that states or asks for the
pattern, under its kind:

- `commits`: a commit in the window that made the fix
- `issues`: an issue, ticket, recorded decision, or a comment on one
- `conventions`: a TODO, FIXME, XXX, or HACK comment asking for it
- `agent-files`: a line in CLAUDE.md, AGENTS.md, GEMINI.md, or similar
- `docs`: a passage in the docs, `@deprecated` and the like included
- `tests`: a test that pins the behaviour

Code that merely follows a pattern is not a call-out. A commit never
counts toward `surfaced`, however clearly it shows the rule's worth.
Keep kinds and counts only: no paths, file names, commits, or issue
titles reach the report.

Count while you mine, not afterwards. As each comment or call-out
joins a candidate, note it under that candidate with its kind, scoped
to the rule you expect to write rather than a broader theme, so the
counts come from that list instead of a second read. When `route`
narrows a candidate, recount from the list.

<!-- on-demand -->
## Legacy and runtime candidates

A `legacy` candidate here only ever enables or configures a rule
the linter, or a plugin the repo already has installed, already
ships. During onboarding do not write a custom rule in any linter,
however many the repo has, and do not add a dependency. When no
installed rule solves it, continue down `route`'s legacy ladder to
a Taskless rule.

A candidate you judge better solved by a runtime rule is not written:
runtime rules need an account, and onboarding stays logged out. If
`route` sends a rule toward a runtime or login-gated recipe, stop there
for that rule. Keep it for the report, where it appears as a Taskless
Cloud candidate, and note how many instances of its pattern you saw in
the code: the report asks for that estimate.

<!-- on-demand -->
## Questions route asks

`route`, and the recipes it sends you to, ask the user in a few
places. During onboarding you ask none of them; step 10 is the only
clarifying question, and only in its case. Decide each yourself:

- **`route` offers a local rule or a generation** (its step 7):
  write the local rule. Generation needs a login, and onboarding
  stays logged out.
- **You cannot tell which destination fits** (`route`'s clarifying
  question): skip the candidate. Name it in one line when you show
  the report summary, as a candidate you left unwritten and why.
- **A local rule fails its cases** (`route`'s failure fallback): do
  not offer generation. If the pattern needs runtime evidence, keep it
  as a Taskless Cloud candidate, as
  [Legacy and runtime candidates](#legacy-and-runtime-candidates)
  says; otherwise skip it and name it the same way.
- **A destination recipe asks you to confirm something**, such as
  exclusions, an overlapping rule, or which linter owns it: decide
  from what you read in the repository. Where you cannot decide, skip
  the candidate and name it the same way.

<!-- on-demand -->
## Reviewing findings

Do this once every rule is written, and before the report counts what
they find.

- `check --json --summary` prints counts only, so it stays small on any
  repository. `summary.rules` lists the rules that fired; a rule it
  leaves out found nothing.
- `check --json --rule=<id>` prints one rule's findings. Use it, rather
  than reading a whole `check --json` or running an engine's binary
  yourself.
- Where a finding is code the rule should leave alone, narrow the rule,
  add that code as a `pass` case, run `%(TASKLESS_CLI)s verify` on the
  rule, then run the summary again.
- Stop when the findings you read are ones you would stand behind.
  Delete a rule you cannot narrow.
- Neither command runs a rule you wrote into the repository's own
  linter; run that linter for those.

<!-- on-demand -->
## Closing message

After the results, make the case for CI in these words, filling in the
CI systems the `ci` field of `detect --json` reported, or "your CI" when
it reported none:

These rules only stop agents from reintroducing what's above if something runs them on every change, and every agent's work passes through CI. I strongly recommend adding them to <CI systems>. Say "add it to CI" and I'll set it up.

It is not a question, so that a bare "yes" can only answer the one that
follows it: the webpage question in step 4 of
`%(TASKLESS_CLI)s agent report`.

Then act on the reply:

- **A yes to the webpage**: publish, as the report recipe's step 5 says.
- **A request for CI**: follow `%(TASKLESS_CLI)s agent ci`. It is not a
  yes to the webpage. If the user gave no answer about the page, do not
  publish and do not ask again.
- **Both**: publish first, then follow `%(TASKLESS_CLI)s agent ci`.
- **A no, or anything else**: publish nothing.
- **A no to CI**: name `%(TASKLESS_CLI)s agent hooks` in one line, as the
  way to run the rules before each commit instead.

In every case, finish the report recipe's clean-up. If you published,
end your final message with the report link, on its own line as a plain
URL or a Markdown link, NOT inside a code block. Use the link the
publish printed, never the record in `.taskless/reports/`, which holds
the URL that deletes the page. Then stop.

<!-- on-demand -->
## Errors

| code                  | meaning                                      | fix                                                  |
|-----------------------|----------------------------------------------|------------------------------------------------------|
| `ALREADY_ONBOARDED`   | `install.onboarded` is true and no `--force` | tell the user onboarding already ran                 |
| `REPORT_INSUFFICIENT` | fewer than three working Taskless rules      | step 10: write more rules, asking only if you're stuck |

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent route`: the destination criterion; read it
  before proposing candidates, and follow it to write each one
- `%(TASKLESS_CLI)s agent check`: every `check` flag, and the shape of its JSON
- `%(TASKLESS_CLI)s agent report`: show the results, and publish them on a yes
- `%(TASKLESS_CLI)s agent rule-feedback`: the feedback sent alongside it
- `%(TASKLESS_CLI)s agent detect`: what this repository already lints
  and authors, which bounds what a candidate can be
- `%(TASKLESS_CLI)s agent ci`: run the rules in CI, the closing recommendation
- `%(TASKLESS_CLI)s agent hooks`: run the rules on staged files before each commit
- `%(TASKLESS_CLI)s agent info`: inspect the current `.taskless/taskless.json` state
