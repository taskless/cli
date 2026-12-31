Put `taskless-ignore: <rule-id>` in a comment, in the file's own comment
syntax, on the line above the finding or at the end of its line:

```ts
// taskless-ignore: no-eval -- the input is a constant
const total = eval(FORMULA);
const count = eval(COUNT); // taskless-ignore: no-eval
```

- **Name the rule.** A comment with no rule id suppresses nothing.
  Several ids go after the colon, separated by commas. The id is the
  finding's `ruleId`.
- **Say why** after `--`. It is optional, and `check --json` repeats it.
- **On its own line** it covers the comments directly below it and the
  first line of code after them, so it can sit above `@ts-expect-error`
  or another tool's directive. A blank line ends it.
- **The line that counts is the one the finding starts on,** which for a
  match over several lines is the first.
- **For a run of lines,** put `taskless-ignore-start: <rule-id>` above
  it and `taskless-ignore-end: <rule-id>` below it, each on its own
  line. A line either shares with other text stays reported. A start
  with no end, or none before the next start, ignores nothing.
- **For a whole file,** write `taskless-ignore-file: <rule-id>` in a
  comment anywhere in it.
- **In JSX,** use `{/* taskless-ignore: <rule-id> */}`.
- **In Markdown,** use `<!-- taskless-ignore: <rule-id> -->`. At the end
  of the line it is safe in a list item or a table cell. On its own
  line in a list, indent it to the item's text. A start and end go
  around a table, not between its rows.

A comment that suppresses nothing is reported as an
`unused-suppression` hint, which never fails a run. Remove the comment,
or move it to where the finding starts.
