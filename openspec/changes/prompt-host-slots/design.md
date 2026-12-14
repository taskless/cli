## Context

`@taskless/cli/prompts` renders recipes for hosts other than the CLI. Its guarantees: no version in the text with `header: false`, nothing in the graph that reaches the CLI runtime, and byte-stable output for unchanged options, because a host's prompt cache keys on it.

## Decisions

**Markers in the recipe, not offsets in code.** A slot is declared where its text lives, as two HTML-comment lines, the same mechanism as `<!-- on-demand -->` and Vale's directives. A reviewer editing a step sees that a host may replace it. A table of line ranges or heading anchors in TypeScript would drift from the prose without anyone noticing.

**Applied after rendering.** Markers survive `sprintf` (they contain no `%`), and slots are filled on the rendered text. A host's text is therefore printed as written, with no `%%` escaping, and the function form receives prose rather than template syntax. For the same reason `getRawInstructions` takes no slots.

**Steps keep their numbers.** Renumbering after a removed step would invalidate "go to step 8" and "step 7's `validate`", which the recipes use. Instead a slot over a numbered item keeps the item's marker: the host writes the step body, and removal leaves a gap in the numbering, which keeps every cross-reference correct. Only numbered items get this treatment; a slot over a bulleted list (`preconditions`) is the whole list.

**The function form round-trips.** The function receives the passage without its step marker or indentation, and its result is re-indented the same way, so `(text) => text` reproduces the recipe byte for byte. Tested for every slot of every exported topic.

**Names are contract, and unknown names throw.** Slot names are pinned in a test, like topic names. Section names are heading slugs, which already address `agent --section`, so they change only when a heading is reworded, and a host that passes a stale name gets an error listing the current ones.

**Sections drop links, not just text.** A link to a section left out would point at nothing. It is reduced to its label, which differs from `agent`'s outline (which names the section to fetch): a host has no command to fetch with.

## Risks

- A recipe edit that moves text across a slot boundary changes what a host replaces without changing the slot's name. The listing (`listPromptSlots`) shows each slot's current text, and a host can snapshot it in its own tests.
