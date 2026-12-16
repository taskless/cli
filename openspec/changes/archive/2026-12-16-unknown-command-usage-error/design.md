## Decisions

- **Refuse before dispatch rather than translate citty's error.** citty does not export its error class, and its message names neither the parent command nor the alternatives. The walk `--help` already uses answers the question from the command definitions.
- **`INVALID_INPUT`, not a new code.** The refusal of a misspelled flag uses it, and the remedy is the same: fix the call. `cli_error` carries the command name, which tells the two apart.
- **After the version-pin gate.** The version a project records may have a command this one lacks, and the gate names that version.
