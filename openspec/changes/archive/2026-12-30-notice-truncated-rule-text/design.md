## Context

Measured on the bundled Vale 3.32.0: `message: Avoid #hashtags` reports `Avoid`, and `description: See #style` reports `See`. Vale rules are truncated the same way ast-grep rules are, so both engines get the notice. `description` is the field Taskless reports as a Vale finding's note.

## Decisions

- **A notice, not an error.** A trailing comment is legal YAML, and the file does not say whether the author meant one.
- **Read the source after the value, not the parser's `comment`.** The check asks whether a `#` follows the plain scalar on its own line. That is the only comment that can have been message text.
- **No acknowledgement id.** Quoting the value silences the notice, and a deliberate comment can stay after the closing quote.
