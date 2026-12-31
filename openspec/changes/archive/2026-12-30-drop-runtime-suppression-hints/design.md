## Context

Measured on the bundled ast-grep: the hint appears in `--json=stream` with its own message, and it also makes `--files-with-matches` list the file, with nothing to say why.

## Decisions

- **`anchor`: drop by id and message.** This is the test `taskless report` already uses. The id alone would drop a user's rule of the same name.
- **`broad`: pass `--filter` for the one capture rule.** A path carries no message to test. ast-grep emits no hints when `--filter` is given, and the vendor contract test pins that. Switching to `--json=stream` would stream each matched file's whole text to learn its path.
