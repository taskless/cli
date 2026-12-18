# Topic: update     (CLI v%(CLI_VERSION)s / topic v26)

<!-- include: commandRule -->

## You are here
This is `update`. It tells you what an upgrade changed for the rules
ALREADY IN THIS PROJECT, and what to do about them.

It is not about installing. Running `%(TASKLESS_CLI)s` migrates the
`.taskless/` layout and refreshes the installed skills on its own. That
handles the DIRECTORY. This recipe handles the RULES. A purely
mechanical rewrite, such as a kind an engine renamed, is applied by
`update --rules` when you record the walk. The rest needs judgment no
migration can supply: a rewriter that now needs a `fix`, a rule whose
matching semantics shifted under a new engine, a rule that could now be
expressed better with a newly supported language.

An agent that has run a migration and watched it succeed will otherwise
reasonably conclude the upgrade is done. It is not. The directory is
migrated; the rules may still need work.

## Goal
Walk the ledger from the version this project was last reconciled to,
up to the installed CLI, doing what each entry says. Then record that
you finished.

## Preconditions
- `.taskless/` exists. If it does not, there are no rules to reconcile.
- You can read `.taskless/taskless.json`.

## Steps

1. **Find where to start.** Run:
   ```
   %(TASKLESS_CLI)s info --json
   ```
   and read `rules.reconciledTo`, plus `rules.engines.sg` and
   `rules.engines.vale` for the engine versions the rules were built
   against.

   **No `rules.reconciledTo` at all** means this project PREDATES the
   ledger, so treat it as `0.0.0` and walk every entry. It does not
   mean the project is new: a project this CLI set up has the field
   stamped at creation, so an absent marker is the one case where none
   of the ledger's entries have ever been applied.

   `rules.walk` on that same payload is this decision already made:
   `{ "from": ..., "to": ... }` when there is something to walk, and
   `null` when there is not. Prefer it to re-deriving the boundary
   yourself, so the offer and the enforcement cannot disagree.

   **A `null` walk does not mean you are done.** Read
   `rules.reconcile.required` too. It is `true` when there is a walk,
   and also when `rules.reconcile.engines` lists an engine whose rules
   are recorded behind the one this CLI bundles. That second case has no
   ledger entry: every nightly of one release reads as that release,
   so an ast-grep or Vale bump between two nightlies leaves `walk` null
   while `check` and `verify` refuse with `RULES_ENGINE_MISMATCH`. With
   `required` true and `walk` null, skip steps 2 and 3 and go on to step
   4. With `required` false, the rules need nothing and step 5 has
   nothing to record.

2. **Walk forward, in order, one entry at a time.** Each ledger entry
   is its own section; [The ledger](#the-ledger) says which ones apply.
   Print the first, do what it says (step 3), then print the next, up
   to the installed version. Entries are cumulative, never replaceable:
   a later one can depend on an earlier one having run, so do not skip
   ahead to the newest.

3. **Do the work each entry names.** Each says what changed and what
   it means for existing rules. An entry that says there is nothing to
   do means exactly that; it is a claim, not an oversight.

   Until step 5 records the walk, `check` and `verify` refuse with
   `RULES_ENGINE_MISMATCH`: the rules are still recorded against the
   engines they were last reconciled for, not the ones this CLI
   bundles. When an entry asks you to run one of them mid-walk, add
   `--allow-version-mismatches`. Mechanical rewrites have not been
   applied yet at that point, so a rule a later entry says step 5
   rewrites can still fail to load.

4. **Offer the `pinnedCli` changes.** Read `pinnedCli` from the same
   `info --json` payload as step 1. Each entry names the Taskless CLI in
   a `package.json`, CI file, or hook, and `reason` says what to do. An
   empty list means there is nothing to change. This is not optional
   advice: a pin left behind fails with `CLI_VERSION_MISMATCH`. Offer
   each change to the user rather than making it silently, and record
   the walk whatever they answer. Read [Pinned CLI](#pinned-cli) for
   what each kind of entry asks for and what to tell a user who
   declines.

5. **Record that you finished.** Run:
   ```
   %(TASKLESS_CLI)s update --rules
   ```
   Only after the walk is complete. There is no version to pass: the CLI
   stamps its own. A partial or abandoned walk must not be recorded: the
   next agent starts from what you wrote and skips everything you did
   not do. This step also applies the mechanical rewrites the entries
   hand to it; read the rewritten files in the diff, run
   `%(TASKLESS_CLI)s validate`, and commit them with the marker.
   Read [Recording the walk](#recording-the-walk) for what it records
   and rewrites, and [Errors](#errors) for what each refusal means.

<!-- on-demand -->
## Pinned CLI

Step 4 in full. Each `pinnedCli` entry names the Taskless CLI in a
`package.json`, CI file, or hook (`manifest` names which, `location`
where in it), and `reason` says what to do. An empty list means there
is nothing to change. A `dependency` is any dependency on the CLI:
Taskless runs through the project launcher, so offer to remove it and
point what called its `taskless` binary at `node .taskless/bin/cli.mjs`.
A `stale` line names an older build: offer to move it to the installed
version. A `nightly` line is left over after a release install: offer
to move it back to `@taskless/cli`. Never move a `@taskless/cli` pin
onto the nightly; a nightly installs beside the release.

This is not optional advice. A CLI that is not the version
`.taskless/taskless.json` records refuses every command but `init`,
`info`, `auth` and `feedback` with `CLI_VERSION_MISMATCH`, so any pin
left behind breaks CI on the push that carries `init`'s changes. The
bump belongs in that same commit.

Offer each change to the user, with reinstalling dependencies when a
dependency is removed. Do not make it silently: a pin can be
deliberate, and removing a dependency changes the lockfile. The walk
does not depend on the answer, so record it either way, but if they
decline, tell them plainly that whatever runs that pin will fail.

<!-- on-demand -->
## Recording the walk

Step 5 in full. Run `%(TASKLESS_CLI)s update --rules` only after the
walk is complete. There is no version to pass: the CLI stamps its own,
because the only sensible endpoint of a walk is the version you are
running.

A partial or abandoned walk must not be recorded. The next agent starts
from what you wrote and skips everything you did not do, and it will
look like there was nothing to do. Nothing can check this for you: the
CLI refuses to move the marker backwards, but it cannot tell whether
you read the entries.

This also records the engine versions the rules are now valid against,
which is what lets a later upgrade say what moved.

Before it records them, it applies every mechanical rewrite between the
engine versions the rules were last reconciled against and the bundled
ones, and names each file it changed (`migrated` with `--json`).
`ruleMigrations` in `update --json` lists them in advance. A ledger
entry that says `update --rules` does something needs nothing from you
beyond this step. Read the rewritten files in the diff, run
`%(TASKLESS_CLI)s validate`, and commit them with the marker. If the
project's `.taskless/` layout is behind, this refuses with
`SCAFFOLD_MIGRATION_REQUIRED`; run `%(TASKLESS_CLI)s init` first.

## The ledger

One entry per release that changed something for rules already in a
project, oldest first. Each entry is its own section, named
`migrating-to-<version>`, and the sections sit in release order, so
the list of sections served on request names them oldest first too.
Print one with:
```
%(TASKLESS_CLI)s agent update --section=<name>
```

An entry applies when its version is above `walk.from` (your
`reconciledTo`) and no higher than `walk.to` (the installed CLI).
Compare the numeric core only: every nightly of a release reads as
that release. `0.11.x` is the 0.11 series and sorts as 0.11.0. Start at
the first entry that applies and print every one after it, in the
order listed, through the last one at or below `walk.to`.

An entry too long for one fetch is split: its second part is a section
of the same name ending in `-continued`, listed straight after it.
Both parts are one entry, so print and act on both before moving to
the next version.

<!-- on-demand -->
## Migrating to 0.11.x

The vendored ast-grep moves from 0.41.0 to 0.45.2, and Vale from 3.18.0
to 3.20.0. Nine things follow for existing rules.

**Elixir stopped being linted as prose.** Vale 3.19.0 reads `.ex` and
`.exs` through a real parser, so it now sees comments and `@doc`
attributes and nothing else. On 3.18.0 those files had no parser and
were linted whole, so a Vale rule matching `[*.ex]` fired on function
names, atoms, and string literals as well as on comments.

Those findings are gone, and nothing errors or warns. A rule that
reported on Elixir code bodies now reports less, which is a drop you
would otherwise notice only as a suspiciously clean run. If the rule was
meant for prose, this is the behaviour you always wanted. If it was
being used to catch something in the code itself, that is a job for an
`sg` rule, and `%(TASKLESS_CLI)s rule create` will route it there.

**MDX components' children are prose now, and new findings appear.**
As of Vale 3.19.0 a JSX element's children are read as the Markdown
they are, so a rule over `.mdx` covers prose inside a wrapping
component such as `<Steps>` or `<Aside>` that it previously skipped.
Those children also carry the component name as a `text.class.<name>`
scope, which a rule can target.

This is the opposite direction from Elixir: coverage grew, so a rule
reports MORE than it did. Read the new findings as real, and narrow the
rule's `scope` only if the component's prose was deliberately out of
reach.

**An exception zone that did nothing now takes effect, and findings
disappear.** Vale 3.20.0 records the region each `<!-- vale <id>.<id> =
NO -->` and `= YES` pair covers, and suppresses any alert located
inside it. Through 3.19.0 an *inline* pair (at a list item's
continuation indent, with no blank line between it and the prose it
wraps) was read once per block, so the two halves cancelled out and the
zone did nothing at all.

So a marker already sitting in this project's documents was inert and
is now live. Nothing errors: findings a document has reported for as
long as the rule existed stop appearing, which reads as a rule that
broke. Before treating a drop as a regression, look for the
markers: `git grep -n '<!-- vale'`. Keep the zone if it was meant; if
it was a half-finished experiment, delete the pair and the coverage
comes back.

**A `raw`-scoped rule can be exempted in a document now.** Directives
reach `raw` rules as of 3.20.0. Before, they were applied to the parsed
document only and a `raw` rule fired straight through every zone, so a
rule about a shell command, a flag, or a package name could only be
removed, never exempted case by case. A rule that was narrowed or
abandoned for that reason is worth revisiting.

One caveat comes with it: at `raw` scope the directive line is itself
linted text, so a rule whose token appears in its own id reports a
finding on the marker that silences it. Rename the rule, or scope it.

**`sequence` accepts `exceptions`.** The field is new in 3.20.0 and
purely additive: no existing rule changes behaviour, and a sequence
rule that was over-firing on a known phrase can now carry it. Upstream
also changed how a negated sequence token is satisfied at a sentence
boundary. No shape we tried reproduced a difference between 3.19.0 and
3.20.0, so there is nothing to do unless you see one.

The four that follow from ast-grep continue in
[Migrating to 0.11.x, continued](#migrating-to-0-11-x-continued).

<!-- on-demand -->
## Migrating to 0.11.x, continued

The second part of the 0.11.x entry: the four things that follow from
ast-grep 0.45.2. The five that follow from Vale are in
[Migrating to 0.11.x](#migrating-to-0-11-x).

**A rewriter now requires `fix`.** `SerializableRewriter.required` goes
from `["rule","id"]` to `["id","fix","rule"]`, so a `rewriters:` entry
without a `fix:` is now rejected where it was accepted before.

Run `%(TASKLESS_CLI)s validate` and it names the offending rewriter
directly. It cannot be auto-fixed: `fix` is replacement text, which is
authorial intent. A rewriter with no `fix` could never have done
anything, so this surfaces a rule that was already dead rather than
breaking one that worked.

**Markdown is now a language, with a narrow shape.** `language:
Markdown` parses. What it sees is the BLOCK tree only: `document`,
`section`, `atx_heading`, `setext_heading`, `fenced_code_block`,
`list_item`, `paragraph`. Everything inside a line collapses into one
opaque `inline` node, so there is no `link`, no `emphasis`, no
`strong_emphasis`.

Two failure shapes, and they are opposites. `kind: link` is a HARD
CONFIG ERROR: exit 8, `Kind \`link\` is invalid`, which aborts config
parsing and takes every other rule's report down with it. A pattern like
`[$T]($U)` is the quiet one: it parses, runs, exits 0, and matches
nothing forever.

So "no bare URLs" and "link text must not say click here" are not
ast-grep rules even now. Use Vale, which reads prose, and note that Vale
DOES see YAML frontmatter: with `scope: raw` it sees the keys too, and
`extends: occurrence` with `min: 1` can require a field to be present.

**`sg run --lang` accepts the alias spellings.** At 0.41.0 `--lang C++`
was rejected while `language: C++` parsed. At 0.45.2 both are accepted.
This affects the flag only, not a rule's `language:` field, so no rule
file needs changing. It is recorded because the divergence used to be
documented as a thing to work around.

**Matching semantics moved, and a valid, unchanged rule can now match a
DIFFERENT SET OF NODES with no error and no warning.** Two shapes are
affected. Both were measured against the two binaries, so this section
says what to do rather than what to watch for.

**A rule was silently dead and now fires.** If a rule uses `nthChild`
with an `ofRule` whose body binds a metavariable:

```
nthChild:
  position: 2
  ofRule: { pattern: $S }
```

then at 0.41.0 it matched **nothing**, because `ofRule` reused one
environment across siblings: the first match committed `$S` and every
later sibling failed the consistency check and went uncounted. It now
counts correctly and reports.

So the rule is not broken, it was inert, and the findings it produces on
this version have never been seen. Run `%(TASKLESS_CLI)s check` and read
them as new: they are real matches the rule was always meant to make,
and they may be numerous on a codebase that has never been checked
against it. Fixtures are no help here, since a rule that matched nothing
passed the `pass/` side of its own tests.

A rule whose `ofRule` used a non-binding matcher, `kind:` or `regex:`
with no metavariable, is unaffected: only binding was broken.

**A metavariable is now empty where it used to carry a value.** If a
rule binds a metavariable inside a negated `not` and then references it
in `message`, `fix`, or a constraint:

```
follows:
  not:
    pattern: return $A
  stopBy: end
message: "found after $A"
```

then at 0.41.0 `$A` rendered with a value leaked from the candidate the
negation REJECTED. A `not` contributes no bindings by definition, since
a successful negation means the inner rule did not match, so that value
was never meaningful. It is now unbound and renders empty.

This one will not change your finding counts. The match is identical:
same file, same range, same rule. Only the rendered output differs, so
grep your rules for a metavariable that appears both inside a `not` and
in a `message` or `fix`. A `fix` in that shape has been writing the
leaked text into people's files.

**Root metavariables and comments** also changed upstream
(ast-grep/ast-grep#2868), but no shape we tried reproduced a difference,
including the TSX case that PR names. Nothing to do unless you see one.

<!-- on-demand -->
## Migrating to 0.11.2

Vale moves from 3.20.0 to 3.21.0, and ast-grep from 0.45.2 to 0.45.3.
Nothing installed migrates for ast-grep: its one user-visible change is
that an inline `ast-grep-ignore` comment takes effect only as the
comment's first alphabetic text, which the 0.45.3 changeset describes
and no rule file carries. Six things follow for existing Vale rules,
every one measured against both binaries; the last is behaviour a rule
can now use, not a change to one it has.

**A duplicated matcher now keeps its LAST assignment.** Where a rule's
`.vale.ini` repeats a `[glob]` section, or repeats a key inside one,
3.20.0 kept the first value and 3.21.0 keeps the last (upstream 1e4f6ed,
"let the project's rule settings win"). Precedence across different
matchers was already last-wins, so the two directions now agree, and the
guidance to put a disable AFTER the enable it narrows is right for both
shapes. A rule that relied on the old order is one whose second
assignment was being ignored; it now takes effect, and the rule turns on
or off where it did not before. `git grep -c '^\[' .taskless/rules/vale`
finds a config with more than one section per rule to read.

**A `metric` rule's `scope` is honored.** Through 3.20.0 a `metric`
measured the whole document whatever its `scope` said; 3.21.0 measures
the blocks the scope names, and only an absent scope, or `scope: text`,
still means the document. A `metric` with `scope: sentence` or
`scope: paragraph` now reports per block, so its findings move, appear,
or disappear. If the document-wide reading was what you wanted, delete
the `scope`.

**Notebooks are read cell by cell.** `.ipynb` had no parser, so a rule
matching `[*.ipynb]` was linting the notebook's JSON: cell source,
outputs, and metadata alike. 3.21.0 reads a Markdown cell as Markdown
and a code cell as its kernel's comments, and reads raw cells and
outputs not at all. Findings drop, and `Line` now points into the
notebook file. Nothing warns; a suspiciously clean run over notebooks is
this.

**An unknown `action` name fails the run at load.** Measured on
3.20.0, a rule carrying `action: {name: bogus}` loaded, and the run
died only when that rule fired, as an `E100` with no file and no line.
3.21.0 refuses it when the rule loads, as an `E201` naming the file, so
a rule that has been carrying a bad action without ever matching now
fails every check, not just the ones where it matched. `validate` rejects
a name outside `replace`, `remove`, `suggest`, `convert`, `edit`, so run
it: the rule is named directly.

**`BlockIgnores` and `TokenIgnores` apply to HTML.** A rule's
`.vale.ini` carrying either key under an `[*.html]` matcher was ignored
through 3.20.0 and takes effect on 3.21.0. Findings inside the ignored
region disappear.

Upstream also says a `sequence` rule with a negated scope (`~list`,
`~code`) reported every match twice (vale-cli/vale#1169). No shape we
tried reproduced a difference between the two binaries, including the
one that PR's own test uses, so it is recorded the way the ast-grep
root-metavariable case is: nothing to do unless you see one.

**`scope: doc(<selector>)` selects part of a document by CSS selector**,
which a rule could not do before: `text & doc(section:has(> h2:contains("Decision")))`
is the prose of one section, `~doc(...)` is everything outside it, and
a `metric` scoped to `doc(...)` puts a word budget on that section
alone. `%(TASKLESS_CLI)s agent create-vale-rule --section=scopes` has the shapes and the
one trap (a leaf element on its own, `doc(h2)`, is inert; chain it).
No existing rule changes; this is a reason to revisit one that was
narrowed by hand.

<!-- on-demand -->
## Migrating to 0.12.0

**Every project: run `%(TASKLESS_CLI)s init` once.** Migration 10 moves
test files an earlier migration left in `.taskless/sg/rule-tests/` (from
rules whose ids ended in a timestamp) into each rule's `.tests/`, and
removes the emptied legacy directory. A test that matches no rule is
left where it is. `check` refuses to run until the project is migrated,
logged in or not, and names `init`. Commit the moved files.

**Then run `%(TASKLESS_CLI)s check --json` once, and act on what it
reports.** The CLI now speaks the Taskless v2 rule API, which checks
every rule Taskless issued against what it issued, so `check` itself
says whether any rule needs attention. If none of the following appears
in its output, there is nothing to do. That includes every run that is
logged out, where nothing is checked.

- **"is a copy of Taskless rule `<source>`"** (in `failures`, `notices`,
  or a `skipped` reason): the rule carries a file Taskless issued to
  another rule, so it did not run. If the message says the source "was
  deleted", run `%(TASKLESS_CLI)s rule restore <source>`; either way,
  delete the copy. Never restore the copy's own id.
- **"was edited since Taskless issued it"**: run
  `%(TASKLESS_CLI)s rule restore <ruleId>` rather than editing it back
  by hand. It writes only bytes whose signatures verify, and on a plan
  without rule recovery it prints how to recover the rule from git
  instead.
- **A runtime rule in `skipped` with "not issued by the rule service"**:
  it was generated before 0.12.0, through the v1 API, and v2 cannot
  vouch for it, so it never runs. Regenerate it with
  `%(TASKLESS_CLI)s agent create-remote-rule`, then delete the old
  directory. An ast-grep or Vale rule from before 0.12.0 keeps running,
  as a rule you wrote yourself, and needs nothing.
- **"was issued for this repository but is not in .taskless/rules/"**:
  run `%(TASKLESS_CLI)s rule restore <ruleId>` to bring it back, or
  ignore it if the rule was removed on purpose.

`check` never rewrites a rule itself; each fix above is a command you
run. Separately, **`rule create --json` prints `requestId`, not
`ruleId`**: the old field always held the request id. The ids of the
rules written are in `rules`, and those are what `rule improve`,
`rule restore`, `rule revisions` and `rule rollback` take. Update any
script that read `ruleId` from `rule create`.

**Files over 128KB are linted again.** 0.11.2 skipped any target file
over 128KB that a matcher's section reached, naming it in a `notices`
entry instead of checking it, because Vale 3.20.0's cost grew
superlinearly with the size of one Markdown block and a single large
file could consume the whole run's time budget. 3.21.0, the Vale that
0.11.2 itself shipped, made that cost linear (a 3MB single-block file
measures ~230ms where 3.20.0 took ~81s), so the skip is gone. A file
that was reported as skipped now produces findings, and the `notices`
entry that named it no longer appears. Nothing in a rule changes; if a
large generated file was being kept quiet by that skip, narrow the
matcher's section so it is not reached.

**A Vale rule's `.vale.ini` is validated against a schema, and a
config `check` used to tolerate now refuses the Vale run.** Every
config was carried into the run verbatim; nothing checked that a
matcher carried its breadcrumb, that an assignment named this rule and
not another, or that the run-level keys stayed out. Each of those is a
config Vale accepts and reads as something other than what its author
wrote, with a zero exit and an empty report. Now `validate` rejects such
a config, naming the line and the `vale-config-*` constraint, and
`check` refuses the Vale engine over it: the failure names the rule and
the line, the exit code is non-zero, and ast-grep still runs. Run
`%(TASKLESS_CLI)s validate` to see every rejected line at once. The four
most likely to trip an existing rule: an assignment above the first
matcher (`StylesPath`, `MinAlertLevel`, or the rule's own key, which
Vale was ignoring with a `W101`); a matcher with no `tskl) rule = <id>`
breadcrumb; a key naming another rule (`no-hedging.no-hedging = NO`
inside `no-simply`'s config, which was a cross-rule override); and a
`NO` matcher declared before every `YES`, which the `YES` was
overriding. A `.taskless/**` matcher is reported as an advisory rather
than rejected: a whole-project `check` excludes that tree anyway, and
on a fixture path you name the matcher is what silences the rule.
Delete it. `%(TASKLESS_CLI)s agent create-vale-rule --section=config-schema` lists every
rejection and advisory.

The Vale 3.22.0 and 3.23.0 changes continue in
[Migrating to 0.12.0, continued](#migrating-to-0-12-0-continued).

<!-- on-demand -->
## Migrating to 0.12.0, continued

The second part of the 0.12.0 entry. The first, with the `init` and
`check --json` runs every project needs, is
[Migrating to 0.12.0](#migrating-to-0-12-0).

Vale also moves from 3.21.0 to 3.23.0 in this release, by way of
3.22.0. Two things from 3.22.0 change what an existing Vale rule does,
and 3.23.0 narrows what a rule over code comments reads; each was
measured against the binaries on both sides of its step. The rest is
additions a rule can now use.

**`BasedOnStyles =` is deleted from every rule's `.vale.ini`, and
`validate` rejects one that still carries it.** Every version of the
`create-vale-rule` recipe before this one told you to write the line in
every matcher. Through 3.21.0 it was inert: no bundled style loads
unless a run-level `BasedOnStyles` names one, and the assembled header
names none. Vale 3.22.0 gave an empty value a meaning (upstream
c2d62437): it clears every setting the file inherited from an earlier
matcher. Taskless assembles every rule's matchers into one file in id
order, so under 3.22.0 a rule writing the line under `[docs/**]`
silenced every alphabetically earlier rule under `docs/`, and `[*.md]`
beside another rule's `[*.{md,markdown}]` silenced the first on every
`.md` file, with nothing reported. Only rules whose globs were
byte-identical escaped, because Vale merges those into one section.
Running `%(TASKLESS_CLI)s init` applies migration 0008, which deletes
every `BasedOnStyles` line from `.taskless/rules/vale/*/.vale.ini` and
touches nothing else in the file; `check` and `validate` refuse to run
until it has, naming `init`. Commit the rewritten configs. A config
that still carries the key after that, from a hand edit or a rule
copied in from elsewhere, fails `validate` under
`vale-config-no-based-on-styles` and refuses the Vale engine at
`check`, so the failure names the line rather than silencing a
neighbour. Nothing about a rule's scope changes once the line is gone;
the migrated config enables exactly what the old one did on 3.21.0.

**A negated inline scope no longer sees the element's text.** A rule
whose `scope` carries `~link`, `~strong`, `~emphasis` or `~code` still
runs on the paragraph the element sits in, and the element's text is
now blanked out of that paragraph before the rule sees it (upstream
79a48752). Through 3.21.0 the negation only kept the rule off the
element's own fragment, and the paragraph still carried the text, so a
token inside a link or a bold span was reported from the paragraph.
Findings inside those elements disappear; positions of findings after
them do not move. If the rule was meant to reach link text after all,
drop the negation. Search `.taskless/rules/vale` for a `scope:` line
carrying `~link`, `~strong`, `~emphasis` or `~code` to find the rules
to read.

A `[formats]` key may now be a file name or a glob (upstream 6c2d99d9).
No rule config can carry one, since the schema reads `[formats]` as a
matcher named `formats` and rejects it, and the assembled header writes
none, so nothing installed changes. A front-matter finding is now placed
at the field's own position, every occurrence (5ab91a5d): a
`frontmatter` rule that matched twice in one field reported the first
match only; it now reports both. A `.yml` file that is itself a Vale
rule has only its `message` and `description` linted as prose
(f2785853); `check` never reaches `.taskless/rules/vale/`, so this
touches only a project linting other styles under a `[*.yml]` matcher.
A one-line MDX element's text is linted (49422de5), and a `spelling`
rule with `split: true` checks the parts of an identifier and reports
each at its own position (85992f2a); 3.21.0 accepted the key and did
neither. `UNSET` as a rule's value behaves as `NO` and is not accepted
by the schema; YES and NO remain the two values.

**Vale 3.23.0 reads less of a code file.** Nothing to run; findings
disappear, and none appear that were not already there. A comment
addressed to a tool (`//nolint` in Go, `# noqa` in Python,
`eslint-disable` in JavaScript) and a Python docstring's `:param:`
field are no longer read, so a rule over comments stops reporting on
them. Kotlin (`.kt`, `.kts`) was linted as one block of prose, string
literals and identifiers included, and is now comment-aware like the
other code formats: a rule matching `[*.kt]` sees comments only. If a
rule was written to catch something in Kotlin code rather than its
comments, it no longer can; an ast-grep rule is the tool for that.

**`doc(<leaf>)` on its own now fires.** Through 3.22.0 `scope: doc(h2)`
matched nothing, and the recipe taught `text & doc(h2)` instead. Both
spellings now lint the heading's text, so a rule written the chained
way needs nothing. A rule that used the standalone form was inert
until now and starts reporting.

**A rule's `tests:` key is accepted.** It is read by `vale test`, not
by `check`, and `validate` rejected it before this release while Vale
loaded it without complaint.

<!-- on-demand -->
## Migrating to 0.13.3

The vendored ast-grep moves from 0.45.3 to 0.51.0, and Vale from 3.23.0
to 3.24.0. Nothing here needs work by hand.

**A Haskell type synonym is `type_synonym` now, not `type_synomym`, and
`update --rules` renames it for you.** ast-grep's Haskell grammar moved
from tree-sitter-haskell 0.23.1 to 0.24.1, which fixed the typo in that
kind's name. Diffed across both grammars, it is the only kind or field
that changed. A rule still naming the old kind is a HARD CONFIG ERROR:
exit 8, ``Kind `type_synomym` is invalid``, and since `check` loads
every sg rule into one config it reports no sg findings at all until
the rule is fixed.

Do not rename it by hand. Step 5 rewrites every `kind: type_synomym` in
a rule whose `language` is Haskell, leaves everything else in the file
as it was, and names each file it changed. No rule Taskless issued uses
the old kind, so the rewrite never touches a signed rule.

**A rule file ending in a stray `---` no longer breaks `check`.** On
0.45.3 ast-grep read the empty document after it as a second rule with
no `language`, exited 8, and `check` reported no sg findings at all.
It now loads. If `check` was failing on that, findings come back and
are real. `validate` still rejects the file as multi-document YAML, so
delete the trailing `---` when you next touch the rule.

**`Zig` is a language.** `language: Zig` parses, so a rule over `.zig`
files that was routed to the runtime tier, or not written because
ast-grep could not parse Zig, can now be an sg rule. No existing rule
changes.

Two things in Vale 3.24.0 change which findings an existing rule
reports, each measured against both binaries on the same fixture.

**A C# tool directive is no longer read.** A `// ReSharper disable`,
`// ReSharper restore` or `// NOSONAR` line in a `.cs` file was linted
as an ordinary comment, so a rule over comments fired on a suppression
list. It is now skipped, as 3.23.0 already did for `//nolint`, `# noqa`
and `eslint-disable`. Findings disappear; none appear.

**A word after a link and a non-breaking space is matched.** Through
3.23.0 a U+00A0 or U+202F after inline markup was dropped, fusing the
link text and the next word, so a token there went unreported. It is
now a word break, and a rule over that word starts reporting.

What the CLI absorbed, so you do not have to: Vale 3.24.0 warns `W101`
about every key it does not recognise inside a matcher, which includes
the `tskl) rule` breadcrumb every rule config carries. Keep writing the
breadcrumb; the CLI comments it out of the file it hands Vale, so no
notice appears. A file no rule runs on is no longer parsed, which
`check` already approximated by setting converter-dependent files
aside, so nothing changes there.

Additions a rule config can use: a matcher may carry a condition,
`[*.md if .Meta.draft]`, which applies it only to the matched files
whose front matter satisfies it. `validate` accepts it.

**A Vale rule's `tests:` cases move into its fixtures, and
`update --rules` moves them for you.** Vale 3.24.0 ships `vale test`, which runs
cases written in a rule's `tests:` list. Taskless never runs it:
`verify` judges a Vale rule by its fixture cases under `tests/pass/` and
`tests/fail/`. So `validate` and `verify` now reject the key, which
0.12.0 had started accepting, rather than let a rule look tested by
cases nothing runs. `check` still runs such a rule.

Do not move them by hand. Step 5 writes each case's `input` as one
document in a case directory named for the case, under `tests/fail/`
when the case expects an alert and `tests/pass/` when it expects none,
with the case's `format` as its extension, at a path the rule's
`.vale.ini` matchers admit. It then deletes the `tests:` block, leaves
everything else in the rule as it was, never overwrites a fixture, and
names each file it wrote. No rule Taskless issued carries `tests:`, so
it never touches a signed rule. A rule with a case that reads through a
`view`, or names another rule file in `rule:`, is left as it is, and
`validate` keeps naming it; move that rule's cases by hand the same
way.

**The CLI now runs only as the version the project records, and only
on rules reconciled for its engines.** Any command but `init`, `info`,
`auth` and `feedback` refuses with `CLI_VERSION_MISMATCH` when the
running CLI is not the version `.taskless/taskless.json` records, and
`check` and `verify` refuse with `RULES_ENGINE_MISMATCH` when
`rules.engines` names an engine version this CLI does not bundle. You
are already doing what clears both: `init` moved the record to this
CLI, step 4 moves the pins, and step 5 records the engines.

<!-- on-demand -->
## Migrating to 0.13.4

**A rule's fixtures are case directories under `tests/` now, for every
engine, and `init` moves them for you.** They used to live in `.tests/`,
in three shapes: ast-grep's `valid:`/`invalid:` test YAML, Vale's loose
documents, and runtime's case directories. Each rule now keeps
`tests/pass/<case>/` and `tests/fail/<case>/`, and `verify` runs each
case through the engine's own check with the case as its root, so the
rule's `files:` globs or `.vale.ini` matchers apply to its fixtures the
way they apply to real code. A rule whose scope matched no real file
used to pass `verify` and report nothing in `check`; now its fixtures
fail, saying the scope excluded them.

Migration 12, which `%(TASKLESS_CLI)s init` applies, writes each ast-grep
snippet as its own case and moves each Vale document into a case named
for it, each at a path the rule's scope admits, and renames runtime
cases. It leaves anything it cannot convert under `.tests/` and names
it. Fixtures carry no signature, so no issued rule is touched.

What needs you, after `init`:

- **Run `%(TASKLESS_CLI)s verify`.** A case that now fails because the
  rule's scope excluded it is a fixture that only ever passed because
  the old runner ignored scope. Move it to a path the scope admits, or
  widen the scope if the rule was meant to reach it. A case the rule
  never read at all, in either bucket, now fails too: a pass case used
  to pass on no evidence when its file sat outside the scope, under an
  ignored path, or was empty.
- **Rename the converted cases.** ast-grep snippets carry no
  description, so they arrive named `pass-01`, `fail-01` and so on. Name
  each directory for what it shows.
- **Anything left under `.tests/`** is named in the migration's output
  with the reason, and `verify` fails the rule until it is gone. Move
  those files by hand into case directories, then delete `.tests/`.

<!-- on-demand -->
## Migrating to 0.13.5

Vale moves from 3.24.0 to 3.26.0. Nothing here needs work by hand.
Three things change which findings an existing rule reports, each
measured against both binaries on the same fixture.

**`.mjs`, `.cjs`, `.mts` and `.cts` are read as code.** Through 3.24.0
Vale linted them as one block of prose, so a rule matching `[*.mjs]`
fired on `const simply = 1` as readily as on a comment. They now go
through the JavaScript and TypeScript readers, which read comments
only, the way `.js` and `.ts` always were. Findings in code disappear;
findings in comments stay.

**A phrase matches across a line wrap.** A rule with the token
`click here` missed `click` at the end of one line and `here` at the
start of the next. It now reports it, so a wrapped Markdown paragraph
can produce findings it did not before.

**Vale's built-in dictionary knows common technical words.** A
`spelling` rule no longer flags words like `OAuth` and `npm`, so
findings disappear and a project vocabulary entry that existed only
for such a word is now redundant. Leave it; it does no harm.

<!-- on-demand -->
## Migrating to 0.13.8

Vale moves from 3.26.0 to 3.27.0. Nothing here needs work by hand,
and no rule reports anything different.

Vale 3.27.0 ships the grammars it uses to read comments in source code
apart from its binary. The CLI now installs them as
`@taskless/vale-grammars`, pinned with Vale, and hands them to every
run. Rules over code files behave exactly as they did on 3.26.0.

**One thing is now refused: a `config/grammars/` directory inside
`.taskless/rules/vale/`.** Vale would read grammars there ahead of the
pinned ones, so `validate` and `check` fail while it exists. It only
appears if someone ran `vale sync` against an assembled config. Delete
the directory. Nothing in this project needs it.

<!-- on-demand -->
## Migrating to 0.13.9

Vale moves from 3.27.0 to 3.29.0. Nothing here needs work by hand,
but rules that reach the formats below report differently, each
measured against both binaries.

**AsciiDoc, reStructuredText and Typst are linted.** Through 3.27.0,
`.adoc`, `.asc`, `.asciidoc`, `.rst`, `.rest` and `.typ` needed an
external converter, so `check` left them out of the Vale run and
said so in a notice. Vale 3.29.0 reads all three itself. A rule whose
section reaches those files now checks them: findings can appear
where there were none, and the skipped-files notice no longer names
them. Prose is linted, and listing or literal blocks and comments are
not.

**LaTeX and Markdoc are read as markup.** `.tex` used to be linted
as one block of prose, commands, math and `%%` comments included. It
now goes through a LaTeX reader that skips math, `\verb` and
comments, so findings in those disappear. `.ltx`, `.latex`, `.mdoc`
and `.markdoc` were read as plain prose and now get the same
treatment, which also removes findings inside Markdoc code fences.

`.dita` and `.xml` still need a converter and are still left out.

<!-- on-demand -->
## Migrating to 0.14.1

Vale moves from 3.29.0 to 3.32.0. **Check the Vale rules before you
run anything else.** A rule Vale used to load can now fail, and one
failing rule stops every Vale rule in the project from reporting.

**Each check now has fields it must carry, in lower case.** Run
`%(TASKLESS_CLI)s validate .taskless/rules/vale`; it names each rule,
the field and the fix. Two cases come up:

- **The field is there with a capital**, such as `Tokens:` or `Swap:`.
  Rename it to lower case. The rule then reports as it did before.
- **The field is missing or empty.** The rule was not doing its job
  before: without a pattern it matched everything or nothing. Finish
  it, or delete it. Do not fill in a placeholder to get past the
  error.

| check | needs |
|-------|-------|
| `existence` | `tokens` or `raw` |
| `substitution` | `swap` |
| `capitalization` | `match` |
| `occurrence` | `token`, and `max` or `min` |
| `repetition`, `sequence` | `tokens` |
| `conditional` | `first` and `second` |
| `consistency` | `either` or `options` |
| `readability` | `metrics` and `grade` |
| `metric` | `formula`, and a `condition`, `max` or `min` unless the formula is a test |
| `script` | `script` |

A key written twice in one rule is also refused now. Delete one.

**`validate` refuses `scope: raw & ~frontmatter`.** Vale loads it and
it has never matched anything. Use `paragraph` or `sentence` for a rule
about prose.

**A `spelling` rule reports less in source comments.** Vale 3.32.0
no longer spells identifiers in code comments, so a finding on a
function or variable name inside a comment goes away. Nothing to
change.

**New, and nothing to migrate:** `metric` takes `max` and `min`, and
its formula can count `semicolons`, `em_dashes`, `contractions` and similar
habits; any rule takes `params`; `raw & url`, `raw & html` and similar
scopes read one part of the markup; and `comment.doc` selects
documentation comments, such as `/**` in JavaScript or `///` in Rust.
See `%(TASKLESS_CLI)s agent create-vale-rule`.

**ast-grep moves from 0.51.3 to 0.51.4, and only `Markdown` rules
change.** Find them with `grep -rl 'language: Markdown'
.taskless/rules/sg`; if there are none, nothing here applies.

- **A heading pattern such as `# $T` reports only the `#`.** It still
  fires on the same headings, but the finding is the marker and `$T`
  is empty, so a message or `fix` that uses `$T` loses it. Rewrite the
  rule in the kind form `%(TASKLESS_CLI)s agent create-sg-rule` gives
  for headings, which reports the whole heading again.
- **An inline pattern such as `[$T]($U)` or `**$B**` now reports.** It
  used to match nothing. It now matches any line holding the same
  punctuation in the same order, real link or not, and binds nothing.
  Such a rule never worked; delete it, or rewrite it as a Vale rule.

<!-- on-demand -->
## Errors

With `--json`, `--rules` failures emit `{ ok: false, code, message }`:

| code            | meaning                                        | fix                                        |
|-----------------|------------------------------------------------|--------------------------------------------|
| `INVALID_INPUT` | no `.taskless/`, or an older CLI would rewind the marker | set the project up, or upgrade first |
| `SCAFFOLD_MIGRATION_REQUIRED` | the `.taskless/` layout is behind this CLI, so rule rewrites have nowhere safe to write | run `%(TASKLESS_CLI)s init`, then `update --rules` again |
| `CLI_VERSION_MISMATCH` | this CLI is not the version the project records | run the project launcher, `./.taskless/bin/cli.mjs`, or `init` with this CLI to move the project to it |

`check` and `verify` refuse with `RULES_ENGINE_MISMATCH` until step 5
has run; see step 3.

## See Also

- `%(TASKLESS_CLI)s agent check`: run every engine over the repo
- `%(TASKLESS_CLI)s agent improve-rule`: rewrite a rule the walk flagged
- `%(TASKLESS_CLI)s agent info`: what is installed, and staleness
