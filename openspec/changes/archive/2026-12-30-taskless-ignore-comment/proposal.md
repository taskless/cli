## Why

Suppressing one finding means knowing which engine its rule uses: `ast-grep-ignore` for ast-grep, a `vale <id>.<id> = NO` / `= YES` pair for Vale, and nothing for a runtime rule. The comment then ties the code to that engine. Vale reads no marker in source files, plain text or Typst, and ast-grep reads none in Markdown, so some findings cannot be suppressed at all. CLI survey feedback asked for per-line exceptions (#772).

## What Changes

- `check` honors one comment for ast-grep, Vale and runtime rules alike, applied to findings after the engines run:

  ```ts
  // taskless-ignore: no-eval -- input is a constant
  const total = eval(FORMULA);
  ```

- `taskless-ignore: <rule-id>` covers one line: its own when it shares the line with other text, otherwise the comments below it and the next line of code. `taskless-ignore-file: <rule-id>` covers the file. Both need a rule id, take several, and accept a reason after `--`.
- A comment that suppresses nothing, names no rule in the project, or has no id is reported as an `unused-suppression` hint. It never changes the exit code.
- Suppressed findings leave `results`, `summary` and the exit code. A notice counts them and `--json` lists them in `suppressed`.
- The run report sent to the organization counts ignored findings per rule, once the service accepts the field.
- `ast-grep-ignore` and the Vale pair keep working.
- The recipes teach `taskless-ignore` first and keep the engine forms after it.
- Delivery shape: **stacked, merging forward**. Together it is past what one review can read, and it splits into layers that are each green: finding the comments, applying them in `check`, then the recipes and the archive.

Every point under "To settle" in #772 is settled. `design.md` records the answers.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-check`: adds the ignore comment, its reporting, and what it cannot suppress.
- `cli-agent`: the recipes that say how to suppress a finding lead with it.

## Impact

- New `packages/cli/src/rules/ignore-comments.ts`, `comment-syntax.ts` and `apply-ignores.ts`; `scan-project.ts`, so `check` and `report` agree; `commands/check.ts`, `schemas/check.ts`, `report/findings.ts`, `rules/run-report.ts`; the `check`, `create-sg-rule`, `create-vale-rule`, `ci` and `hooks` recipes; the README; tests.
- The service: `POST /cli/api/v2/runs` accepts a `suppressed` count before the CLI sends one.
- `patch`: an addition before 1.0.
