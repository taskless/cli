---
"@taskless/cli": patch
---

`taskless agent ok` says what changed when a newer CLI is available: breaking changes first, then a few others, with a link to the full notes. `taskless check` adds one sentence to its out-of-date notice with the number of breaking changes. The list comes from the newer version's npm manifest, in a new `tasklessChanges` field, and covers every release you skipped. When it cannot be read, both print what they printed before. `CI` and `NO_UPDATE_NOTIFIER` turn it off along with the rest of the version check.
