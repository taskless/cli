## Context

Measured on ast-grep 0.51.4 and Vale 3.32.0 through the built `check`:

|                                         | `ast-grep-ignore` | Vale pair | What cannot be suppressed today         |
| --------------------------------------- | ----------------- | --------- | --------------------------------------- |
| Source files                            | works             | not read  | a Vale finding in a code comment        |
| JSX, comment on the line above          | not honored       | not read  | an ast-grep finding, in the usual place |
| Markdown                                | not honored       | works     | an ast-grep `Markdown` finding          |
| Plain text, Typst                       | not parsed        | not read  | any finding                             |
| Another comment between it and the code | not honored       | n/a       | a line that also needs another tool's   |
| Reports an unused one                   | yes               | no        | (a stale Vale pair goes unseen)         |

`scanProject` is the one scan `check` and `report` share, and every engine's findings are the same `CheckResult` there.

## Goals / Non-Goals

**Goals:** one comment that means the same for every engine, and a suppression a reviewer can see in the diff and in the output.

**Non-Goals:** suppressing by directory or from a config file (a rule's own scope does that), a baseline of existing findings, block ranges, and organization policy on who may suppress.

## Decisions

### 1. Name: `taskless-ignore: <rule-id>`, and the id is required

It follows `ast-grep-ignore: <rule-id>`, which the readers most likely to need it already know. Several ids are separated by commas. A bare `taskless-ignore` suppresses nothing and is reported. Requiring the id is worth the extra words for three reasons: a bare form would also silence rules written later, a reviewer could not tell which rule was set aside, and neither the unused check nor the per-rule count could name one. The cost is small, since `check` prints the id beside every finding.

### 2. Scope: one line, or the whole file

- **A line with other text on it** is the line the comment covers, wherever on it the comment sits.
- **A comment alone on its line** covers the comments directly below it and the first line of code after them. It can then sit above `@ts-expect-error`, `eslint-disable-next-line` or `ast-grep-ignore`, each of which has to touch the code, and it reaches a Vale finding in the prose of a code comment. A blank line ends it, so a stray comment does not reach far.
- **JSX:** `{/* ... */}` alone on a line counts as a comment alone on its line, so the line above works.
- **`taskless-ignore-file: <rule-id>`** covers the file, from anywhere in it. It is a separate word because ast-grep's version, a first-line comment followed by a blank line, stops covering the file when a license header is added above it.

A finding is matched by the line it starts on, as ast-grep does.

**Prose** uses the same-line form: `the text <!-- taskless-ignore: no-hedging -->`. Inside a line, an HTML comment does not end a list or split a paragraph, and it fits in a table cell. A comment on its own line works too, indented to the list item's text.

**A block pair is left out.** It needs rules for nesting and for a missing end, and Vale's own pair already covers long passages. It can be added later without changing these forms.

### 3. Recognition: ask the parser, then fall back to the line

The directive must be the first text of a comment.

- **Languages ast-grep parses:** one extra ast-grep scan for comment nodes whose text holds `taskless-ignore`. Of the 29 languages, 28 have a comment kind (measured); Markdown is below. Text in a string or template literal is not a comment, so it is ignored. The scan took 0.3s over this repository, and runs beside the engines.
- **Markdown:** a comment on its own line is an `html_block`. One inside a line sits in an `inline` or `pipe_table_cell` node, whose text is then read for `<!-- ... -->` outside code spans. Fenced code is none of these, so an example in a fence is not a directive.
- **Files ast-grep does not parse** (MDX, reStructuredText, AsciiDoc, TOML, SQL): a line is read by the comment openers of its extension, and only in files that have a finding. An extension with no known opener tries `#` and `//`.
- **Files with no comments** (plain text, most data files) have no inline form. The rule's own scope is the way to exclude them.

Alternative: match the text in every file. It needs no parser, but a string literal, or a recipe that documents the comment, would then be a directive and an unused one.

### 4. Reason: supported, optional

Text after `--` is the reason, as in ESLint, and is carried in `suppressed[].reason` of `check --json`. Requiring one invites filler text, and it can be made stricter later without changing the syntax. A project that wants it now can write an ast-grep rule over comments.

### 5. Unused comments are hints

An unused comment is reported under the id ast-grep uses, `unused-suppression`, at `hint`, with `source: "taskless"`. The message says which case it is: nothing to suppress, no such rule, or no rule named. It is judged per id, so one stale id in a list is named.

It is reported only when the answer is known: the rule ran in this run, and the parser found the comment. With `--rule`, `--local`, a skipped runtime rule or a failed engine, an id whose rule did not run is left alone. `report` leaves these hints out of its counts, as it does ast-grep's.

### 6. Runtime rules: the same comment, from the start

**Settled by the maintainer:** one phrase works for ast-grep, Vale and runtime rules. This part is how.

- **It filters what `check.ts` returned.** The comment never changes the matches the check is given, so the rule still sees all its evidence and its other findings are unaffected. The rule's files are not touched, so its signature and verdict are not either.
- **It goes where the finding is reported,** which can be a different file from the one the capture rule matched. The CLI reads the comments of every file a finding names, even one outside the paths or the diff given to `check`, or one ast-grep does not parse or git ignores, such as `.env`.
- **It names the rule's id,** the `ruleId` in the output, which is the rule's directory name. The id of a capture rule is not accepted.
- **A finding with no line** is about the whole file and needs `taskless-ignore-file`.
- **A rule that crashed, timed out or returned bad output** (`about: "not-checked"`) can never be suppressed.
- **A finding in a file with no comments,** such as `package.json`, has no inline form. Runtime rules are the likeliest to report there. The rule has to change instead.

It applies to a rule the organization issued as well as a local one. `check` only knows which rules are issued when logged in, so a difference would make the same tree pass logged out and fail logged in. Editing an issued rule still fails `check`: an edit loosens the rule for every file, while the comment names it and covers one place.

`ast-grep-ignore` is not a substitute. A bare one keeps the match from ever reaching `check.ts` (measured), which hides evidence and is not counted.

### 7. What the organization sees

**Recommended:** the run report counts ignored findings, per rule, apart from `summary`.

- `summary` keeps meaning "what the run reported", equal to the printed one. Adding ignored findings to it would show errors on a run that passed.
- A new `suppressed: { total, rules: [{ engine, ruleId, total }] }` sits beside it. An organization can then see that a rule is often ignored, which is a sign that the rule is wrong or is being avoided.
- It is counts only, as the report is today. The file, line and reason stay in `check --json` and in the code, where a reviewer sees them.
- Findings silenced by `ast-grep-ignore` or a Vale pair are not in it. The engines drop those before the CLI sees them, so the count is a floor.

The service has to accept the field before the CLI sends it, since a refused report loses the whole run. That is a change in the service's repository. The rest of this proposal does not wait for it.

### 8. Native directives keep working, unchanged

Each engine applies its own before the CLI sees a finding. Nothing is deprecated or rewritten. They still matter where ast-grep or Vale runs outside Taskless, such as in an editor. Where both comments cover one finding, the native one wins and the Taskless one is reported unused.

### Where it runs

In `scanProject`, after the engines and before `--changes-only` narrows, so `check` and `report` cannot disagree. The exit code is recomputed with `dispatchExitCode`, so an engine failure still fails the run. `verify` does not apply it: a fixture tests the rule, and a comment in one would hide what the rule does.

## Risks / Trade-offs

- [An agent suppresses a finding instead of fixing it] → The recipes require the user's agreement, and the count and `suppressed` make it visible. Nothing enforces it.
- [A `raw` Vale rule matches the comment's own text, when the rule id contains the word it flags] → A finding that lies wholly inside the comment naming its rule is suppressed too.
- [Until the service accepts `suppressed`, an organization sees ignored findings only as lower counts] → `check` still prints the number and lists them under `--json`.
- [An extra scan on every run] → It can run beside the engines.

## Found while building

- **Comment lines are covered, not skipped.** The first draft let a comment skip the comments below it to reach the code. A Vale finding in a code comment is on one of those lines, so it stayed reported. The comment now covers them as well as the line of code.
- **A bare `ast-grep-ignore` hides a `taskless-ignore` comment** from the scan that looks for it, as it hides any other match. A file that has one and a finding is read line by line as well.
- **A runtime rule's silence means little in a scoped run.** It can match in one file and report in another, so with paths or a diff a comment naming it is never called unused.
- **`rst` needs a blank line after a comment,** so one is skipped there.
- ast-grep's own `unused-suppression` hints used to reach `check.ts` as matches. Fixed separately (#790).

## Settled by the maintainer

One comment serves ast-grep, Vale and runtime rules from the start (decision 6). The maintainer also accepted each recommendation:

1. An ignore must name a rule id. A bare `taskless-ignore` suppresses nothing and is reported (decision 1).
2. The run report counts ignored findings per rule, counts only (decision 7).
3. A line form and a file form, with no block pair (decision 2).
4. The reason is optional (decision 4).
5. Unused comments are hints that never fail a run (decision 5).
6. A finding in a file with no comments, such as `package.json`, cannot be ignored. The rule changes instead (decisions 3 and 6).
