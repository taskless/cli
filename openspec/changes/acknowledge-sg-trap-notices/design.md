## Context

`findSgTraps` walks the parsed rule object and returns notice strings. `verifyRule` (`src/rules/verify.ts`) appends them to the schema layer's `notices`, `inspect.ts` carries them to `RuleValidation` and `RuleVerification`, and `commands/verify.ts` prints or serializes them for both `validate` and `verify`. Nothing about a trap is stable except its text, and nothing in a rule can speak to a notice.

`.taskless/rule-metadata/<id>.yml` exists as a path, but `agent rule-meta` documents that no sidecar has ever been written and `rule meta` always exits with `RULE_META_UNAVAILABLE`. ast-grep's rule schema has a top-level `metadata` field (`"type": "object", "additionalProperties": true`, "Additional metadata for the rule"), which ast-grep parses and otherwise ignores.

## Goals / Non-Goals

**Goals:**

- An author can silence one trap notice on one rule, in the rule, durably.
- Acknowledging one trap does not hide another on the same rule.
- An agent reading `--json` can tell a notice was acknowledged rather than never raised.

**Non-Goals:**

- Narrowing any trap's heuristic.
- Per-relation acknowledgement (see D2).
- Acknowledging anything other than the five ast-grep trap notices, such as the `language:` spelling or `files:` scope notices, which already have a fix in the rule.

## Decisions

### D1. The acknowledgement lives in the rule file, under `metadata.taskless.acknowledge`

```yaml
id: prisma-updatemany-where
language: TypeScript
metadata:
  taskless:
    acknowledge: [awaited-generic-callee]
rule: ...
```

The issue asks for "whichever `validate` already reads". `validate` reads the rule file and parses it to an object; it reads no sidecar, and the sidecar has no writer. `metadata` is ast-grep's own extension point, so the rule stays valid to ast-grep, passes the vendored schema with no change, and travels with the rule when it is copied, moved or delivered. Namespacing under `taskless` leaves the rest of `metadata` to the author.

Rejected: a YAML comment beside the relation. The `yaml` parser `validate` uses drops comments, so reading one means a second, comment-preserving parse of the file, and a comment is invisible to every tool that round-trips the rule (a formatter, a generator rewriting it).

### D2. Per rule and per id, not per relation

An acknowledgement silences every notice with that id on the rule. A rule with two callee relations, one of which genuinely could see `await fn<T>()`, cannot acknowledge only the other. That case is rare, the remedy for it is to add the `await_expression` branch the notice asks for, and a per-path acknowledgement would key on the dotted path in the notice (`rule.any[1].has`), which shifts whenever a branch is added or reordered and would silently stop matching. The issue's acceptance criteria are per rule.

### D3. One id per notice kind, five in all

| id                       | notice                                                        |
| ------------------------ | ------------------------------------------------------------- |
| `ellipsis-before-comma`  | `$$$` before a `,` (the leading form)                         |
| `comma-before-ellipsis`  | `,` before `$$$` under smart strictness (the trailing form)   |
| `sibling-without-stopby` | `follows` / `precedes` with no `stopBy`                       |
| `descent-without-stopby` | `has` / `inside` with neither `stopBy` nor `field`            |
| `awaited-generic-callee` | callee `regex` under `field: function` with no awaited branch |

The two `$$$` forms get separate ids because they have different remedies, and the existing design already reports them separately so that fixing one still leaves the other audible. The two `stopBy` traps are separate for the same reason: a sibling stopping at its neighbour and a descent looking one level are different decisions.

Every trap is acknowledgeable. Three already have an in-rule spelling that says "I meant this" (`stopBy: neighbor`, `strictness: ast`), and the recipe says to prefer it; the acknowledgement is the only option for the leading `$$$` form and for the awaited callee.

### D4. `--json` carries `acknowledged`, always present

Each per-rule result gains `acknowledged: [{ id, notice }]`, empty rather than absent, following the same reasoning as `findings`: a key that is sometimes absent gets read as optional. `notice` is the text that would have printed, so an agent sees exactly what was silenced. Human output prints nothing for an acknowledged notice; the point is that it stops repeating.

### D5. A malformed or unknown acknowledgement is a notice

An id that names no trap (a typo, or `missing-stopby` from the issue's sketch) draws a notice listing the known ids. A `metadata.taskless.acknowledge` that is not a list of strings draws one too. Neither fails the rule: like every trap notice, it is something the author decides about. An acknowledgement of a known id that currently fires nothing is not reported; the decision is still recorded, and the trap may come back when the rule changes.

## Risks / Trade-offs

- [An author acknowledges a trap that does apply] → The acknowledgement is visible in the rule and in `--json`'s `acknowledged`, and the recipe tells authors to acknowledge only after checking the code base for the shape.
- [Notice ids become a contract] → They are named in the spec and the recipe; renaming one would un-acknowledge it on every rule, so ids are treated like constraint ids and not renamed.
