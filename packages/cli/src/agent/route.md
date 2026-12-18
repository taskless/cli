# Topic: route     (CLI v%(CLI_VERSION)s / topic v14)

<!-- include: commandRule -->

## Goal
Turn "write me a rule that…" into one command to run. This is the front
door for every rule-authoring request, and it makes one decision (which
of five recipes authors this rule) from one reading of the evidence.

That single decision covers both halves that used to be asked
separately: whether the rule can be built here, and which engine can
express it. They are answered from the same signals, so they are
answered together.

## Preconditions
- A working repository the agent can read.
- No auth required to route. Login state is an *input* to the decision,
  not a requirement of making it.
- **Sent here by another recipe?** Its limits on asking win; see
  [Limits on asking](#limits-on-asking).

## Steps

<!-- slot: readRepository -->
1. **Read the repository.** Run:
   ```
   %(TASKLESS_CLI)s detect --json
   ```
   This returns the configured linters, languages, and the repo's own
   rule styles. It is deterministic and offline. Use it as ground truth
   instead of guessing the repo's tooling. The scan is monorepo-aware, so
   evidence may carry a sub-package path. [Detect output](#detect-output)
   shows the output shape.
<!-- /slot -->

<!-- slot: readLogin -->
2. **Read the login state and the repository context.** Run:
   ```
   %(TASKLESS_CLI)s info --json
   ```
   and note `loggedIn` and `ghOwner`. Do this now, not later: they change
   which destinations exist, so classifying first means classifying
   against a set that may be wrong.

   Route as logged out whenever `loggedIn` is false, and read `authState`
   for what to tell the user ([Login state](#login-state)).

   `ghOwner` is the GitHub owner this project belongs to, or the literal
   `[unknown]` when there is none to find: not a git repository, no
   `origin` remote, an `origin` that is not GitHub, or no git installed.
   Read it from this payload rather than running `git` yourself, so the
   destinations you offer match what the CLI will actually allow.

   Do **not** open by offering service generation: nobody knows yet
   whether local authoring can express the rule.
<!-- /slot -->

<!-- slot: stateEvidence -->
3. **State the evidence before you name a destination.** Write one
   sentence: *"to decide this, you must look at ___."* Then a short
   rationale covering what `detect` showed, whether a linter the repo
   already runs could express this, and what the rule needs to read.

   Do this first, every time. Naming a destination and justifying it
   afterwards is how prose-about-code ends up in `sg` and cross-file
   questions end up in `vale`. Read [Important Notes](#important-notes)
   for what outranks the request's wording and what to do when it stays
   ambiguous.
<!-- /slot -->

4. **Match the evidence to a destination.** The comparison is made here
   and only here. The destination recipes describe their own scope and
   deliberately do not restate this table.

   <!-- slot: engineReach -->
   **Print what each engine can read before you decide.** It decides the
   destination, so do not route from memory of what an engine parses.
   Fetch [ast-grep reach](#ast-grep-reach), [Vale reach](#vale-reach),
   and, when `detect` reports a linter, [Legacy linters](#legacy-linters).
   <!-- /slot -->

   <!-- slot: legacyLadder -->
   **The legacy ladder comes first when `detect` reports a linter.** Stop
   at the first rung that solves the request:

   1. **A rule the linter already ships solves it.** Always check this.
   2. **The repo already writes its own rules for that linter.** At least
      %(CUSTOM_RULE_THRESHOLD)s, by `detect`'s `customRules.count`.
   3. **A Taskless `sg` or `vale` rule**, from the table below.
   4. **A Taskless runtime rule**, from the table below.

   Steps 1 and 2 go to `create-legacy-rule`. When neither applies, the
   request is a Taskless rule even though the linter is installed. The
   full ladder and each linter's catch-all rules are in
   [Legacy linters](#legacy-linters).
   <!-- /slot -->

<!-- slot: destinationTable -->
| The rule is decided by… | Destination | Login |
|---|---|---|
| a rule a linter the repo already runs ships, or a new one there (the legacy ladder above) | `create-legacy-rule` | no |
| **one file's syntax tree**: a call, an import, a JSX attribute, a type annotation | `create-sg-rule` | no |
| **a document's words**: docs, README, comments, commit bodies | `create-vale-rule` | no |
| **more than one file, or something outside the files**: the repo graph, git metadata, build output, a resolved config chain | `create-runtime-rule` / `create-remote-rule` | see step 5 |
<!-- /slot -->

   Most wrong answers are one of the cases in
   [Engine boundaries](#engine-boundaries); read it when the request sits
   near a row's edge. [Worked examples](#worked-examples) places fourteen
   common requests. When two destinations fit, read
   [When two destinations both fit](#when-two-destinations-both-fit).

   <!-- slot: legacyFallback -->
   **A language on neither list does not route to runtime by default.**
   Check `create-legacy-rule` first: the repo may already run a linter
   that ships a rule for it, which is a local destination with no login.
   Escalate only once nothing local can see the evidence.
   <!-- /slot -->

<!-- slot: splitRuntime -->
5. **Split the runtime row on login state.** Runtime rules execute code,
   so they run only against a server-verified signature:
   - **logged in** → `create-remote-rule`. Go there directly; no recipe
     forwards to another.
   - **logged out** → `create-runtime-rule`, which explains the gate.

   With `ghOwner` of `[unknown]`, `create-remote-rule` is not reachable
   at all: see step 6.
<!-- /slot -->

<!-- slot: unknownOwner -->
6. **Drop remote generation when `ghOwner` is `[unknown]`.** Generation
   runs against a verifiable org, which comes from a GitHub `origin`.
   Without one the tier cannot complete, so it is not a destination and
   must not be presented as one. Route to the local recipe the rule's
   shape calls for, and if the rule is only expressible at runtime, go
   to `create-runtime-rule`.

   Say the tier is unavailable and why, in one line. A reader who is not
   told will read the omission as an oversight and ask for it, which
   costs a turn and ends where this step already is.

   This is **not fixed by `auth login`**. It is a property of the
   project, not the session, so do not send them there for it.

   Everything else still works: local authoring, `validate`, `verify` and
   `check` need no remote of any kind.
<!-- /slot -->

<!-- slot: offerService -->
7. **Offer the service only where it is a genuine choice.** When the
   rule is expressible locally, the user is logged in, **and** `ghOwner`
   is not `[unknown]`, present both and let them pick: a local rule you
   write and verify now, or a generation that costs against their plan.
   Say which you would choose and why. If a recipe that limits questions
   sent you here, do not offer the choice.

   Not logged in, no GitHub owner, or not locally expressible are not
   choices. Do not pose them as one. If a local rule you committed to
   then fails, follow the
   [failure fallback](#failure-fallback-try-verify-escalate).
<!-- /slot -->

<!-- slot: nameDestination -->
8. **Name the command.** Finish by telling the user, or running, the
   exact fetch for the destination you chose:
   ```
   %(TASKLESS_CLI)s agent create-vale-rule
   ```
   A destination that is not a runnable command is a category, and a
   category is not an answer.
<!-- /slot -->

<!-- on-demand -->
## Login state

What the login fields step 2 reads mean for the route.

`loggedIn` is true only when the service accepted the token. When it
is false and `authState` is `rejected`, the user has a token that no
longer works: route as logged out, and say a fresh `auth login` is
what opens the logged-in destinations. When `authState` is
`unreachable`, the login could not be checked: route as logged out
for now, and say the service was unreachable rather than that the
user is not logged in.

Reading it is not the same as asking about it. Do **not** open by
offering service generation. At this point neither you nor the user
knows whether this is a two-line pattern or something local authoring
cannot express, so the question costs a turn and cannot be answered
well.

<!-- on-demand -->
## Detect output

The shape of the evidence step 1 reads:

```json
{
  "success": true,
  "linters": [{ "name": "eslint", "evidence": ["packages/api/.eslintrc.json"] }],
  "languages": ["JavaScript", "TypeScript"],
  "ruleStyles": [
    { "source": ".taskless/rules/sg", "description": "Existing Taskless ast-grep rules." }
  ]
}
```

<!-- on-demand -->
## Legacy linters

   The legacy ladder of step 4 in full, then what its first two steps
   check for each linter.

   **The legacy ladder comes first when `detect` reports a linter.** Take
   these in order and stop at the first that solves the request:

   1. **A rule the linter already ships solves it.** Always check this,
      however little the repo has configured: enabling a shipped rule adds
      nothing new for the team to maintain. Each linter's catch-all rules
      count, and are named below because a search for the request's
      subject will not surface them.
   2. **The repo already writes its own rules for that linter.** Only when
      `detect` reports a `customRules.count` of %(CUSTOM_RULE_THRESHOLD)s or more, so there are
      enough of the repo's own examples to model a new one on. An
      `"unknown"` count is below the threshold. Taskless does not teach
      custom-rule authoring for any linter; the repo's examples are the
      only reference.
   3. **A Taskless `sg` or `vale` rule**, from the table in step 4.
   4. **A Taskless runtime rule**, from the table in step 4.

   Steps 1 and 2 go to `create-legacy-rule`. When neither applies, the
   request is a Taskless rule even though the linter is installed.

%(LEGACY_LINTERS)s

   <!-- slot: linterEslint -->
   - **ESLint** lints JavaScript and TypeScript and runs plugins. Always
     try a core rule first. `no-restricted-syntax` (an AST selector with
     your message) and `no-restricted-imports` are the catch-alls, with
     their `@typescript-eslint/` counterparts in a TypeScript repo. Then a
     plugin the repo already has installed.
     Fetch `create-legacy-rule --tool=eslint`.
   <!-- /slot -->
   <!-- slot: linterBiome -->
   - **Biome** lints JavaScript, TypeScript, JSON, and CSS with a large
     built-in rule set. Always check whether an existing rule makes the
     problem go away. `noRestrictedImports` and `noRestrictedGlobals`
     are the catch-alls.
     Fetch `create-legacy-rule --tool=biome`.
   <!-- /slot -->
   <!-- slot: linterOxlint -->
   - **Oxlint** lints JavaScript and TypeScript with a large built-in rule
     set, including many ESLint rules under the same names. Always check
     `no-restricted-imports` and `no-restricted-globals`, the catch-alls.
     It has no `no-restricted-syntax`.
     Fetch `create-legacy-rule --tool=oxlint`.
   <!-- /slot -->
   <!-- slot: linterRuff -->
   - **Ruff** lints Python with a large built-in rule set and has no
     custom-rule mechanism, so it never takes step 2. Always check
     `banned-api` (TID251) first: it bans an import or attribute with a
     message of your choosing, which covers most "never call X" requests.
     Fetch `create-legacy-rule --tool=ruff`.
   <!-- /slot -->
   <!-- slot: linterPylint -->
   - **pylint** lints Python with a broad set of built-in messages. Always
     check them first, with the `deprecated-modules`,
     `preferred-modules`, and `bad-functions` options as the catch-alls.
     Fetch `create-legacy-rule --tool=pylint`.
   <!-- /slot -->
   <!-- slot: linterFlake8 -->
   - **flake8** lints Python through plugins. Always check `banned-modules`
     from `flake8-tidy-imports` first, which bans a module with a message.
     It is a plugin package, so the repo may need to add it.
     Fetch `create-legacy-rule --tool=flake8`.
   <!-- /slot -->
   <!-- slot: linterGolangciLint -->
   - **golangci-lint** runs a bundle of Go linters from one config. Always
     check `forbidigo` (bans identifiers by pattern, each with a message)
     and `depguard` (bans imports, each with a reason) first: they are the
     catch-alls, and a search for the request's subject will not surface them.
     Fetch `create-legacy-rule --tool=golangci-lint`.
   <!-- /slot -->

<!-- on-demand -->
## ast-grep reach

What `sg` rules can read. This list and [Vale reach](#vale-reach) are
rendered from the pinned engine versions rather than written out here,
so they cannot go stale against the binaries: if one looks wrong, an
engine was bumped and a vendor-contract test is already red.

**ast-grep (v%(AST_GREP_VERSION)s) parses:** %(AST_GREP_LANGUAGES)s.

Those spellings are ast-grep's own and go into a rule's `language:`
field verbatim. ast-grep accepts some off-list aliases (`C++` and
`cpp` both reach the Cpp parser), but a name it does not
know at all, like `C#` for `CSharp`, aborts config parsing and
takes every other rule's report down with it. Copy from the list.

**A GitHub Actions workflow is `Yaml`, and `Yaml` is on that list.**
A rule about `.github/workflows/*.yml` is an `sg` rule, not a
runtime one: one file's tree decides it.

**`Markdown` is on that list, and it is narrower than the name
suggests.** tree-sitter-markdown splits its grammar in two, block
and inline, and ast-grep exposes only the block tree. Measured at
v%(AST_GREP_VERSION)s against a document holding a heading, a
subheading, a list, a fenced block and a link:

- *Block structure works.* `document`, `section`, `atx_heading`,
  `setext_heading`, `fenced_code_block`, `list_item` and
  `paragraph` all match, and headings discriminate by level:
  `# $T` matches only the h1, `## $T` only the h2. The finding is the
  marker alone, though, and `$T` binds nothing; `create-sg-rule` has
  the kind form that reports the whole heading.
- *Everything inside a line does not.* A paragraph's contents are
  one opaque `inline` node. There is no `link` node, no `emphasis`,
  no `strong_emphasis`. `kind: link` does not quietly find nothing:
  it is a config error (`Kind 'link' is invalid`) that exits 8 and
  takes every other rule's report down with it, the same shape as
  `C#` above. The pattern form, `[$T]($U)`, runs and matches by
  punctuation alone: any line with brackets before parentheses,
  links or not, with nothing bound.
- So "no bare URLs", "link text must not read 'click here'", "no
  bold inside a heading" feel structural and are not `sg` rules.
  The evidence is words inside a line, which is Vale's.

**Neither static engine counts, and neither sees absence.**
ast-grep fires once per match, `not` scopes to a node rather than
to a document, and there is no count assertion. "Every doc has an
h1" and "at most one h1" are runtime however structural they look.

**`.md` is the first extension both static engines claim, so do
not route it by extension.** `sg` answers "does this block-level
shape occur in this file"; Vale answers "do these words appear in
this file's prose". Fences, heading levels and list shape are `sg`.
The wording inside a heading, a list item or a link is Vale.

<!-- on-demand -->
## Vale reach

What `vale` rules can read. **Vale (v%(VALE_VERSION)s) reads three tiers,
and hard-fails on a fourth.** The tier is decided by the file's extension:

- *markup*: the whole document is prose, and the format's own
  non-prose constructs are skipped:
  %(VALE_MARKUP_FORMATS)s
- *comments only*: the comment text is linted and the code body is
  invisible:
  %(VALE_COMMENT_FORMATS)s
- *plaintext fallback*: everything else, `.yml` `.toml` `.sh`
  `.sql` and every unnamed extension included. There is no parser,
  so the file is linted as one block of prose, and a Vale rule
  scoped to YAML flags the code as readily as the comments. That is
  rarely what was asked for. Say so before writing it. These read
  like markup and are not: %(VALE_PLAINTEXT_FORMATS)s
- *not supported*: Vale parses these only by shelling out to an
  external program, and this build does not support any format that
  needs one:
  %(VALE_CONVERTER_FORMATS)s

  Installing the program does not change this. Taskless excludes
  these files from the Vale run whatever is on the machine, so that
  a repository checks the same way everywhere rather than depending
  on what a given host happens to have available.

  **One such file fails the entire Vale pass, not just that file.**
  Vale exits 2 with an `E100` runtime error, `--no-exit` does not
  suppress it, and every other Vale rule over every other file goes
  unreported. A matcher written as `[*.{md,dita}]` is not a wider
  `[*.md]`. It is a broken one.

  **`.mdx` is supported** as of Vale v3.18.0, which parses it
  natively. It needs no external program and belongs with the
  other markup formats above. `.typ` moved the other way in the
  same release: Typst now parses through `typst2vast`, so a Typst
  file is excluded rather than read as prose the way it was
  before. Both are measured, not assumed.

  **Vale v3.29.0 brought AsciiDoc, reStructuredText and Typst
  back.** It reads AsciiDoc and reStructuredText itself and embeds
  `typst2vast`, so `.adoc`, `.asc`, `.asciidoc`, `.rst`, `.rest` and
  `.typ` are markup now and safe to match. It also reads LaTeX
  (`.tex`, `.ltx`, `.latex`) and Markdoc (`.mdoc`, `.markdoc`) as
  markup, where `.tex` used to be linted straight through its
  commands and math.

  As of v3.19.0 an MDX component's children are read as Markdown
  too, so prose wrapped in `<Steps>` or `<Aside>` is linted where
  it previously was not. That widens what a Vale rule covers in
  `.mdx`; it does not change which extensions are safe to match.

<!-- on-demand -->
## Engine boundaries

Sharpening the three engine rows of step 4's table, because most wrong
answers are one of these:

- **Relational correlation inside one file is still `sg`.** "A
  `useEffect` whose dependency array omits a value used in its body"
  is one file's tree. If exactly one file settles it, it is `sg`.
- **Prose about code is still prose.** "Comments must not say
  'TBD'" is `vale`. The evidence is the words. "Every exported
  function has a doc comment" is `sg`. The evidence is whether a node
  exists above a declaration. Ask what you would have to *read* to
  decide, not what the subject matter is.
- **Vale sees one document at a time.** "This term is spelled
  consistently ACROSS the docs directory" is a graph question, so it
  is runtime, even though it is entirely about prose.
<!-- slot: trustTier -->
- **Trust tier is not a destination.** `sg` and `vale` are both
  static-tier: inert data, always run, no login, no reconcile, no
  signing. Only runtime executes code. "Static vs runtime" is a
  different axis from "which engine", and conflating them is what
  makes a prose rule look like it needs an account.
<!-- /slot -->

<!-- on-demand -->
## Worked examples

| Rule intent                                              | Evidence needed                           | Destination        |
|----------------------------------------------------------|-------------------------------------------|--------------------|
| No `eval(...)` anywhere                                  | one file's call expressions               | `create-sg-rule`   |
| Actions workflows must pin actions to a SHA              | one workflow file's tree (`Yaml`)         | `create-sg-rule`   |
| `useEffect` deps must include what the body reads        | one file's tree, correlated within it     | `create-sg-rule`   |
| Don't write "TBD" or "coming soon" in docs               | a document's words                        | `create-vale-rule` |
| Comments must not say "for now"                          | a document's words (comments are prose)   | `create-vale-rule` |
| Headings use sentence case                               | a document's markup                       | `create-vale-rule` |
| Every code fence declares a language                     | one `.md` file's block tree               | `create-sg-rule`   |
| Docs must not use setext (`===`) headings                | one `.md` file's block tree               | `create-sg-rule`   |
| Link text must not read "click here"                     | words inside a line (no inline tree)      | `create-vale-rule` |
| Every doc has exactly one h1                             | a count over a document                   | runtime            |
| Exported symbols must be used somewhere in the repo      | every file, correlated                    | runtime            |
| Product name spelled the same across all docs            | many documents, compared                  | runtime            |
| Files changed in the last release need a changelog entry | git metadata, not file contents           | runtime            |
| Imports must resolve through the tsconfig path aliases   | config chain resolution, outside the file | runtime            |

<!-- on-demand -->
## When two destinations both fit

<!-- slot: legacyTie -->
- **A linter the repo already runs AND a local Taskless rule both fit** →
  do not ask. The legacy ladder in step 4 decides: a rule the linter
  already ships wins, and so does a new one where the repo has %(CUSTOM_RULE_THRESHOLD)s or more
  of its own to model it on. Otherwise it is the Taskless rule.
<!-- /slot -->
- **A rule that seems to need two engines is usually two rules.** Split
  it and route each half, rather than forcing one engine to cover
  evidence it cannot see.
<!-- slot: unclearTie -->
- **You genuinely cannot tell** → ask the user a clarifying question,
  unless a recipe that limits questions sent you here; then that recipe
  decides. Uncertainty is a reason to ask; it is never a reason to spend
  a generation.
<!-- /slot -->

<!-- on-demand -->
## Failure fallback (try-verify-escalate)

If you committed to a local rule on reasonable confidence and it then
fails against the user's cases:

- Tell the user the local rule could not capture them.
- State that generating via the service uses a generation and requires
  login.
- Call the service only after the user confirms. On yes, fetch
  `create-remote-rule`.

If a recipe that limits questions sent you here, do not ask for that
confirmation; do what that recipe says instead.

Never fall through silently from a failed local attempt to a service
call. A developer who watches a local attempt fail reads it as a
Taskless failure, so only attempt local when you reasonably believe it
will work.

<!-- on-demand -->
## Important Notes

- **Reason first, route second.** Do not name a destination before the
  rationale in step 3 is written.
- **What the code actually looks like outranks how the request was
  phrased.** Where you can see the code or the diff, weigh the concrete
  syntactic form present in the repository above the wording. The same
  sentence routes to `create-sg-rule` when the repository contains a
  form that correlates statically, and to runtime when the equivalent
  check would have to normalize a captured value against a declaration
  elsewhere.
<!-- slot: engineAvailability -->
- **Engine reach and engine availability are two different questions.**
  The reach sections step 4 fetches say what each engine can *parse*;
  they say nothing about whether the binary resolved on this host. A
  language on the list is still unusable where the platform build is
  missing.
<!-- /slot -->
<!-- slot: ambiguousEngine -->
- **When it stays ambiguous, choose an engine whose availability you can
  assert, and say that is why.** There is no fixed fallback. `sg` and
  `vale` both ship as platform binaries, so either can be the missing one
  on an unsupported architecture or where an install was blocked;
  server-side the constraint is different again. A named default is
  wrong in whichever situation it failed to anticipate.
<!-- /slot -->
<!-- slot: stayLocal -->
- **Stay local when you reasonably can.** Reasonable confidence is
  enough to commit to a local rule, the failure fallback backstops a
  wrong-but-reasonable bet.
<!-- /slot -->

<!-- on-demand -->
## See Also

Fetch any of these with `%(TASKLESS_CLI)s agent <name>`:

- `create-legacy-rule`: use a rule a linter the repo already runs ships
- `create-sg-rule`: author a local ast-grep rule (no login)
- `create-vale-rule`: author a local Vale rule (no login)
- `create-runtime-rule`: the runtime tier, logged out
- `create-remote-rule`: generate via the service (login)
- `check`: run every engine over the repo

<!-- on-demand -->
## Limits on asking

**Another recipe may have sent you here.** When the recipe you came
from limits what you may ask the user, as `onboard` does, its limits
win over every question this recipe asks: step 7's choice, the clarifying
question under "When two destinations both fit", and the failure
fallback's confirmation. Do what that recipe says to do instead.
Everywhere else, follow this recipe as written.

Those limits also cover the recipes this one sends you to, which ask
their own questions:
- `create-sg-rule`: confirms exclusions, asks whether to improve an
  overlapping rule, and asks before escalating a failed rule.
- `create-legacy-rule`: asks which linter owns the rule when more than
  one could, and before adding a plugin the repo does not have. Its
  per-linter pages ask the same, and Ruff's asks before turning on
  preview mode.
- `create-runtime-rule`: asks whether the user wants an account.
- `create-remote-rule`: asks about an overlapping rule, asks for the
  cases, and confirms before spending a generation.
- `create-vale-rule` asks nothing.

A recipe that limits questions should say what to do at each of
these.
