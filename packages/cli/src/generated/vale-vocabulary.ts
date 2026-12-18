/**
 * The Vale rule vocabulary, derived from the vendored binary.
 *
 * GENERATED FILE — DO NOT EDIT. Run `pnpm generate:vale-schema` in
 * `packages/cli` to reproduce it. The generator is
 * `scripts/generate-vale-schema.ts`, and its header explains what each value
 * below was measured with and what it is worth.
 *
 * Derived against Vale 3.32.0. Every value here is the recorded answer
 * of that binary to a rule the generator wrote and ran; nothing is transcribed
 * from documentation. Where the binary and the documentation disagree, the
 * disagreement is in `vale-vocabulary-report.md` rather than dropped.
 *
 * `src/schemas/vale-rule.ts` turns these into the zod schema `validate` runs.
 */

/** The binary this vocabulary was derived from. */
export const VALE_VOCABULARY_VERSION = "3.32.0";

/**
 * Vale's check types, self-enumerated: an unknown `extends` makes the binary
 * name the whole set, so this is discovered rather than proposed.
 */
export const VALE_CHECK_TYPES = [
  "capitalization",
  "conditional",
  "consistency",
  "existence",
  "metric",
  "occurrence",
  "readability",
  "repetition",
  "script",
  "sequence",
  "spelling",
  "substitution",
] as const;

/**
 * Vale's severities, self-enumerated the same way, and left in the binary's
 * own order because that order is severity. The value is case-sensitive.
 */
export const VALE_LEVELS = ["suggestion", "warning", "error"] as const;

/**
 * The checks that accept any key at all and ignore what they do not know.
 *
 * Measured by offering each check a sentinel key no check has.
 */
export const VALE_PERMISSIVE_CHECKS = ["consistency", "spelling"] as const;

/**
 * The fields every strict check accepts, as the intersection of their measured
 * tables rather than as a declared list.
 *
 * Note what the intersection excludes: `vocab` is per-check, because several
 * checks reject it.
 */
export const VALE_COMMON_FIELDS = [
  "action",
  "description",
  "extends",
  "level",
  "limit",
  "link",
  "message",
  "name",
  "params",
  "scope",
  "tests",
] as const;

/**
 * The keys Vale reads literally, before the case-insensitive field decode.
 *
 * Not probed and not discovered. Every base rule the generator runs carries
 * all three, so they are members of every check by construction. They are
 * emitted so that the schema's header stage and this generator read one copy
 * of the fact rather than two hand-typed ones. It is the fact that decides
 * which spellings survive canonicalisation, so a drift between two copies
 * would change validation without changing either list visibly.
 */
export const VALE_HEADER_FIELDS = ["extends", "level", "message"] as const;

/**
 * The keys Vale reads off the raw mapping, before the case-insensitive decode.
 *
 * Measured per key as a two-run differential: the lowercase spelling runs
 * clean, and the capitalised one either runs clean too or draws an `E201`.
 * The set is wider than the three header keys, which is the reason it is
 * derived instead of written down: `scope` and `name` are read literally as
 * well, so `Scope: fenced` fails the run where `Tokens:` is simply decoded.
 *
 * A consumer must not lowercase these. Doing so turns a rule Vale refuses to
 * load into one that validates clean, and for `scope` it also routes the value
 * past the only grammar check it ever gets.
 */
export const VALE_LITERAL_KEYS = [
  "extends",
  "level",
  "message",
  "name",
  "params",
  "scope",
  "tests",
] as const;

/**
 * Each strict check's own fields — its measured table minus the common ones.
 *
 * Membership only: `E201` names the key you got wrong and never the ones you
 * could have used, so every name here was proposed by the generator's candidate
 * list and confirmed. A real field nobody proposed is absent.
 */
export const VALE_CHECK_FIELDS = {
  capitalization: [
    "exceptions",
    "indicators",
    "match",
    "prefix",
    "style",
    "threshold",
    "vocab",
  ],
  conditional: ["exceptions", "first", "ignorecase", "in", "second", "vocab"],
  existence: [
    "append",
    "exceptions",
    "ignorecase",
    "nonword",
    "raw",
    "tokens",
    "vocab",
  ],
  metric: ["condition", "exceptions", "formula", "max", "min"],
  occurrence: ["ignorecase", "max", "min", "token"],
  readability: ["grade", "metrics"],
  repetition: ["alpha", "exceptions", "ignorecase", "max", "tokens", "vocab"],
  script: ["script", "setup", "timeout"],
  sequence: ["exceptions", "ignorecase", "tokens"],
  substitution: [
    "capitalize",
    "exceptions",
    "ignorecase",
    "nonword",
    "pos",
    "swap",
    "vocab",
  ],
} as const;

/**
 * The fields each check fails to load without, as the binary names them.
 *
 * A check needs one key from EVERY group. The keys are looked up on the raw
 * mapping, before the case-insensitive decode, so `Tokens:` does not satisfy
 * `tokens`, and a value that is empty does not count as set. A check that is
 * absent requires nothing.
 */
export const VALE_REQUIRED_FIELDS: Readonly<
  Record<string, readonly (readonly string[])[]>
> = {
  capitalization: [["match"]],
  conditional: [["first"], ["second"]],
  consistency: [["either", "options"]],
  existence: [["tokens", "raw"]],
  metric: [["formula"]],
  occurrence: [["token"], ["max", "min"]],
  readability: [["metrics"], ["grade"]],
  repetition: [["tokens"]],
  script: [["script"]],
  sequence: [["tokens"]],
  substitution: [["swap"]],
};

/**
 * The `scope` operands measured firing on a fixture carrying their construct.
 *
 * `scope` has no oracle — an unknown scope is silent, and so is a valid scope
 * with no construct to match — so an operand is here only if a rule using it
 * flagged a fixture that a reach probe independently confirmed was linted.
 */
export const VALE_SCOPE_OPERANDS = [
  "alt",
  "blockquote",
  "code",
  "comment",
  "comment.block",
  "comment.doc",
  "comment.line",
  "emphasis",
  "figure.caption",
  "frontmatter",
  "heading",
  "heading.h1",
  "heading.h2",
  "heading.h3",
  "heading.h4",
  "heading.h5",
  "heading.h6",
  "link",
  "list",
  "meta",
  "paragraph",
  "raw",
  "sentence",
  "strong",
  "summary",
  "table",
  "table.caption",
  "table.cell",
  "table.header",
  "text",
] as const;

/**
 * Operands that exist only beside `raw`: what a block as written holds.
 *
 * `raw & url` reads each address a page writes. `url` on its own matches
 * nothing, so a consumer must check that `raw` is in the same chain.
 */
export const VALE_RAW_SCOPE_OPERANDS = [
  "delimiter",
  "delimiter.double",
  "delimiter.single",
  "delimiter.triple",
  "emphasis.intraword",
  "footnote",
  "footnote.definition",
  "footnote.reference",
  "html",
  "info",
  "label",
  "link.autolink",
  "link.collapsed",
  "link.collapsed.defined",
  "link.collapsed.undefined",
  "link.definition",
  "link.definition.duplicate",
  "link.definition.unused",
  "link.definition.used",
  "link.full",
  "link.full.defined",
  "link.full.undefined",
  "link.inline",
  "link.shortcut",
  "link.shortcut.defined",
  "link.shortcut.undefined",
  "math",
  "strong.intraword",
  "url",
  "url.bare",
] as const;

/**
 * Scope families whose tail is author-supplied and cannot be enumerated.
 *
 * `frontmatter.title` names a key in the document's own front matter;
 * `text.class.callout` names an HTML class. Rejecting an unfamiliar tail would
 * be the too-strict failure against a value the binary honors.
 */
export const VALE_SCOPE_PREFIXES = [
  "doc(",
  "frontmatter.",
  "meta.class.",
  "text.class.",
] as const;

/**
 * Where Vale 3.32.0 and its documentation disagree.
 *
 * Carried in the artifact rather than only in the report, so that a consumer
 * can render them and a reviewer cannot miss them in a diff.
 */
export const VALE_DIVERGENCES = [
  {
    subject: "scope: frontmatter",
    finding: "This operand fired and Vale 3.32.0 documents it nowhere.",
    consequence:
      "It is included in the vocabulary. It is also the standing counterexample to trusting the candidate list: a real operand nobody proposes is simply absent, and the schema then rejects a rule the binary honors.",
  },
  {
    subject: "scope: frontmatter.title",
    finding: "This operand fired and Vale 3.32.0 documents it nowhere.",
    consequence:
      "It is included in the vocabulary. It is also the standing counterexample to trusting the candidate list: a real operand nobody proposes is simply absent, and the schema then rejects a rule the binary honors.",
  },
  {
    subject: "extends: consistency",
    finding:
      "This check accepted 'taskless_generator_sentinel', a key no check has. It does not validate its keys at all.",
    consequence:
      "The schema is permissive here. Being strict would reject rules the binary runs, to catch a typo that costs nothing but a field quietly ignored — the too-strict direction, which is the worse failure.",
  },
  {
    subject: "extends: spelling",
    finding:
      "This check accepted 'taskless_generator_sentinel', a key no check has. It does not validate its keys at all.",
    consequence:
      "The schema is permissive here. Being strict would reject rules the binary runs, to catch a typo that costs nothing but a field quietly ignored — the too-strict direction, which is the worse failure.",
  },
  {
    subject: "field probes: membership inferred from a type complaint",
    finding:
      "22 probes drew an E201 that was not an invalid-key list: capitalization.action: expected a map, got 'bool'; capitalization.scope: 'true' is not a scope; conditional.action: expected a map, got 'bool'; conditional.in: no View defines a scope named '1'; conditional.scope: 'true' is not a scope; existence.action: expected a map, got 'bool'; existence.scope: 'true' is not a scope; metric.action: expected a map, got 'bool'; metric.max: probe.probe: invalid expression \"> 1\": Parse Error: expected statement, found '>'\n\tat expression:1:1; metric.scope: 'true' is not a scope; occurrence.action: expected a map, got 'bool'; occurrence.scope: 'true' is not a scope; readability.action: expected a map, got 'bool'; readability.scope: 'true' is not a scope; repetition.action: expected a map, got 'bool'; repetition.scope: 'true' is not a scope; script.action: expected a map, got 'bool'; script.scope: 'true' is not a scope; sequence.action: expected a map, got 'bool'; sequence.scope: 'true' is not a scope; substitution.action: expected a map, got 'bool'; substitution.scope: 'true' is not a scope.",
    consequence:
      "Each is recorded as a member: Vale recognized the key and objected to the probe's arbitrary value instead, which is membership evidence. They are listed so the inference is auditable rather than assumed.",
  },
] as const;
