Put an `ast-grep-ignore` comment, in the file's own comment syntax, on
the line above the line the finding starts on, or at the end of that
line:

```ts
// ast-grep-ignore: no-eval
const total = eval(formula);
const count = eval(formula); // ast-grep-ignore: no-eval
```

- **Name the rule.** Several ids go after the colon, separated by
  commas. With no id, the comment silences every ast-grep rule there,
  including rules written later.
- **The directive comes first in the comment.** Give the reason after
  the id (`// ast-grep-ignore: no-eval -- trusted input`) or in a
  comment above the directive. A comment or a blank line between the
  directive and the code stops it working.
- **A multi-line match** is reported on its first line, so the comment
  goes there and not beside the inner line that looks wrong.
- **The first line of a file, followed by a blank line,** covers the
  whole file.
- **In JSX, put it at the end of the line the element opens on:**
  `<b>text</b> {/* ast-grep-ignore: no-b */}`. A JSX comment on the line
  above does nothing.
- **Markdown has no form of it,** and neither does a file format
  without comments.

A comment that suppresses nothing is reported as an
`unused-suppression` hint, which never fails a run. Remove the comment,
or move it to where the finding starts.
