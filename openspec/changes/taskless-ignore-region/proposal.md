## Why

`taskless-ignore: <rule-id>` covers one line and `taskless-ignore-file: <rule-id>` covers a file. Ignoring a rule across a generated table or a run of similar lines takes a comment per line, or turns the rule off for the whole file. Vale has its own pair for a long passage; ast-grep and runtime rules have nothing (#796).

## What Changes

- `check` honors a pair of comments for ast-grep, Vale and runtime rules alike:

  ```ts
  // taskless-ignore-start: no-eval -- generated table
  ...
  // taskless-ignore-end: no-eval
  ```

- Both comments need a rule id and take several. A reason goes after `--` on the start.
- Regions are tracked per rule id, so regions of different rules may overlap.
- A start with no end ignores nothing. It is reported as an `unused-suppression` hint, as are an end with no start and a pair that ignored nothing.
- Ignored findings appear where they do today: the notice, `suppressed` in `check --json`, and the count in the run report. No output or report changes shape.
- `taskless-ignore` and `taskless-ignore-file` do not change.
- Delivery shape: **single PR**. The change extends one module and its recipes, and fits one review.

`design.md` settles the three points #796 left open: a second start for an open id, Markdown, and JSX.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-check`: adds the region form, and the hints for one that does nothing.
- `cli-agent`: the recipes document it.

## Impact

- New `packages/cli/src/rules/ignore-regions.ts`; `ignore-comments.ts` and `apply-ignores.ts`; the shared `ignoreComment` recipe piece, `create-vale-rule` and `check`; the README; tests.
- `patch`: an addition before 1.0.
