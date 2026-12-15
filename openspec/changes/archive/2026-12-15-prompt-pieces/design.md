## Decisions

**Nested objects, not paths, for `pieces`.** A host that changes several pieces writes the shape once, and a name only has to be unique among its siblings. The cost is that moving a passage to another section changes its address. `test/prompt-pieces.test.ts` pins every address, so that is a deliberate edit.

**A path string for `getPiece`.** It takes one piece, where an object would be all punctuation.

**Pieces are applied to rendered text.** A host's text is never read as a template. `raw` serves the opposite need: the host gets the template and renders it.

**Includes become slots when a recipe loads.** Everything past loading sees one kind of marker, and an included passage is addressable without further rules.

**Undetected linters are dropped as pieces.** The scan removes `linterRuff` and its siblings the same way a host would, so `route.md` shows every paragraph it can print. A host's own text for one wins over the scan.

**Kebab-case stays where a person types it.** Topic names, `--section=reading-kinds` and `(#reading-kinds)` are CLI arguments and markdown anchors. The piece name is derived from the same heading.

**Computed passages stay in TypeScript.** The review windows, host tools and environment status of `onboard` and `ok` are chosen by measurements, and neither topic is exported.

## Risks

A host loses the alternative wording `mechanics: false` supplied. It writes its own for the pieces it replaces, because the package cannot know what evidence that host has.
