## Context

`taskless-ignore-comment` (#772, decision 2) left a block pair out because it needs rules for nesting and for a missing end. Finding the comments, matching a finding by the line it starts on, and reporting what was ignored are all in place. This change adds the pairing.

## Goals / Non-Goals

**Goals:** ignore a rule over a run of lines, and never hide more than the author asked for.

**Non-Goals:** a region for every rule at once, nesting, and changes to the line and file forms or to the run report.

## Decisions

### 1. An end closes the nearest start above it

Pairing runs down the file, one rule id at a time. An end closes only the ids it names.

**A second start for an id already open replaces the first.** The first then has no end, so it ignores nothing and is reported, and the hint names the line of the second start. The usual cause is a forgotten end. The alternatives are worse:

- _Ignoring the second start_ makes one region from the first start to the end, which hides the lines after the forgotten end.
- _Counting depth_ gives nothing the outer pair alone does not, and one stray start changes what every later end closes.

### 2. The region is the lines between the comments

A comment's own lines count when nothing else is on them, since a rule can match the comment's own text. A line a comment shares with other text is outside the region: the code before a start, or after an end, was not asked for. The author sees that finding reported and can move the comment, which is better than hiding it silently.

A start and an end on one line therefore cover nothing. `taskless-ignore` is the form for one line.

### 3. Markdown: around the block, or indented into the item

Measured on the pinned engines, with the findings of a Vale rule:

- **A whole table or list:** the pair goes on lines of its own before and after it. An HTML comment directly above a table does not stop it from being one.
- **Some items of a list:** each comment goes on its own line, indented to the text of the item above. It is then part of that item, and the list stays one list. At the margin it would end the list.
- **Some rows of a table:** no line can go between rows, so each comment goes at the end of a cell: the start in the row above, and the end in the row below or on its own line after the table. By decision 2 those rows stay reported.

No Markdown rule is needed in the code. All three follow from decision 2.

### 4. JSX: the pair is lines, not a tree

`{/* taskless-ignore-start: <id> */}` and its end each go on a line of their own, wherever a JSX child may go. The braces do not count as other text, as for the line form. The two can sit at different depths, and a `//` start in the code can be closed by a `{/* */}` end, since only lines matter. `//` between elements is text, not a comment, and is not read. An end written that way leaves its start with none, so nothing is hidden.

### 5. Hints

- **A half pair is always reported** when its rule exists, whether or not the rule ran: it does nothing in any run. This includes a file no parser reads, where the other hints stay quiet because the text may not be a comment. An author there would otherwise not learn why the finding is still reported.
- **A pair that ignored nothing** follows the rules of the line form: only when its rule ran, and never for a runtime rule in a scoped run. It is reported once, on its start.
- **An id no rule has** is reported on the start, and on an end only when it closes nothing.

### 6. Both halves have to be found

A missed half makes the other look unpaired, or makes a region longer. Three gaps in the finder that did not matter for one comment matter here:

- A bare `ast-grep-ignore` can hide one half from the scan, so a file with a region is read by line too when it has one, with or without a finding.
- The line reader took one comment per line. It now takes each, so the end of one region and the start of the next can share a line.
- Overlapping paths report a comment twice. A start seen twice would read as one with no end, so a repeat is dropped.

## Risks / Trade-offs

- [An author expects the start's own line to be covered] → The finding stays reported, and the recipe says which lines count.
- [Code moved or merged into a region is ignored too] → It is the nature of a region. The notice and `suppressed` show each ignored finding.
