---
"@taskless/cli": patch
---

`taskless check` no longer prints "Vale did not check N file(s)" for `.xml` and `.dita` files that no Vale rule covers. The notice now names only files a rule's `.vale.ini` matchers reach, so a project whose rules target `*.{js,ts}` is not told about its XML.
