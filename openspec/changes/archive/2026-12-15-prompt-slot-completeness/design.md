## Context

A host fills slots by name and excludes sections by name. The gap was coverage, not the mechanism, and nothing in the CLI could see it.

## Decisions

**The check empties the slots; it does not list the passages.** A list is what the last round had. Rendering with every slot empty asks the recipe itself what a host cannot reach, so a later edit is covered without anyone remembering the list.

**Two renderings, because excluding every on-demand section proves little.** Most of the listed passages sit in an on-demand section, so a test that excludes them all passes over them. The second rendering excludes only the sections that are local from end to end, pinned by name. Everything else must come clean through its slots. A pinned section that no longer needs excluding fails too, so the list cannot grow stale.

**The markers are broad and the exemptions exact.** Any mention of the user counts, not only "ask the user", since a recipe has many ways to say it. The few matches that are right for every host (an example sentence about "login") are exempted as phrases, and a phrase that leaves the recipe fails the test.

**Slots nest rather than `case-sources` shrinking.** `case-sources` is a published name whose extent a host relies on. Cutting the linters bullet out of it would leave a host that replaces it with a bullet it thought it had removed.

**The shared passage is three variables, with the markers in the recipes.** Markers inside a variable's value would leak into the `defaults` of `getRawInstructions`, and the load-time check reads only recipe files.

**Three slots for the `detect` spelling mistake.** It appears as a paragraph, a table row and a subsection. One name over three places would print a string in all three. Each is removed with `""`.

## Risks

- A marker in the middle of a table breaks the table in a viewer of the recipe source. Every rendering removes it.
