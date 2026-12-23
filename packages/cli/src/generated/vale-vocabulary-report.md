# Vale 3.33.1 vocabulary: divergence report

GENERATED FILE — DO NOT EDIT. Produced by `pnpm generate:vale-schema`
alongside `vale-vocabulary.ts`.

Every value in the vocabulary is the recorded answer of the vendored Vale
3.33.1 binary. This file is what the binary said that its own
documentation does not, in both directions. A generator that dropped these
would be quietly deciding which of the two to believe.

## What was derived, and what was seeded

| Vocabulary       | Oracle                               | Discovers?               |
| ---------------- | ------------------------------------ | ------------------------ |
| Check types (12) | `'extends' key must be one of [...]` | yes                      |
| Levels (3)       | `'level' must be one of [...]`       | yes                      |
| Required fields  | `'<check>' needs '<name>'`           | yes                      |
| Per-check fields | `has invalid keys: '<name>'`         | **no — membership only** |
| Scope operands   | none; an unknown scope is silent     | **no — fixture probe**   |

The bottom two rows are verified, not discovered. `E201` names the key you got
wrong and never the ones you could have used, and an unknown scope produces no
error at all. A real field or operand that the generator's candidate list does
not propose is simply absent from the vocabulary, and the schema then rejects a
rule the binary accepts — the too-strict direction, which the design ranks as
the worse failure.

## Divergences

### `scope: frontmatter`

This operand fired and Vale 3.33.1 documents it nowhere.

**Consequence.** It is included in the vocabulary. It is also the standing counterexample to trusting the candidate list: a real operand nobody proposes is simply absent, and the schema then rejects a rule the binary honors.

### `scope: frontmatter.title`

This operand fired and Vale 3.33.1 documents it nowhere.

**Consequence.** It is included in the vocabulary. It is also the standing counterexample to trusting the candidate list: a real operand nobody proposes is simply absent, and the schema then rejects a rule the binary honors.

### `extends: consistency`

This check accepted 'taskless_generator_sentinel', a key no check has. It does not validate its keys at all.

**Consequence.** The schema is permissive here. Being strict would reject rules the binary runs, to catch a typo that costs nothing but a field quietly ignored — the too-strict direction, which is the worse failure.

### `extends: spelling`

This check accepted 'taskless_generator_sentinel', a key no check has. It does not validate its keys at all.

**Consequence.** The schema is permissive here. Being strict would reject rules the binary runs, to catch a typo that costs nothing but a field quietly ignored — the too-strict direction, which is the worse failure.

### `field probes: membership inferred from a type complaint`

22 probes drew an E201 that was not an invalid-key list: capitalization.action: expected a map, got 'bool'; capitalization.scope: 'true' is not a scope; conditional.action: expected a map, got 'bool'; conditional.in: no View defines a scope named '1'; conditional.scope: 'true' is not a scope; existence.action: expected a map, got 'bool'; existence.scope: 'true' is not a scope; metric.action: expected a map, got 'bool'; metric.max: probe.probe: invalid expression "> 1": Parse Error: expected statement, found '>'
at expression:1:1; metric.scope: 'true' is not a scope; occurrence.action: expected a map, got 'bool'; occurrence.scope: 'true' is not a scope; readability.action: expected a map, got 'bool'; readability.scope: 'true' is not a scope; repetition.action: expected a map, got 'bool'; repetition.scope: 'true' is not a scope; script.action: expected a map, got 'bool'; script.scope: 'true' is not a scope; sequence.action: expected a map, got 'bool'; sequence.scope: 'true' is not a scope; substitution.action: expected a map, got 'bool'; substitution.scope: 'true' is not a scope.

**Consequence.** Each is recorded as a member: Vale recognized the key and objected to the probe's arbitrary value instead, which is membership evidence. They are listed so the inference is auditable rather than assumed.

## Every scope probed

| Operand                           | Fixture | Documented | Verdict |
| --------------------------------- | ------- | ---------- | ------- |
| `text`                            | `.md`   | yes        | fires   |
| `code`                            | `.md`   | yes        | fires   |
| `raw`                             | `.md`   | yes        | fires   |
| `heading`                         | `.md`   | yes        | fires   |
| `heading.h1`                      | `.md`   | yes        | fires   |
| `heading.h2`                      | `.md`   | yes        | fires   |
| `heading.h3`                      | `.md`   | yes        | fires   |
| `heading.h4`                      | `.md`   | yes        | fires   |
| `heading.h5`                      | `.md`   | yes        | fires   |
| `heading.h6`                      | `.md`   | yes        | fires   |
| `heading.h7`                      | `.md`   | no         | silent  |
| `paragraph`                       | `.md`   | yes        | fires   |
| `sentence`                        | `.md`   | yes        | fires   |
| `list`                            | `.md`   | yes        | fires   |
| `blockquote`                      | `.md`   | yes        | fires   |
| `link`                            | `.md`   | yes        | fires   |
| `alt`                             | `.md`   | yes        | fires   |
| `summary`                         | `.md`   | yes        | fires   |
| `strong`                          | `.md`   | yes        | fires   |
| `emphasis`                        | `.md`   | yes        | fires   |
| `table`                           | `.md`   | yes        | fires   |
| `table.header`                    | `.md`   | yes        | fires   |
| `table.cell`                      | `.md`   | yes        | fires   |
| `table.caption`                   | `.html` | yes        | fires   |
| `table.row`                       | `.md`   | no         | silent  |
| `figure.caption`                  | `.html` | yes        | fires   |
| `meta`                            | `.md`   | yes        | fires   |
| `meta.class.language`             | `.md`   | yes        | fires   |
| `frontmatter`                     | `.md`   | no         | fires   |
| `frontmatter.title`               | `.md`   | no         | fires   |
| `text.class.foo`                  | `.html` | yes        | fires   |
| `comment`                         | `.js`   | yes        | fires   |
| `comment.line`                    | `.js`   | yes        | fires   |
| `comment.block`                   | `.js`   | yes        | fires   |
| `comment.line`                    | `.ts`   | yes        | fires   |
| `comment.block`                   | `.ts`   | yes        | fires   |
| `comment.doc`                     | `.js`   | yes        | fires   |
| `doc(section)`                    | `.md`   | yes        | fires   |
| `raw & url`                       | `.md`   | yes        | fires   |
| `raw & url.bare`                  | `.md`   | yes        | fires   |
| `raw & html`                      | `.md`   | yes        | fires   |
| `raw & math`                      | `.md`   | yes        | fires   |
| `raw & info`                      | `.md`   | yes        | fires   |
| `raw & label`                     | `.md`   | yes        | fires   |
| `raw & delimiter`                 | `.md`   | yes        | fires   |
| `raw & delimiter.single`          | `.md`   | yes        | fires   |
| `raw & delimiter.double`          | `.md`   | yes        | fires   |
| `raw & delimiter.triple`          | `.md`   | yes        | fires   |
| `raw & footnote`                  | `.md`   | yes        | fires   |
| `raw & footnote.reference`        | `.md`   | yes        | fires   |
| `raw & footnote.definition`       | `.md`   | yes        | fires   |
| `raw & emphasis.intraword`        | `.md`   | yes        | fires   |
| `raw & strong.intraword`          | `.md`   | yes        | fires   |
| `raw & link.inline`               | `.md`   | yes        | fires   |
| `raw & link.autolink`             | `.md`   | yes        | fires   |
| `raw & link.full`                 | `.md`   | yes        | fires   |
| `raw & link.collapsed`            | `.md`   | yes        | fires   |
| `raw & link.shortcut`             | `.md`   | yes        | fires   |
| `raw & link.full.defined`         | `.md`   | yes        | fires   |
| `raw & link.collapsed.defined`    | `.md`   | yes        | fires   |
| `raw & link.shortcut.defined`     | `.md`   | yes        | fires   |
| `raw & link.full.undefined`       | `.md`   | yes        | fires   |
| `raw & link.collapsed.undefined`  | `.md`   | yes        | fires   |
| `raw & link.shortcut.undefined`   | `.md`   | yes        | fires   |
| `raw & link.definition`           | `.md`   | yes        | fires   |
| `raw & link.definition.used`      | `.md`   | yes        | fires   |
| `raw & link.definition.unused`    | `.md`   | yes        | fires   |
| `raw & link.definition.duplicate` | `.md`   | yes        | fires   |
| `raw & banana`                    | `.md`   | no         | silent  |
| `fenced`                          | `.md`   | no         | silent  |
| `banana`                          | `.md`   | no         | silent  |
