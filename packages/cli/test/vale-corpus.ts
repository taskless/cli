/**
 * The corpus that makes `src/schemas/vale-rule.ts` true.
 *
 * The schema's vocabulary is derived from the vendored binary by
 * `scripts/generate-vale-schema.ts` — Vale publishes no JSON Schema, and the
 * machine-readable field knowledge sits behind its paid hosted MCP, so the only
 * thing left to ask is the binary. Every entry below is a minimal rule plus a
 * document the rule must flag, run through **both** the vendored binary and the
 * schema in `vale-schema-contract.test.ts`, asserting the two agree.
 *
 * A derivation needs this table for a different reason than a transcription
 * did, and needs it just as much. A transcription could be wrong because
 * someone mistyped; a derivation can be wrong because the generator asked the
 * wrong question — a membership probe that misreads a crash as an acceptance,
 * a scope fixture that never carried the construct it claimed to test. The
 * generator cannot catch either, because both are errors in its own method.
 * This table can, because it asks the binary a different question: not "is this
 * a legal key" but "does this whole rule do what a rule is for".
 *
 * ## Why a verdict is not an exit code
 *
 * Vale does not report "this is not a scope". An unrecognized `scope` parses
 * clean and produces a rule that matches nothing — from outside, identical to a
 * valid rule whose pattern did not fire. So there are **three** outcomes, not
 * two:
 *
 * | Verdict      | What the binary did                                     |
 * | ------------ | ------------------------------------------------------- |
 * | `accepted`   | the rule fired on its control                           |
 * | `ignored`    | exit 0, no finding — the construct was silently dropped |
 * | `rejected`   | the run failed (`E201` or a key/value error)            |
 *
 * `ignored` is the verdict the whole change exists for, and it is the one that
 * can be produced accidentally. A control document with no table makes a
 * `scope: table.cell` entry read `ignored` when the scope is perfectly valid —
 * an entry that "passes" while asserting nothing. Two guards, both in the test:
 *
 * 1. **Reach.** A `scope: raw` existence rule over `simply` must fire on every
 *    control, which is why every control document below contains that word. It
 *    proves the document reached Vale at all — right extension, parseable
 *    format, matched glob — independently of the construct under test.
 * 2. **Attribution.** Every `ignored` entry carries a `proof`: the same rule
 *    with the construct replaced by a known-valid one, which must fire on the
 *    same control. Only then is "did not fire" attributable to the construct
 *    rather than to the fixture.
 *
 * Guard 1 is not theoretical. `figure.caption` first measured `ignored`,
 * because Vale drops everything inside a `<figure>` element — so did a
 * `scope: text` control over the same document. Without the reach guard the
 * operand would have been dropped from the schema as one Vale ignores, and
 * every rule using it would then have failed `validate`.
 *
 * ## Keep it a table
 *
 * A Vale upgrade should be a re-run, not a re-authoring, and a gap in coverage
 * should be visible as a missing row rather than as an absent test nobody
 * notices. Add rows; do not add per-case tests.
 */

/** What the vendored binary was measured doing with the construct. */
export type ValeVerdict = "accepted" | "ignored" | "rejected";

export interface ValeCorpusEntry {
  /** Stable identifier, printed by a failing differential. */
  name: string;
  /** The construct under test, in the failure message's words. */
  construct: string;
  /** The complete style file. */
  rule: string;
  /** The document the rule must flag when the construct is valid. */
  control: string;
  /** Extension of the control document; decides which parser Vale runs. */
  ext?: string;
  /**
   * Required for `ignored`: the same rule with the construct replaced by a
   * known-valid one. It must fire, or "did not fire" proves nothing.
   */
  proof?: string;
  /** The measured verdict. */
  expected: ValeVerdict;
  /**
   * A deliberate disagreement with the binary, and why. The differential
   * asserts the *disagreement* for these rows rather than agreement, so an
   * exception is a row you can count rather than a silent carve-out.
   */
  divergence?: string;
}

// --- Rule builders -----------------------------------------------------------
// Small enough that the table below stays readable, mechanical enough that a
// row still says exactly what it tests.

const existence = (extra = "", token = "simply"): string =>
  `extends: existence\nmessage: "x %s"\nlevel: warning\n${extra}tokens:\n  - ${token}\n`;

/** An existence rule at some scope. The only variable is the scope. */
const scoped = (scope: string): string => existence(`scope: ${scope}\n`);

/** The known-valid variant every `ignored` scope row is attributed against. */
const SCOPE_PROOF = scoped("raw");

// --- Control documents -------------------------------------------------------
// Every one contains `simply`, so the reach guard can be generated rather than
// written per row.

const PROSE = "Just simply do it.\n";
const INLINE_CODE = "Run `simply now` here.\n";
const THREE_PLACES = "Prose simply.\n\n```\nsimply fenced\n```\n";
const MIXED = "Prose simply here and `simply code`.\n";
const HEADINGS = "# Do simply things\n\n## Another simply heading\n";
const TABLE = "| Head |\n| --- |\n| simply |\n";
const FRONTMATTER = "---\ntitle: simply meta\n---\n\nBody text here.\n";
const JS_COMMENTS = "// simply line\n/*\n simply block\n*/\nconst x = 1;\n";

const heading = (level: number): string =>
  `${"#".repeat(level)} Level ${String(level)} simply heading\n`;

/**
 * Two `h2` sections, with `simply` in exactly one of them, so a `doc(...)`
 * that selects the Context section fires and one that selects Decision does
 * not — which is what lets a negation be told from a selection.
 */
const DOC_SECTIONS =
  "Intro.\n\n## Context\n\nWe simply here.\n\n## Decision\n\nWe will decide.\n";

// --- The corpus --------------------------------------------------------------

/**
 * Every check type Vale accepts, each with a control it fires on, plus the
 * rejection of one it does not.
 *
 * The twelfth row is the point of the group: the docs enumerate eleven,
 * folding `readability` into `metric`, and the binary does not.
 */
const CHECK_TYPES: ValeCorpusEntry[] = [
  {
    name: "extends/existence",
    construct: "extends: existence",
    rule: existence(),
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "extends/substitution",
    construct: "extends: substitution",
    rule: 'extends: substitution\nmessage: "x %s %s"\nlevel: warning\nswap:\n  utilize: use\n',
    control: "We utilize it simply.\n",
    expected: "accepted",
  },
  {
    name: "extends/occurrence",
    construct: "extends: occurrence",
    rule: 'extends: occurrence\nmessage: "x"\nlevel: warning\nscope: sentence\ntoken: very\nmax: 1\n',
    control: "It is very very very good, simply put.\n",
    expected: "accepted",
  },
  {
    name: "extends/consistency",
    construct: "extends: consistency",
    rule: 'extends: consistency\nmessage: "x %s"\nlevel: warning\neither:\n  advisor: adviser\n',
    control: "The advisor spoke simply. The adviser left.\n",
    expected: "accepted",
  },
  {
    name: "extends/conditional",
    construct: "extends: conditional",
    rule:
      'extends: conditional\nmessage: "x %s"\nlevel: warning\nscope: text\nignorecase: false\n' +
      "first: '\\b([A-Z]{3,5})\\b'\nsecond: '(?:\\b[A-Z][a-z]+ )+\\(([A-Z]{3,5})\\)'\n",
    control: "The ABC is here simply and nobody defined it.\n",
    expected: "accepted",
  },
  {
    name: "extends/capitalization",
    construct: "extends: capitalization",
    rule: 'extends: capitalization\nmessage: "x %s"\nlevel: warning\nscope: heading\nmatch: $title\nstyle: AP\n',
    control: "# this is a simply heading of things\n",
    expected: "accepted",
  },
  {
    name: "extends/metric",
    construct: "extends: metric",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: |\n  (characters / words)\ncondition: "> 1"\n',
    control: "Antidisestablishmentarianism prevails simply everywhere.\n",
    expected: "accepted",
  },
  {
    name: "extends/spelling",
    construct: "extends: spelling",
    rule: 'extends: spelling\nmessage: "x %s"\nlevel: warning\n',
    control: "This is definately speled simply wrongly.\n",
    expected: "accepted",
  },
  {
    name: "extends/readability",
    construct: "extends: readability",
    rule: 'extends: readability\nmessage: "x %s"\nlevel: warning\nmetrics:\n  - Gunning Fog\ngrade: 1\n',
    control:
      "The multifaceted epistemological ramifications of antidisestablishmentarianism, " +
      "notwithstanding their considerable complexity, remain fundamentally incomprehensible " +
      "to the uninitiated observer who lacks the requisite philosophical grounding. This is " +
      "simply not an accessible document by any conventional measurement.\n",
    expected: "accepted",
  },
  {
    name: "extends/script",
    construct: "extends: script",
    rule:
      'extends: script\nmessage: "x"\nlevel: warning\nscript: |\n' +
      '  text := import("text")\n  matches := []\n  for i, line in text.split(scope, "\\n") {\n' +
      '    idx := text.index(line, "badword")\n    if idx > -1 {\n' +
      "      matches = append(matches, {begin: idx, end: idx + 7})\n    }\n  }\n",
    control: "This has a badword in it, simply put.\n",
    expected: "accepted",
  },
  {
    name: "extends/sequence",
    construct: "extends: sequence",
    rule: 'extends: sequence\nmessage: "x"\nlevel: warning\nignorecase: true\ntokens:\n  - pattern: a\n  - tag: NN\n',
    control: "This is a dog and a simply cat.\n",
    expected: "accepted",
  },
  {
    name: "extends/repetition",
    construct: "extends: repetition",
    rule: "extends: repetition\nmessage: \"x '%s'\"\nlevel: warning\nalpha: true\ntokens:\n  - '[^\\s]+'\n",
    control: "This is is a simply test.\n",
    expected: "accepted",
  },
  {
    name: "extends/unknown",
    construct: "extends: nonsense",
    rule: 'extends: nonsense\nmessage: "x"\nlevel: warning\ntokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "extends/wrong-case",
    construct: "extends: Existence",
    rule: 'extends: Existence\nmessage: "x"\nlevel: warning\ntokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
];

/** Every `scope` operand the schema enumerates, each on a control it reaches. */
const SCOPES: ValeCorpusEntry[] = [
  { name: "scope/text", scope: "text", control: PROSE },
  { name: "scope/code", scope: "code", control: INLINE_CODE },
  { name: "scope/raw", scope: "raw", control: THREE_PLACES },
  { name: "scope/heading", scope: "heading", control: HEADINGS },
  { name: "scope/heading.h1", scope: "heading.h1", control: heading(1) },
  { name: "scope/heading.h2", scope: "heading.h2", control: heading(2) },
  { name: "scope/heading.h3", scope: "heading.h3", control: heading(3) },
  { name: "scope/heading.h4", scope: "heading.h4", control: heading(4) },
  { name: "scope/heading.h5", scope: "heading.h5", control: heading(5) },
  { name: "scope/heading.h6", scope: "heading.h6", control: heading(6) },
  {
    name: "scope/paragraph",
    scope: "paragraph",
    control: "A simply paragraph here.\n",
  },
  {
    name: "scope/sentence",
    scope: "sentence",
    control: "A simply sentence here.\n",
  },
  { name: "scope/list", scope: "list", control: "- simply one\n- two\n" },
  {
    name: "scope/blockquote",
    scope: "blockquote",
    control: "> A simply quote.\n",
  },
  {
    name: "scope/link",
    scope: "link",
    control: "See [simply link](https://example.com).\n",
  },
  { name: "scope/alt", scope: "alt", control: "![simply alt text](x.png)\n" },
  {
    name: "scope/summary",
    scope: "summary",
    control:
      "<details><summary>simply summary</summary>\n\nbody\n\n</details>\n",
  },
  {
    name: "scope/strong",
    scope: "strong",
    control: "This is **simply bold** text.\n",
  },
  {
    name: "scope/emphasis",
    scope: "emphasis",
    control: "This is *simply italic* text.\n",
  },
  { name: "scope/table", scope: "table", control: TABLE },
  {
    name: "scope/table.header",
    scope: "table.header",
    control: "| simply |\n| --- |\n| body |\n",
  },
  { name: "scope/table.cell", scope: "table.cell", control: TABLE },
  {
    name: "scope/table.caption",
    scope: "table.caption",
    control:
      "<table><caption>simply caption</caption><tr><td>body</td></tr></table>\n",
    ext: "html",
  },
  {
    // Bare, not nested in <figure>: Vale drops everything inside that element,
    // including from `scope: text` and `scope: raw`. See the module comment.
    name: "scope/figure.caption",
    scope: "figure.caption",
    control: "<figcaption>simply caption</figcaption>\n",
    ext: "html",
  },
  { name: "scope/frontmatter", scope: "frontmatter", control: FRONTMATTER },
  {
    name: "scope/frontmatter.<key>",
    scope: "frontmatter.title",
    control: FRONTMATTER,
  },
  {
    name: "scope/text.class.<name>",
    scope: "text.class.foo",
    control: '<html><body><p class="foo">simply here</p></body></html>\n',
    ext: "html",
  },
  { name: "scope/comment", scope: "comment", control: JS_COMMENTS, ext: "js" },
  {
    name: "scope/comment.line",
    scope: "comment.line",
    control: "// simply line\nconst x = 1;\n",
    ext: "js",
  },
  {
    name: "scope/comment.block",
    scope: "comment.block",
    control: "/*\n simply block\n*/\nconst x = 1;\n",
    ext: "js",
  },
  // New in Vale 3.32.0. Only the grammar marks a comment as documentation: the
  // delimiter fallback Vale uses without one finds the comment but never the
  // `doc`, so this row measures nothing unless the pinned grammars are named.
  {
    name: "scope/comment.doc",
    scope: "comment.doc",
    control: "/**\n * simply documented\n */\nfunction f() {}\n",
    ext: "js",
  },
  // The same two operands one tier over. `comment.*` is the only family whose
  // membership depends on which parser the extension routes to, so a row that
  // only ever asks JavaScript is asserting less than it looks like it is —
  // "fires in a source file" and "fires in *this* source file" are different
  // claims, and the schema makes the wider one.
  {
    name: "scope/comment.line-ts",
    scope: "comment.line",
    control: "// simply line\nconst x: number = 1;\n",
    ext: "ts",
  },
  {
    name: "scope/comment.block-ts",
    scope: "comment.block",
    control: "/*\n simply block\n*/\nconst x: number = 1;\n",
    ext: "ts",
  },
  // The operators. `scope` is a grammar, not an enum: a flat enum would reject
  // every one of these, which is worse than the gap the schema closes.
  { name: "scope/negation", scope: "~code", control: MIXED },
  { name: "scope/chain", scope: "text & ~code", control: MIXED },
  // A negated INLINE element, which Vale 3.22.0 gave a second meaning: the
  // rule still runs on the paragraph, and the element's text is blanked out
  // of it. `link`, `strong` and `emphasis` are the operands that changed
  // (`code` too, but inline code was never in prose text to begin with). The
  // grammar accepted every one of these before, so nothing here is new to
  // the schema; the rows exist so the control, which carries prose OUTSIDE
  // the element, keeps proving the rule reaches the paragraph at all.
  // `vale-vendor-contract.test.ts` pins what the negation subtracts.
  {
    name: "scope/negated-link",
    scope: "~link",
    control: "Prose simply here, see [the link](https://example.com).\n",
  },
  {
    name: "scope/negated-strong-and-emphasis",
    scope: "~strong & ~emphasis",
    control: "Prose simply here, **bold** and *italic*.\n",
  },
  // `doc(<selector>)`, new in Vale 3.21.0: elements of the document by CSS
  // selector, where a heading and everything under it is a `section`. Four
  // shapes, because they behave differently and the schema accepts all four:
  // a container on its own is linted as one block; `text &` narrows blocks to
  // those inside the element; `~` is everything outside it; and a selector
  // may carry the grammar's own `&` inside quotes, which the split must leave
  // alone. The standalone LEAF case is in INVALID_SCOPES below — it is the
  // trap.
  { name: "scope/doc-container", scope: "doc(section)", control: HEADINGS },
  { name: "scope/doc-chain", scope: "text & doc(h1)", control: HEADINGS },
  {
    name: "scope/doc-sentence-in-section",
    scope: 'sentence & doc(section:has(> h2:contains("Context")))',
    control: DOC_SECTIONS,
  },
  {
    name: "scope/doc-negation",
    scope: '~doc(section:has(> h2:contains("Decision")))',
    control: DOC_SECTIONS,
  },
  {
    name: "scope/doc-ampersand-inside-selector",
    scope: 'text & doc(section:not([data-x="a & b"]))',
    control: DOC_SECTIONS,
  },
].map(({ name, scope, control, ext }) => ({
  name,
  construct: `scope: ${scope}`,
  rule: scoped(scope),
  control,
  ...(ext === undefined ? {} : { ext }),
  expected: "accepted" as const,
}));

/** The list form, which cannot go through `scoped()`. */
const SCOPE_LISTS: ValeCorpusEntry[] = [
  {
    name: "scope/list-form",
    construct: "scope: [code, text]",
    rule: existence("scope:\n  - code\n  - text\n"),
    control: MIXED,
    expected: "accepted",
  },
  {
    name: "scope/list-form-negated",
    construct: "scope: [~code]",
    rule: existence("scope:\n  - ~code\n"),
    control: MIXED,
    expected: "accepted",
  },
];

/**
 * Scopes the binary silently drops. This is the failure the change exists for:
 * exit 0, no error, a rule that is inert forever.
 *
 * Each carries a `proof` — the same rule at `scope: raw` — so "did not fire" is
 * attributable to the scope and not to the fixture.
 */
const INVALID_SCOPES: ValeCorpusEntry[] = [
  { name: "scope/fenced", scope: "fenced", control: THREE_PLACES },
  { name: "scope/nonsense", scope: "banana", control: PROSE },
  { name: "scope/heading.h7", scope: "heading.h7", control: heading(1) },
  { name: "scope/table.row", scope: "table.row", control: TABLE },
  // A `doc(` with no closing paren is not a selection: Vale reads the whole
  // term as a dotted operand it does not have, and the rule is inert. The
  // schema rejects it for the same reason it rejects `fenced`.
  { name: "scope/doc-unclosed", scope: "doc(h1", control: HEADINGS },
  // The 3.22.0 release note describes inline negation as "`text.raw`,
  // `paragraph.link`, and so on". Measured on that binary, neither dotted
  // spelling is an operand: bare, the rule is inert; negated, it subtracts
  // nothing. The operands that negate an inline element are the bare
  // `link`, `strong`, `emphasis` and `code`, above. The schema keeps
  // rejecting the dotted forms, which is what an author who copied the
  // release note needs to hear.
  {
    name: "scope/text.raw",
    scope: "text.raw",
    control: "Prose simply here.\n\n```\nsimply fenced\n```\n",
  },
  {
    name: "scope/paragraph.link",
    scope: "paragraph.link",
    control: "See [simply link](https://example.com).\n",
  },
].map(({ name, scope, control }) => ({
  name,
  construct: `scope: ${scope}`,
  rule: scoped(scope),
  control,
  proof: SCOPE_PROOF,
  expected: "ignored" as const,
}));

/**
 * `doc(...)` shapes the binary refuses at load, with an `E201` that names the
 * selector. The schema agrees on the one it can see without parsing CSS.
 */
const REJECTED_DOC_SCOPES: ValeCorpusEntry[] = [
  {
    name: "scope/doc-empty",
    construct: "scope: doc()",
    rule: scoped("doc()"),
    control: HEADINGS,
    expected: "rejected",
  },
];

/**
 * Where the schema deliberately disagrees with the binary, each row saying why.
 *
 * `~fenced` does not fail — it fires on everything, because there is no
 * `fenced` to subtract. The binary "accepts" it in the only sense an exit code
 * can express, and what the author gets is a rule whose exclusion was silently
 * deleted. Rejecting it is the whole point of the module, so the row asserts
 * the disagreement rather than hiding it in a skip list.
 */
const DIVERGENCES: ValeCorpusEntry[] = [
  {
    name: "scope/negated-unknown",
    construct: "scope: ~fenced",
    rule: scoped("~fenced"),
    control: MIXED,
    expected: "accepted",
    divergence:
      "A negation over an operand Vale does not know is a no-op: the rule " +
      "fires on everything, having silently lost the exclusion it was written " +
      "for. The schema rejects it.",
  },
  // The `doc(...)` family, new in Vale 3.21.0, added carve-outs in the OTHER
  // direction — the schema accepts, Vale does not honor — and each is the
  // same decision: what is between the parens is a CSS selector, and judging
  // it means parsing CSS against the document's element tree, which the
  // schema does not do and should not buy a dependency to do. Vale reports
  // the bad selector itself, at load, as an E201 that `verify` surfaces.
  //
  // A leaf element on its own was the silent one, inert from 3.21.0 through
  // 3.22.0. Vale 3.23.0 reads the leaf's own text, so the row now agrees with
  // the schema and carries no divergence. It stays, because the recipe used to
  // teach around the old verdict, and a Vale that went back would need the
  // recipe to go back too.
  {
    name: "scope/doc-leaf-standalone",
    construct: "scope: doc(h1)",
    rule: scoped("doc(h1)"),
    control: HEADINGS,
    proof: SCOPE_PROOF,
    expected: "accepted",
  },
  {
    name: "scope/doc-invalid-selector",
    construct: "scope: doc(h2[)",
    rule: scoped("doc(h2[)"),
    control: HEADINGS,
    expected: "rejected",
    divergence:
      "Vale compiles every selector at load and refuses this one with `E201 " +
      "invalid selector in 'doc(...)': expected identifier, found EOF`. The " +
      "schema does not parse CSS, so it passes the term through and `verify` " +
      "reports Vale's own message — the same path a malformed regex in " +
      "`tokens` takes.",
  },
  // `in` on a conditional, also new in 3.21.0, names a View scope the
  // consequent is looked for in. It is a measured member of the check's field
  // table, and every use of it fails at load until a View defines that scope.
  // Views live under `<StylesPath>/config/views/`, a directory the rule
  // layout has no home for, so through this CLI the field cannot be made to
  // work. The schema keeps the vocabulary honest and `verify` reports the E201.
  {
    name: "field/conditional+in",
    construct: "in on a conditional check, with no View to name",
    rule:
      'extends: conditional\nmessage: "x %s"\nlevel: warning\nscope: text\n' +
      "first: '\\b([A-Z]{3,5})\\b'\nsecond: '(?:\\b[A-Z][a-z]+ )+\\(([A-Z]{3,5})\\)'\nin: body\n",
    control: "The ABC is here simply.\n",
    expected: "rejected",
    divergence:
      "Vale rejects the rule at load with `E201 no View defines a scope " +
      "named 'body'`. The schema accepts `in` because the binary measured it " +
      "as a field of `conditional`; whether a View exists is a property of " +
      "the run's config, not of the rule, and this CLI's layout defines none.",
  },
  {
    // Read by `vale test`, announced with it in 3.24.0 and already accepted
    // by 3.22.0. The vocabulary records it, because the binary reads it.
    name: "field/existence+tests",
    construct: "tests",
    rule: existence("tests:\n  - fixture.md\n"),
    control: PROSE,
    expected: "accepted",
    divergence:
      "Vale loads the key and runs the rule. The schema refuses it as " +
      "policy: `verify` judges a Vale rule by its tests/pass and " +
      "tests/fail case directories and never runs `vale test`, so cases written " +
      "here would read as coverage while nothing ran them.",
  },
];

/**
 * Per-check fields: one foreign field per strict check, and the valid fields
 * whose absence from an earlier draft would have blocked real rules.
 *
 * A foreign field is `E201`, and Vale reads one assembled config per run — so
 * this is the defect with the widest blast radius, taking every other Vale
 * rule's findings down with it.
 */
const FIELDS: ValeCorpusEntry[] = [
  // Foreign fields.
  {
    name: "field/existence+swap",
    construct: "swap on an existence check",
    rule: existence("swap:\n  utilize: use\n"),
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "field/substitution+tokens",
    construct: "tokens on a substitution check",
    rule: 'extends: substitution\nmessage: "x %s %s"\nlevel: warning\nswap:\n  utilize: use\ntokens:\n  - simply\n',
    control: "We utilize it simply.\n",
    expected: "rejected",
  },
  {
    name: "field/occurrence+tokens",
    construct: "tokens on an occurrence check",
    rule: 'extends: occurrence\nmessage: "x"\nlevel: warning\nscope: sentence\ntoken: very\nmax: 1\ntokens:\n  - simply\n',
    control: "It is very very very good, simply put.\n",
    expected: "rejected",
  },
  {
    name: "field/capitalization+tokens",
    construct: "tokens on a capitalization check",
    rule: 'extends: capitalization\nmessage: "x %s"\nlevel: warning\nscope: heading\nmatch: $title\nstyle: AP\ntokens:\n  - simply\n',
    control: "# this is a simply heading of things\n",
    expected: "rejected",
  },
  {
    name: "field/capitalization+prefixes",
    construct: "prefixes (plural) on a capitalization check",
    rule: 'extends: capitalization\nmessage: "x %s"\nlevel: warning\nscope: heading\nmatch: $title\nstyle: AP\nprefixes:\n  - "Note: "\n',
    control: "# this is a simply heading of things\n",
    expected: "rejected",
  },
  {
    name: "field/occurrence+exceptions",
    construct: "exceptions on an occurrence check",
    rule: 'extends: occurrence\nmessage: "x"\nlevel: warning\nscope: sentence\ntoken: very\nmax: 1\nexceptions:\n  - Foo\n',
    control: "It is very very very good, simply put.\n",
    expected: "rejected",
  },
  {
    name: "field/metric+tokens",
    construct: "tokens on a metric check",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: |\n  (characters / words)\ncondition: "> 1"\ntokens:\n  - simply\n',
    control: "Antidisestablishmentarianism prevails simply everywhere.\n",
    expected: "rejected",
  },
  {
    name: "field/readability+formula",
    construct: "formula on a readability check",
    rule: 'extends: readability\nmessage: "x"\nlevel: warning\nmetrics:\n  - Gunning Fog\ngrade: 1\nformula: |\n  (characters / words)\n',
    control: "This document is simply written.\n",
    expected: "rejected",
  },
  {
    name: "field/sequence+swap",
    construct: "swap on a sequence check",
    rule: 'extends: sequence\nmessage: "x"\nlevel: warning\ntokens:\n  - pattern: a\n  - tag: NN\nswap:\n  utilize: use\n',
    control: "This is a dog and a simply cat.\n",
    expected: "rejected",
  },
  {
    name: "field/repetition+swap",
    construct: "swap on a repetition check",
    rule: "extends: repetition\nmessage: \"x '%s'\"\nlevel: warning\nalpha: true\ntokens:\n  - '[^\\s]+'\nswap:\n  utilize: use\n",
    control: "This is is a simply test.\n",
    expected: "rejected",
  },
  {
    name: "field/script+tokens",
    construct: "tokens on a script check",
    rule: 'extends: script\nmessage: "x"\nlevel: warning\nscript: |\n  matches := []\ntokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "field/conditional+tokens",
    construct: "tokens on a conditional check",
    rule:
      'extends: conditional\nmessage: "x %s"\nlevel: warning\nscope: text\n' +
      "first: '\\b([A-Z]{3,5})\\b'\nsecond: '(?:\\b[A-Z][a-z]+ )+\\(([A-Z]{3,5})\\)'\ntokens:\n  - simply\n",
    control: "The ABC is here simply.\n",
    expected: "rejected",
  },
  // Valid fields. Each of these would be rejected by a schema that transcribed
  // the docs' common header and stopped there, which is the "too strict"
  // failure — worse than the gap being closed, because it blocks work.
  {
    name: "field/existence+nonword",
    construct: "nonword on a punctuation-only token",
    rule: existence("nonword: true\n", "'—'"),
    control: "This is simply a sentence — with an em dash.\n",
    expected: "accepted",
  },
  {
    name: "field/existence+limit",
    construct: "limit",
    rule: existence("limit: 1\n"),
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "field/existence+vocab",
    construct: "vocab",
    rule: existence("vocab: false\n"),
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "field/existence+link",
    construct: "link",
    rule: existence("link: https://example.com\n"),
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "field/existence+mixed-case-key",
    construct: "Tokens, spelled with a capital",
    rule: 'extends: existence\nmessage: "x %s"\nlevel: warning\nTokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "field/capitalization+prefix",
    construct: "prefix (singular) on a capitalization check",
    rule: 'extends: capitalization\nmessage: "x %s"\nlevel: warning\nscope: heading\nmatch: $title\nstyle: AP\nprefix: "Note: "\n',
    control: "# this is a simply heading of things\n",
    expected: "accepted",
  },
  {
    name: "field/occurrence+min",
    construct: "min on an occurrence check",
    rule: 'extends: occurrence\nmessage: "x"\nlevel: warning\nscope: sentence\ntoken: very\nmax: 1\nmin: 1\n',
    control: "It is very very very good, simply put.\n",
    expected: "accepted",
  },
  {
    name: "field/substitution+exceptions",
    construct: "exceptions on a substitution check",
    rule: 'extends: substitution\nmessage: "x %s %s"\nlevel: warning\nswap:\n  utilize: use\nexceptions:\n  - Foo\n',
    control: "We utilize it simply.\n",
    expected: "accepted",
  },
  // Strict versus permissive, asked the same way of all three candidates, with
  // a key no check has rather than a real field borrowed from another one.
  //
  // `sequence` belongs with the strict ten, and the row exists because that is
  // easy to get wrong: probe a *tokenless* sequence rule and Vale panics
  // instead of reporting, so a probe grepping for `has invalid keys` scores it
  // as permissive. Give the rule its `tokens` and it rejects the unknown key
  // like every other strict check. See `shape/sequence-without-tokens` below.
  {
    name: "field/sequence+unknown",
    construct: "an unknown field on a sequence check",
    rule: 'extends: sequence\nmessage: "x"\nlevel: warning\ntokens:\n  - pattern: a\n  - tag: NN\nbananafield: true\n',
    control: "This is a dog and a simply cat.\n",
    expected: "rejected",
  },
  // The two checks that really do validate nothing. A schema that was strict
  // here would reject rules the binary runs happily.
  {
    name: "field/consistency+unknown",
    construct: "an unknown field on a consistency check",
    rule: 'extends: consistency\nmessage: "x %s"\nlevel: warning\nbananafield: true\neither:\n  advisor: adviser\n',
    control: "The advisor spoke simply. The adviser left.\n",
    expected: "accepted",
  },
  {
    name: "field/spelling+unknown",
    construct: "an unknown field on a spelling check",
    rule: 'extends: spelling\nmessage: "x %s"\nlevel: warning\nbananafield: true\n',
    control: "This is definately speled simply wrongly.\n",
    expected: "accepted",
  },
];

/**
 * `action` names, held to the binary since 3.21.0 checks them at LOAD.
 *
 * Through 3.20.0 a bad action surfaced when its rule fired, on one alert.
 * Now it is an `E201` at load, and one config serves the whole run, so a
 * typo here silences every other Vale rule. The schema transcribes the
 * accepted names from upstream `checkAction`; these rows are what keep that
 * transcription true. `replace` and `remove` are the two the recipe could
 * teach; the three others also constrain `params`, which the schema leaves
 * to Vale.
 */
const ACTIONS: ValeCorpusEntry[] = [
  {
    name: "action/replace",
    construct: "action: replace",
    rule: existence("action:\n  name: replace\n  params:\n    - just\n"),
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "action/remove",
    construct: "action: remove",
    rule: existence("action:\n  name: remove\n"),
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "action/unknown-name",
    construct: "an action name Vale does not have",
    rule: existence("action:\n  name: bogus\n"),
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "action/mixed-case-name-key",
    construct: "Name: on an action, decoded case-insensitively",
    rule: existence("action:\n  Name: bogus\n"),
    control: PROSE,
    expected: "rejected",
  },
  // The KEY is decoded case-insensitively (above); the VALUE is not. Measured:
  // `Replace` and `REPLACE` both draw `E201 unknown action 'Replace'`, with a
  // params shape that loads clean under `replace`. So the schema's
  // case-sensitive compare is the binary's, and this row is what says so —
  // a schema that lowercased the value to be forgiving would accept a rule
  // Vale refuses to load.
  {
    name: "action/mixed-case-name-value",
    construct: "action name Replace, spelled with a capital",
    rule: existence("action:\n  name: Replace\n  params:\n    - just\n"),
    control: PROSE,
    expected: "rejected",
  },
];

/**
 * Shapes the binary will not run, though every key in them is a legal field.
 *
 * Most are the required fields Vale 3.31.0 began to enforce: it fails the run
 * with an `E201` such as `'existence' needs 'tokens' or 'raw'`, where earlier
 * releases loaded the rule and matched everything or nothing.
 *
 * One still panics while the rule is compiled, a `sequence` whose `tokens` is
 * a string:
 *
 * ```
 * panic: interface conversion: interface {} is string, not []interface {}
 * ```
 *
 * That is a wider blast radius than `E201`. An `E201` names a file and a line;
 * a panic names no rule at all, produces no findings for anything in the
 * project, and gives an author nothing to act on. `validate` is the last place
 * it can be caught.
 *
 * It is also a standing warning about how these measurements are taken. A
 * panic contains no `has invalid keys` string, so any probe that greps for that
 * phrase reads a panicking rule as *accepted* — which is exactly how a
 * tokenless `sequence` rule, which panicked through 3.29.0, came to look like
 * proof that `sequence` validates nothing. The verdict below comes from the
 * exit status, not from a grep.
 */
const SHAPES: ValeCorpusEntry[] = [
  {
    name: "shape/sequence-without-tokens",
    construct: "a sequence check with no tokens",
    rule: 'extends: sequence\nmessage: "x"\nlevel: warning\n',
    control: "This is a dog and a simply cat.\n",
    expected: "rejected",
  },
  {
    name: "shape/sequence-tokens-not-a-list",
    construct: "a sequence check whose tokens is not a list",
    rule: 'extends: sequence\nmessage: "x"\nlevel: warning\ntokens: simply\n',
    control: "This is a dog and a simply cat.\n",
    expected: "rejected",
  },
  ...(
    [
      ["existence", "", "no pattern at all"],
      ["existence", "tokens: []\n", "an empty tokens list"],
      ["substitution", "", "no swap"],
      ["substitution", "Swap:\n  simply: just\n", "Swap with a capital"],
      ["capitalization", "", "no match"],
      ["occurrence", "max: 1\n", "no token"],
      ["occurrence", "token: simply\n", "neither max nor min"],
      ["repetition", "", "no tokens"],
      ["conditional", "first: simply\n", "no second"],
      ["consistency", "", "neither either nor options"],
      ["readability", "metrics: [Gunning Fog]\n", "no grade"],
      ["metric", 'condition: "> 1"\n', "no formula"],
      ["script", "", "no script"],
      ["sequence", "tokens: []\n", "an empty tokens list"],
    ] as const
  ).map(
    ([check, fields, lacks]): ValeCorpusEntry => ({
      name: `required/${check}: ${lacks}`,
      construct: `a ${check} check with ${lacks}`,
      rule: `extends: ${check}\nmessage: "x"\nlevel: warning\n${fields}`,
      control: PROSE,
      expected: "rejected",
    })
  ),
  // What `isSet` counts: a number is a choice, so zero is set.
  {
    name: "required/readability: a grade of zero",
    construct: "a readability check whose grade is 0",
    rule: 'extends: readability\nmessage: "x"\nlevel: warning\nmetrics: [Flesch-Kincaid]\ngrade: 0\n',
    control: "This document is simply overwhelmingly complicated.\n",
    expected: "accepted",
  },
  // The one exemption: a scope over a page as written is a whole rule.
  {
    name: "required/existence: a scope that narrows raw",
    construct: "an existence check with no pattern, scoped raw & code",
    rule: 'extends: existence\nmessage: "x"\nlevel: warning\nscope: raw & code\n',
    control: INLINE_CODE,
    expected: "accepted",
  },
  {
    name: "required/existence: a scope list that only partly narrows raw",
    construct: "an existence check with no pattern, scoped [raw & code, text]",
    rule: 'extends: existence\nmessage: "x"\nlevel: warning\nscope: [raw & code, text]\n',
    control: INLINE_CODE,
    expected: "rejected",
  },
  {
    name: "shape/metric-max",
    construct: "a metric check bounded by max",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: words\nmax: 1\n',
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "shape/metric-formula-is-a-test",
    construct: "a metric check whose formula is a comparison",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: words > 1\n',
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "shape/metric-condition-null-with-max",
    construct: "a metric check with a valueless condition and a max",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: words\ncondition:\nmax: 1\n',
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "shape/metric-condition-blank-with-max",
    construct: "a metric check with a blank condition and a max",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: words\ncondition: " "\nmax: 1\n',
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "field/params",
    construct: "params on an existence check",
    rule: 'extends: existence\nmessage: "x"\nlevel: warning\nparams:\n  word: simply\ntokens:\n  - "${word}"\n',
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "scope/raw & url",
    construct: "raw & url",
    rule: scoped("raw & url"),
    control: "See [a](https://example.com/simply).\n",
    expected: "accepted",
  },
  {
    name: "scope/raw & ~url",
    construct: "raw & ~url",
    rule: scoped("raw & ~url"),
    control: PROSE,
    expected: "accepted",
  },
  {
    name: "scope/url without raw",
    construct: "url with no raw beside it",
    rule: scoped("url"),
    control: "See [a](https://example.com/simply).\n",
    expected: "ignored",
    proof: scoped("raw & url"),
  },
  {
    name: "scope/raw & frontmatter",
    construct: "raw & frontmatter",
    rule: scoped("raw & frontmatter"),
    control: FRONTMATTER,
    expected: "accepted",
  },
  {
    name: "scope/raw & ~frontmatter",
    construct: "raw & ~frontmatter, which Vale cannot leave out",
    rule: scoped("raw & ~frontmatter"),
    control: "---\ntitle: a title\n---\n\nBody simply here.\n",
    expected: "ignored",
    proof: scoped("raw & ~url"),
  },
  {
    name: "scope/raw & ~footnote",
    construct: "raw & ~footnote, which Vale cannot leave out",
    rule: scoped("raw & ~footnote"),
    control: PROSE,
    expected: "ignored",
    proof: scoped("raw & ~url"),
  },
  {
    name: "scope/raw & comment",
    construct: "raw & comment",
    rule: scoped("raw & comment"),
    control: "Body here <!-- simply note --> end.\n",
    expected: "accepted",
  },
  {
    name: "scope/raw & ~comment",
    construct: "raw & ~comment",
    rule: scoped("raw & ~comment"),
    control: "Body simply here <!-- a note --> end.\n",
    expected: "accepted",
  },
  {
    name: "required/existence: raw & frontmatter",
    construct: "an existence check with no pattern, scoped raw & frontmatter",
    rule: 'extends: existence\nmessage: "x"\nlevel: warning\nscope: raw & frontmatter\n',
    control: FRONTMATTER,
    expected: "accepted",
  },
  {
    name: "required/existence: raw & ~frontmatter",
    construct: "an existence check with no pattern, scoped raw & ~frontmatter",
    rule: 'extends: existence\nmessage: "x"\nlevel: warning\nscope: raw & ~frontmatter\n',
    control: FRONTMATTER,
    expected: "rejected",
  },
  {
    name: "required/existence: raw & comment",
    construct: "an existence check with no pattern, scoped raw & comment",
    rule: 'extends: existence\nmessage: "x"\nlevel: warning\nscope: raw & comment\n',
    control: "Body here <!-- simply note --> end.\n",
    expected: "accepted",
  },
  {
    name: "required/existence: raw & ~comment",
    construct: "an existence check with no pattern, scoped raw & ~comment",
    rule: 'extends: existence\nmessage: "x"\nlevel: warning\nscope: raw & ~comment\n',
    control: "Body simply here <!-- a note --> end.\n",
    expected: "accepted",
  },
  {
    name: "scope/raw & ~delimiter",
    construct: "raw & ~delimiter, which Vale cannot leave out",
    rule: scoped("raw & ~delimiter"),
    control: PROSE,
    expected: "ignored",
    proof: scoped("raw & ~url"),
  },
  {
    name: "scope/meta.class.language",
    construct: "meta.class.language",
    rule: scoped("meta.class.language"),
    control: "```simply\ncode\n```\n",
    expected: "accepted",
  },
  {
    name: "shape/metric-formula-without-condition",
    construct: "a metric check with a formula and no condition",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: |\n  (characters / words)\n',
    control: "Antidisestablishmentarianism prevails simply everywhere.\n",
    expected: "rejected",
  },
  // The two rows below are the same panic reached through a *present* key, and
  // they are why the schema's guard is structural rather than a check for
  // `undefined`. `condition:` with nothing after the colon is the likelier of
  // the two to be typed by hand, and YAML hands it over as null, not as a
  // missing key.
  {
    name: "shape/metric-condition-null",
    construct: "a metric check whose condition key has no value",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: |\n  (characters / words)\ncondition:\n',
    control: "Antidisestablishmentarianism prevails simply everywhere.\n",
    expected: "rejected",
  },
  {
    name: "shape/metric-condition-blank",
    construct: "a metric check whose condition is a blank string",
    rule: 'extends: metric\nmessage: "x"\nlevel: warning\nformula: |\n  (characters / words)\ncondition: "   "\n',
    control: "Antidisestablishmentarianism prevails simply everywhere.\n",
    expected: "ignored",
    proof:
      'extends: metric\nmessage: "x"\nlevel: warning\nformula: |\n  (characters / words)\ncondition: "> 1"\n',
  },
];

/** The header keys, which Vale reads literally rather than case-insensitively. */
const HEADER: ValeCorpusEntry[] = [
  {
    name: "header/level-unknown",
    construct: "level: bananas",
    rule: 'extends: existence\nmessage: "x"\nlevel: bananas\ntokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "header/level-wrong-case",
    construct: "level: WARNING",
    rule: 'extends: existence\nmessage: "x"\nlevel: WARNING\ntokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "header/missing-message",
    construct: "no message key",
    rule: "extends: existence\nlevel: warning\ntokens:\n  - simply\n",
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "header/missing-extends",
    construct: "no extends key",
    rule: 'message: "x"\nlevel: warning\ntokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "header/extends-wrong-case-key",
    construct: "EXTENDS, spelled with capitals",
    rule: 'EXTENDS: existence\nmessage: "x"\nlevel: warning\ntokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
  // `scope` and `name` are the rows that make the split measurable rather than
  // assumed. Both are ordinary members of every check's field table, so they
  // read like body fields, and both are in fact read literally: Vale answers a
  // capitalised spelling with `E201 has invalid keys`, not with the silent
  // synonym `Tokens:` gets. Canonicalising either one to lowercase makes a rule
  // Vale refuses to load validate clean, and for `scope` it also routes the
  // value past the grammar that is the only thing checking it.
  {
    name: "header/scope-wrong-case-key",
    construct: "Scope, spelled with a capital",
    rule: existence("Scope: raw\n"),
    control: PROSE,
    expected: "rejected",
  },
  {
    name: "header/scope-wrong-case-key-unknown-operand",
    construct: "Scope, spelled with a capital, naming a scope Vale lacks",
    rule: existence("Scope: fenced\n"),
    control: THREE_PLACES,
    expected: "rejected",
  },
  {
    name: "header/name-wrong-case-key",
    construct: "Name, spelled with a capital",
    rule: existence('Name: "a name"\n'),
    control: PROSE,
    expected: "rejected",
  },
  // The contrast that keeps the rows above from proving too much: a field that
  // is NOT read literally is a plain synonym, and rejecting it would be the
  // too-strict failure against a spelling the binary honors.
  {
    name: "header/ignorecase-wrong-case-key",
    construct: "ignoreCase, spelled with a capital",
    rule: existence("ignoreCase: true\n"),
    control: PROSE,
    expected: "accepted",
  },
  // A required field was a synonym too, until 3.31.0 looked it up literally.
  {
    name: "header/tokens-wrong-case-key",
    construct: "Tokens, spelled with a capital",
    rule: 'extends: existence\nmessage: "x %s"\nlevel: warning\nTokens:\n  - simply\n',
    control: PROSE,
    expected: "rejected",
  },
];

export const VALE_CORPUS: readonly ValeCorpusEntry[] = [
  ...CHECK_TYPES,
  ...SCOPES,
  ...SCOPE_LISTS,
  ...INVALID_SCOPES,
  ...REJECTED_DOC_SCOPES,
  ...DIVERGENCES,
  ...FIELDS,
  ...ACTIONS,
  ...SHAPES,
  ...HEADER,
];

/**
 * The reach guard's rule: it must fire on every control in the corpus.
 *
 * Same technique as `REACH_RULE` in `scripts/generate-vale-schema.ts`: a
 * `scope: raw` existence rule with `nonword: true`, used to prove a fixture was
 * linted at all before any "did not fire" verdict is trusted. The two are
 * deliberately separate values rather than one shared constant, because the
 * only things they share are the two fields that make the technique work: the
 * token differs (`simply`, the word every control here carries, versus the
 * generator's own `bogus`), and so does the level. A shared constant would have
 * to be a builder taking both, living in a module reachable from `scripts/` and
 * `test/` alike, which is more machinery than two one-line literals earn. What
 * they do share is the technique, so a change to what makes a reach probe
 * reliable (a field Vale starts requiring, say) belongs in both.
 */
export const REACH_PROBE = existence("scope: raw\nnonword: true\n");
