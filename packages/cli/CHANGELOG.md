# @taskless/cli

## 0.14.2

[Compare with v0.14.1](https://github.com/taskless/cli/compare/v0.14.1...v0.14.2)

### Patch Changes

- 7234f8b: `taskless check --diff --changes-only` reports only findings that overlap a line the diff added or modified, so a small edit to a file with many existing findings no longer prints them all. Changed files are still scanned whole; the exit code, `--summary` and `--json` follow the findings that are reported, and a notice says how many were left out. A finding over several lines is reported when any of them changed, and a rule or file that could not be checked is always reported. It can miss a finding a change caused on a line it did not touch, so keep a full `check` on your main branch. `--diff` alone is unchanged.
- 1caf94f: `taskless validate` and `taskless verify` print a notice when YAML cuts a rule's message short. In an unquoted value ` #` starts a comment, so `message: Do not add #private fields` is reported as `Do not add`, and nothing used to say so. The notice shows what was kept and what was dropped. Quote the value to keep all of it. It covers `message` and `note` in ast-grep rules, and `message` and `description` in Vale rules. The rule still validates, and the exit code is unchanged.

  `taskless verify` now also carries every other notice `validate` has about a Vale rule, such as a config key that is set twice. It used to drop them.

- 1b42aac: Onboarding no longer publishes its report without asking. It shows the results in the conversation and asks whether you want a webpage version, which is unlisted and readable by anyone with the link. Only a yes publishes. After that, it asks separately whether to run the rules in CI. `agent report` asks the same question. The opening question now also says that feedback on the setup is sent to Taskless, and that you can decline it. `taskless report --from=<file> --preview` prints the finished results without publishing them; `--from` alone still publishes.
- 2697bdb: Onboarding now checks its new rules for false positives before the report counts what they find: `agent onboard` has the agent run `check --json --summary`, then `check --json --rule=<id>` for any rule with a surprising count, and narrow the rule. `agent create-sg-rule` and `agent create-vale-rule` name the same two commands for trying a finished rule on real code.
- 81581bb: `taskless report` no longer publishes a file a rule's scope excludes as the example of what the rule accepts. A `pass/` case that shows an exclusion holds an offending file beside a clean one, and the report could show the offending one. It now takes only files the rule reads, and prefers an ordinary case over one that shows an exclusion.

  The draft names the case each example came from, in `tests.examples`. To publish another, name it in the facts file: `"examples": { "pass": "<case>" }` on the rule's entry, and `"fail"` the same way.

- 9fcdfc9: An `ast-grep-ignore` comment meant for another rule no longer reaches a runtime rule's `check.ts` as a match. ast-grep answers such a comment with an `unused-suppression` hint of its own, and a check that did not branch on `match.rule` reported a finding on the comment.
- 4a17a9f: `taskless agent ok` says what changed when a newer CLI is available: breaking changes first, then a few others, with a link to the full notes. `taskless check` adds one sentence to its out-of-date notice with the number of breaking changes. The list comes from the newer version's npm manifest, in a new `tasklessChanges` field, and covers every release you skipped. When it cannot be read, both print what they printed before. `CI` and `NO_UPDATE_NOTIFIER` turn it off along with the rest of the version check.
- 1504e68: `taskless check` no longer prints "Vale did not check N file(s)" for `.xml` and `.dita` files that no Vale rule covers. The notice now names only files a rule's `.vale.ini` matchers reach, so a project whose rules target `*.{js,ts}` is not told about its XML.
- 992265d: The agent recipes now say how to suppress one finding. `taskless agent check --section=suppressing-a-finding` gives the comment, where it has to go, and the file types where none works. `--section=engine-directives` covers `ast-grep-ignore` and the `vale <id>.<id> = NO` / `= YES` pair, which keep working. `create-sg-rule`, `create-vale-rule`, `create-runtime-rule`, `ci` and `hooks` name the comment at the point where a finding comes up.

  The `hooks` recipe also covers `check --diff --changes-only`, for a repository whose files already hold many findings, and what it misses.

- a31f116: `check` now reads one comment that ignores a finding, whichever engine its rule uses: `// taskless-ignore: <rule-id>`, in the file's own comment syntax. It covers its own line, or the comments and line of code directly below it. `taskless-ignore-file: <rule-id>` covers the whole file. A rule id is required, several are separated by commas, and a reason can follow `--`.

  It works for ast-grep, Vale and runtime rules, including where the engines' own comments do not: above a JSX element, in Markdown for an ast-grep rule, and in code comments for a Vale rule. A run that ignored something prints how many findings, and `check --json` lists them in `suppressed`. A comment that ignores nothing is reported as an `unused-suppression` hint, which never fails a run. `ast-grep-ignore` and the Vale pair keep working.

  When you are logged in, the run report sent to your organization also counts ignored findings per rule. It carries the rule id and the number, never the file, line or reason.

- 1a7fb19: `check` can now ignore a rule over a run of lines: put `// taskless-ignore-start: <rule-id>` above it and `// taskless-ignore-end: <rule-id>` below it, in the file's own comment syntax. It works for ast-grep, Vale and runtime rules. Both comments need a rule id, several are separated by commas, and a reason can follow `--` on the start. Regions for different rules may overlap.

  A start with no end ignores nothing, so a forgotten end never hides the rest of a file. It is reported as an `unused-suppression` hint, as are an end with no start and a pair that ignored nothing. A line that either comment shares with code stays reported. `taskless-ignore` and `taskless-ignore-file` work as before.

- 72834f3: The install notice, `agent init` and both READMEs no longer call telemetry anonymous. They now say that events carry your GitHub owner name and, when you're signed in, your account id; the READMEs also list the organization id and the random per-machine id. What is collected and how to opt out have not changed.

## 0.14.1

[Compare with v0.14.0](https://github.com/taskless/cli/compare/v0.14.0...v0.14.1)

### Patch Changes

- a81dc1c: Update the bundled ast-grep to 0.51.4 (from 0.51.3). Only `Markdown` rules report differently. A heading pattern such as `# $T` now reports just the `#` and binds nothing to `$T`. An inline pattern such as `[$T]($U)`, which used to match nothing, now matches any line with the same punctuation in the same order, whether or not it holds a link. `taskless agent update` names both, and `taskless agent create-sg-rule` gives a kind-based heading rule that reports the whole heading.
- 6d0719d: Publish the ast-grep rule JSON Schema as `@taskless/cli/ast-grep-rule-schema`, importable from a Worker. `astGrepRuleJsonSchema` is the schema `validate` applies, with the `sg-regex-needs-kind` constraint as `if`/`then`; `upstreamAstGrepRuleJsonSchema` is ast-grep's own schema verbatim, for tooling that cannot read `if`/`then`, and `findRegexWithoutKind` checks the constraint it drops. `withTasklessConstraints` adds the constraints to a schema, and `AST_GREP_VERSION` names the ast-grep release both come from.
- 939bb66: The ast-grep rule schema now comes from one zod schema, generated from ast-grep's `rule.json` with every upgrade. `validate` parses with it, and the JSON Schemas `@taskless/cli/ast-grep-rule-schema` publishes are compiled from it with ast-grep's definition names intact. The entry also publishes the zod schemas (`astGrepRuleSchema` with the Taskless constraints, `upstreamAstGrepRuleSchema` without) and the `AstGrepRule`, `SerializableRule` and `Relation` types.
- f8cc719: A logged-in `taskless check` reports each run to the organization the token belongs to, so it can see what its rules catch. The report holds the `check --json` `summary` (finding counts per rule, by severity and file count), the rule count, the exit code and duration, the commit and branch, whether the run was in CI, and whether `--diff` or `--rule` narrowed it. It never holds a path, code, or a finding's message. It is not telemetry, so `TASKLESS_TELEMETRY_DISABLED` and `"telemetry": false` do not stop it; logged out, or with `--local`, nothing is sent. Sending is best-effort and bounded to a few seconds: a failure never changes `check`'s output or exit code.
- c01fb2d: `taskless check --strict` exits 1 when a rule did not run. Without it, runtime rules skipped because the run is logged out, the Taskless service is unreachable, or the rule was not verified are reported and leave the exit code at 0, and so are Vale rules on a machine with no Vale binary. With it, each is named in the output and in `failures` under `--json`. Use it in a pipeline that sets `TASKLESS_TOKEN`, so a missing secret fails the job instead of passing it. Static rules that ran unverified do not count as skipped, and the default is unchanged.
- 0e85ff0: `@taskless/cli/prompts` breaks a recipe into named, nested pieces that a host can reuse, replace or remove. The header, each section, each marked passage and each shared passage is a piece. `getPrompt(topic, { pieces: { header: "", steps: { learnFormat: "…" }, readingKinds: "" } })` changes a recipe in place, with a string, a function, or an object that goes inside. `getPiece(file, slot?, raw?)` returns any piece on its own, `listPieces(file)` names them, and `values` renders raw text.

  This replaces the Boolean options and the instruction accessors. To update:
  - `header: false` is `pieces: { header: "" }`.
  - `mechanics: false` is gone. Replace or remove the pieces that name a command.
  - `directive: true` is gone. Append to the header with a `header` function.
  - `anonymous: true` is `variant: "local"`.
  - `getInstructions(topic).text` is `getPrompt(topic)`.
  - `getRawInstructions(topic)` is `getPiece(topic, undefined, true)`, rendered with `values` where `defaults` was.

  Every passage in `create-sg-rule`, `create-vale-rule` and `route` that only a local agent can follow sits in a piece a host can remove, and a test keeps it that way. `route` now names other recipes by topic, with the command that fetches one given once.

- 1137ff3: `taskless report` keeps its problem counts in a repository that has unused `ast-grep-ignore` comments. ast-grep answers such a comment with an `unused-suppression` hint of its own, including when the comment names a rule Taskless does not run, and one hint used to drop every count from the report. The hints are no longer counted or treated as an unknown rule.

  When a report does have no counts, the summary printed after publishing now says so, and why when the reason is known, instead of leaving the line out.

- 88902c0: `taskless rule list` prints the rules in a project: each rule's id, its engine, and its directory. With `--json` it prints `{ success, rules: [{ ruleId, engine, path }] }`, and `path` is what `validate` and `verify` take. It reads the disk only, so it needs no login or network. A project with no rules gets an empty list, and one whose `.taskless/` is older than the CLI is told to run `init`.
- 790bfa7: A command the CLI does not have, such as `taskless rule bogus`, is now reported as a usage error. The message names the commands that do exist, the usage of the command you reached is printed, and `--json` gets an `INVALID_INPUT` envelope on stdout. It used to print only ``Unknown command `bogus` ``, with nothing on stdout even under `--json`. A command group run with no command, such as `taskless rule`, is answered the same way. The exit code is still 1.
- f3d6d01: Update the bundled Vale to 3.31.0.

  **Check your Vale rules when you upgrade.** Vale now refuses a rule that is missing a field its check needs, such as `tokens` on an `existence` rule, and reads those fields in lower case only, so `Tokens:` no longer counts. One refused rule stops every Vale rule in the project from reporting. `taskless validate .taskless/rules/vale` names the field and the fix, and `taskless agent update` has the full list under "Migrating to 0.14.1".

  `validate` now also accepts what Vale 3.30 and 3.31 added: `max` and `min` on a `metric` rule, `params` on any rule, `setup` and `timeout` on a `script` rule, the `meta` scopes, and scopes that read one part of the markup, such as `raw & url`.

- 2abd74b: Update the bundled Vale to 3.32.0.

  No Vale rule needs to change. A `spelling` rule no longer reports identifiers inside code comments. `validate` now accepts `scope: comment.doc`, new in this release, which selects documentation comments such as `/**` in JavaScript or `///` in Rust. A `metric` formula can also count writing habits such as `semicolons`, `em_dashes` and `contractions`.

- 2b05a6f: The bundled Vale now comes from Vale's own npm packages, `@vale-cli/vale-<os>-<cpu>`, instead of the `@taskless/vale-<os>-<cpu>` copies this project used to publish. The Vale release is unchanged and the binaries are byte-identical, so rules report what they did before. If your registry or firewall allows packages by name, allow the `@vale-cli` scope. `@taskless/vale-grammars` is still ours and is still installed.

## 0.14.0

[Compare with v0.13.8](https://github.com/taskless/cli/compare/v0.13.8...v0.14.0)

### Minor Changes

- a13592d: `check --diff` scopes a check to the files a unified diff changes. Pipe one in (`git diff --staged | taskless check --diff`), or name a file with `--diff=<file>`; the value only ever follows `=`, so `check --diff src/a.ts` reads `src/a.ts` as a path and refuses the pair. Every file the diff adds or modifies is checked whole, including lines it did not change. Deleted files are skipped, and files under `.taskless/` or `.git/` are never checked from a diff, so a change that only adds a rule no longer fails on the rule's own `tests/fail` fixtures. An empty diff exits 0 having checked nothing; input that is not a unified diff, a terminal on stdin, and a diff combined with paths are refused with `INVALID_INPUT`. The CLI runs no git: the `ci` and `hooks` recipes give the command that produces the diff (`git diff --no-ext-diff --no-color --relative ...`), replacing the `$(git diff --name-only ...)` expansion they used before.

  **Breaking: every flag that takes a value now takes it only as `--flag=value`, and `-d` is removed.** Update calls such as `--dir /path` to `--dir=/path`, `-d /path` to `--dir=/path`, `--rule no-eval` to `--rule=no-eval`, `--from request.json` to `--from=request.json`, and likewise `--section`, `--resume`, `--timeout`, `--range`, `--lang`, `--delete` and `--tool`. The old spelling is refused with `INVALID_INPUT` before the command runs, and the message names the `=` form, so nothing changes behavior silently. One spelling means no flag ever consumes the token after it, so a positional path can no longer be mistaken for a flag's value, and a value that begins with `-` (`--rule=-x`) is unambiguous. Boolean flags such as `--json` are unchanged. Recipes, the installed skill and the CLI's own messages use the new spelling; CI and hook files the `ci` and `hooks` recipes generated use positional paths, `--json` and `--diff`, and need no change unless a value flag was added to them by hand.

### Patch Changes

- c833465: `validate` trap notices can now be acknowledged per rule. Each ast-grep authoring-trap notice has a stable id (`ellipsis-before-comma`, `comma-before-ellipsis`, `sibling-without-stopby`, `descent-without-stopby`, `awaited-generic-callee`), and a rule that lists one under `metadata.taskless.acknowledge` stops drawing that notice while every other notice on it still prints. `validate --json` and `verify --json` report what was silenced in a new, always-present `acknowledged` array, and an unknown id draws a notice of its own. The `create-sg-rule` and `validate-rule` recipes document the ids and when to acknowledge one.
- dfdcf8a: `check --anonymous` no longer prints "Rules were not verified" on every run in a project with no runtime rules. The flag already asks for an unverified run, so the notice only repeated it back into every local and CI log. Static rules still run unverified exactly as before. A project with runtime rules keeps the notice, since it is what says those rules were skipped, and every other unverified cause (no token, no repository URL, a reconcile that cannot complete) still prints its notice and remedy.
- 0dc4f15: The `check` agent recipe (topic v12) now documents `--rule <id>`, which has existed since 0.11.3: it runs only the named rule, repeats (`--rule a --rule b`), and works with `--json` and `--summary`. For a large repository the recipe gives the order to use: `check --json --summary` to see which rules fired and how often, then `check --json --rule <id>` for one rule's findings, so an agent never has to read or filter every finding to see where one rule fired.
- 7574be5: golangci-lint now has its own `create-legacy-rule` recipe and a paragraph in `route`, naming `forbidigo` and `depguard` as the catch-alls to check first and saying where settings go in a v1 and a v2 config. Detection itself was already in place; an agent in a Go repository previously got only the generic recipe for it.
- 18cf36d: Onboarding now reads Gemini CLI's `GEMINI.md` as an agent-memory source, including nested copies and any file `context.fileName` in `.gemini/settings.json` renames it to, and the report credits it under `agent-files`. Install detection of Gemini CLI from `GEMINI.md` or `.gemini/` is now covered by tests.
- 3666da2: `init` now tells you which ignore entries your formatter and linters need for Taskless's files. A formatter used to rewrite the files `init` owns (`.taskless/bin/cli.mjs`, `taskless.json`, the skill file), and a type-aware linter failed on rule fixtures, until each was excluded by hand. For each of prettier, eslint, biome, oxlint, ruff and black that it detects, `init` prints the file to edit and a snippet in that tool's syntax, and `init --json` carries the same list as `ignores`. It never edits those files itself, and a tool whose config already mentions `.taskless` is not named again.
- a1513a3: `--local` is the new name for `--anonymous`. It runs a command in local mode: no Taskless API call, no auth lookup, and only rules that can run without the service. `--anonymous` keeps working as an alias on every command, so existing scripts, CI configs and git hooks need no change, but docs, recipes and the Taskless skill now use `--local`, and messages the CLI prints name it (for example the `check` notice now reads "`--local` was set"). `info --json` still reports `authState: "anonymous"` when the probe is skipped.
- 3c9810f: The README now says that answering no to pnpm's prompt to run esbuild's build script is safe when installing with `pnpm dlx`. esbuild's postinstall step only checks its platform binary, and Taskless works without it.
- ef7c341: `taskless report` now names each evidence kind separately in the publish summary (`review comment`, `fix-up commit`, `issue`, `agent file`, `convention`, `doc`, `test`) instead of folding counts into `times in reviews` and `times in conventions`.
- 14fd098: The reference stubs Taskless installs into each tool directory now say that `pnpm dlx`, `yarn dlx` and `bunx` work in place of `npx` when restoring a missing `.taskless/skills/` file. An agent whose harness denies `npx` used to be pointed at a command it couldn't run. The restore command itself is unchanged and still version-free, so stubs don't move between releases. Your next `init` or `update` rewrites existing stubs once to add the sentence, so expect a one-line change in each tool directory's `SKILL.md`.
- 9246c69: Update the bundled Vale to 3.29.0.

  Vale rules now check AsciiDoc (`.adoc`, `.asc`, `.asciidoc`), reStructuredText (`.rst`, `.rest`) and Typst (`.typ`) files. Vale reads them without an external program, so `check` no longer leaves them out of the run with a skipped-files notice, and a rule that reaches them can report findings it did not before.

  LaTeX (`.tex`, `.ltx`, `.latex`) and Markdoc (`.mdoc`, `.markdoc`) are read as markup: prose is linted, and math, `\verb`, comments and code fences are not. A rule that reached `.tex` used to fire on commands and math, so some findings there disappear.

- 7a46d5a: `taskless init` run from a terminal now says it installs without asking and names the command that opens the setup wizard (`npx @taskless/cli` with no arguments), so running `init` to get the wizard back no longer leaves you guessing. Agents, scripts, CI, and `--json` don't see the line. A bare `npx @taskless/cli` in a terminal with `CI` set now says `CI` is why the wizard didn't start, where it used to tell you to run from a terminal you were already in.

## 0.13.8

[Compare with v0.13.7](https://github.com/taskless/cli/compare/v0.13.7...v0.13.8)

### Patch Changes

- 56606a1: `taskless agent <topic>` now prints a long topic as an outline that fits one agent tool call: its steps, then a list of sections it serves on request. Print one with `taskless agent <topic> --section <name>`, or the whole recipe with `--full`. Reference material such as quirk tables, engine reach lists, input schemas and the `update` ledger entries moved into those sections, so an agent harness that cuts long output no longer drops the middle of a recipe. `taskless onboard` and `taskless update` print the same outline. `@taskless/cli/prompts` still renders whole recipes.
- cbc4187: New `taskless ast <file>` prints a file's named-node AST, parsed by the bundled ast-grep as the language the file's extension resolves to, so every kind it shows is one a rule's `kind:` accepts. `--range <line>[:<line>]` cuts the tree to the nodes on those lines, `--lang` overrides the language, and `--json` emits the tree as data. `create-sg-rule` now sends authors to it for kinds instead of to ast-grep's `--debug-query`, which left agents hunting for an ast-grep binary.
- 9efeb26: Update the bundled ast-grep to 0.51.3 (from 0.51.1).
- ac64849: `check --json` now carries a `summary`: total findings, distinct files, counts by severity, and one entry per rule that fired, keyed by `engine` and `ruleId`. The new `--summary` flag returns only that summary (under `--json` it omits `results`), so an agent can measure a whole repository in one call whose output stays small; without `--json` it prints per-rule counts. Findings from `check --json` and `verify --json` now share one schema, published as `findingSchema` from `@taskless/cli/schemas` alongside `checkOutputSchema`.

  Patch: the package is 0.y.z and the change is additive. `results` and every existing key are unchanged unless you pass the new `--summary` flag, so no existing consumer has to react.

- 5c037f7: `taskless detect` now recognizes Dart and Flutter repositories and a C# repository's own Roslyn analyzers. Dart comes from a `pubspec.yaml`, and the new `dart-analyzer` linter from an `analysis_options.yaml`, a `lints`, `flutter_lints` or `very_good_analysis` package, or a CI or hook command that runs `dart analyze` or `flutter analyze`. The new `custom-analyzer` linter comes from a `ProjectReference` with `OutputItemType="Analyzer"` in a project file, `.props` or `.targets`; its evidence names the referenced project, and its `customRules` counts the `[DiagnosticAnalyzer]` classes in it.
- 3b6141a: On a Node older than the CLI needs (`>=22.22.0`), Taskless now stops with `Taskless needs Node >=22.22.0, you have 20.19.0. Install a newer Node and run it again.` and exits 1, instead of crashing with an unrelated `SyntaxError` about `globSync`. This holds for `npx @taskless/cli` and `pnpm dlx`, whose `bin` is now a small shim that checks the version before loading the CLI, and for the project launcher (`.taskless/bin/cli.mjs`), which checks before installing a version and before running one. Launchers pick this up when `init` rewrites them. The `ci` recipe now says the job needs Node 22.22 or later.
- 05b7fd4: Onboarding now covers a busy repository's whole review window. The review-comment source names the 1000-result cap of `gh pr list` and `gh search`, gives ready commands to count the window, list it by date range, and fetch every inline review comment since the window opened through `gh api --paginate`, and says to sample evenly across the window rather than read the newest pull requests. GitLab gets the same whole-window guidance through `glab api --paginate`. The scan step now has the agent record each counted comment under its candidate while mining, so `surfaced` comes from that record instead of a second read.
- 4214b1d: `taskless report` now credits a rule's evidence beyond review comments. The facts file takes optional `sources` and `evidence` on every rule: the kinds of source the rule came from (`agent-files`, `conventions`, `docs`, `tests`, `reviews`, `commits`, `issues`) and how many times each one called for it. The CLI passes them to tskl.es unchanged, and refuses by rule and field what tskl.es would refuse. The publish summary gives each rule its totals, "N times in reviews" and "N times in conventions", as the report page does. Onboarding now tallies these while it mines, so a rule chosen from repeated fix-up commits, docs or tests no longer publishes as raised in zero reviews. Facts without the new fields publish exactly as before.
- a64ff5c: `route` (topic v11) and `onboard` (topic v12) now give one answer to "may I ask the user here?". `route` says that a recipe which limits questions, such as `onboard`, overrides its step 7 choice between a local rule and a generation, its clarifying question when two destinations fit, and its failure fallback's confirmation. `onboard` says what to do at each of those points instead: write the local rule, or skip the candidate and name it beside the report summary. Previously an onboarding agent could read `route` as permission to ask questions that `onboard` forbids.
- 0ca2af8: `sg-regex-needs-kind` now lives in the ast-grep rule schema. The schema the CLI publishes states the pairing as `if`/`then` on every rule definition, and `validate` reports it from the schema layer with the same paths, so a schema-aware tool flags exactly what `validate` refuses. Every `regex`, at any depth, is covered: `rule`, `constraints`, `utils`, every `any`/`all`/`not`/`has`/`inside`/`precedes`/`follows` sub-rule, and the rarer positions (`stopBy`, `nthChild.ofRule`, utility arguments, `fix.expandStart`/`expandEnd`, rewriters). A sibling `any:` whose every branch sets a `kind` now anchors the regex, so a constraint no longer has to be split into one branch per kind, and an `all:` with one branch that sets a `kind` counts too. The message says how to find the kind, and it is reported even when another field also fails the schema. The `create-sg-rule` recipe (topic v15) lists the rule under Quirks.

  `validate` now notices a `has` or `inside` that declares no `stopBy`, as it already did for `follows` and `precedes`. Both default to looking one level (direct children, direct parent), so an exclusion such as `not: { inside: { kind: try_statement } }` silently stops excluding anything nested deeper. A relation that names a `field` is left alone, and `stopBy: neighbor` silences the notice where one level is what you mean. The `create-sg-rule` Quirks list has the matching entry.

- e30890c: Say how to show that a rule's scope excludes a path. The fixture layout in every authoring recipe, and `create-sg-rule`, now explain the working pattern: put the excluded file in a `pass/` case beside a clean file the scope admits. When `verify` rejects a `pass/` case because the scope excluded every file in it, the error now suggests the same thing alongside moving the fixture.
- 77ba161: Update the bundled Vale to 3.27.0. No rule reports anything different.

  Vale 3.27.0 ships the grammars it uses to read comments in source code apart from its binary. They now arrive as `@taskless/vale-grammars`, pinned with Vale and installed with the CLI, and every Vale run uses them. Without them, Vale 3.27.0 would lint linter directives such as `//nolint` as prose and skip one-line CSS comments.

  A `config/grammars/` directory inside `.taskless/rules/vale/` is now refused by `validate` and `check`, under the new `vale-tree-no-grammars` constraint, because Vale would read grammars there ahead of the pinned ones. A `VALE_GRAMMARS_PATH` set in your shell is likewise ignored. `@taskless/cli/node/runtimes` also exports `resolveValeGrammars`, so a verifier can run Vale rules with the same grammars.

- 677ce32: The installer's offer to commit the Taskless files no longer looks hung while your git hooks run. git now runs in your terminal exactly as if you had typed `git commit`, so hook output, prompts and interactive displays (lefthook, husky, pre-commit) show as they would normally, and the installer says the hooks are running before it starts. When the commit does not go through, because a hook refused it or you pressed Ctrl-C, the installer asks whether to try again, commit without running git hooks, or leave the commit to you. It never skips your hooks unless you choose to, and the install and the onboarding prompt survive either way. A cancelled install now tells you to run `npx @taskless/cli` with no arguments to try again, instead of `init`, which installs without prompts and never reopens the installer.

## 0.13.7

[Compare with v0.13.6](https://github.com/taskless/cli/compare/v0.13.6...v0.13.7)

### Patch Changes

- d72da19: Update the bundled ast-grep to 0.51.1 (from 0.51.0).
- a6b9f97: When the Taskless service no longer supports the running CLI version, every command that talks to it now says so and tells you how to upgrade, instead of reporting a network failure you might retry. Under `--json` the failure is the new code `CLI_UPGRADE_REQUIRED` rather than `NETWORK_ERROR`, and `check` names the upgrade as the reason it could not verify rules.

  `taskless info` now reports whether your token actually works. The JSON carries a new `authState` field (`authenticated`, `rejected`, `unreachable`, `upgrade_required`, `none`, or `anonymous` when `--anonymous` skips the check), and `loggedIn` is `true` only when the service accepted the token. Previously a rejected or expired token, or an unreachable service, still read `loggedIn: true`, and the human output said "not logged in" for all of them. It now says which one happened and what to do.

  A stale or missing Taskless skill is now reported in a project with no detected agent harness directory (no `.claude/`, `.codex/`, `.gemini/`, and so on), where the skill is installed to `.agents/`. Before, `agent ok`, `check` and `info` said nothing about the skill there, however old it was.

- c26373b: `taskless check` now fails when the Taskless service no longer supports the CLI version, the same way it fails on a rejected token. Before, the run degraded to an unverified scan and exited 0 with only a notice, so CI stayed green while no rule was verified. An unreachable service still does not fail the run.
- 8d20d8b: `taskless check` no longer reports green when enforcement did not run, and no longer runs an engine binary of the wrong version.
  - **A rejected token fails `check`.** When the rule service rejects the token (a revoked or mistyped `TASKLESS_TOKEN`), `check` still runs static rules unverified and skips runtime rules, and now exits 1 with a failure saying authentication was rejected. A rule service that cannot be reached stays non-fatal, so a Taskless outage does not turn CI red. (#655)
  - **An edited runtime rule fails `check`.** A runtime rule whose signed files changed is answered `unsafe` and does not run, and now fails the run like an edited ast-grep or Vale rule does: the message moves from `notices` to `failures`. Restore it with `taskless rule restore <id>`. (#655)
  - **`check` and `verify` refuse an `sg` or `vale` binary of the wrong version.** When the pinned platform package is missing and the CLI would fall back to a binary from `node_modules/.bin` or `PATH`, it now reads that binary's `--version` and refuses with a new error code, `ENGINE_BINARY_MISMATCH`, when it differs from the engine version this CLI bundles, naming the binary's path and version. Pass `--allow-version-mismatches` to run it anyway. (#650)
  - **`check --json` integrity entries are typed per verdict.** Each `integrity` entry now carries only its own verdict's fields: `files` on `unsafe` (always) and `unknown` (for a copy), `revisionId` on `missing`, and `copyOf` on `unknown`. The output itself is unchanged; the CLI now refuses to emit an entry that mixes fields from two verdicts, so a consumer can branch on `verdict` and rely on what it finds. (#647)

- 0fd5c8a: `taskless detect` reads two more places where a repository already keeps its lint setup.
  - ESLint rule directories (`eslint-rules`, `eslint-local-rules`, `tools/eslint-rules`) are now found beside every ESLint config, not only at the repository root. A root run on a repository whose ESLint setup lives in `dashboard/` now counts the rules in `dashboard/eslint-rules` and reports that directory as a rule style, matching what a run from `dashboard/` already reported.
  - Plain hook scripts in a tracked `.githooks/` directory are reported under `hooks` as `githooks`, with each script as evidence, and a linter those scripts run counts as detected. `core.hooksPath` is not read, since a fresh clone does not carry it. `taskless init` also checks these scripts for stale Taskless CLI pins.

- 374a7b6: `taskless detect` now recognizes C# repositories and the Roslynator, StyleCop and SonarAnalyzer analyzers. C# comes from a `.csproj`. Roslynator comes from its NuGet packages in an MSBuild file, `packages.config` or `dotnet-tools.json`, its keys in `.editorconfig` or `.globalconfig`, a `.roslynatorconfig`, or a CI or hook command that runs it. StyleCop and SonarAnalyzer are each reported as their own linter, from their NuGet package, their config file, or their diagnostic ids.
- a4e68ba: A project installed with a local development build of the CLI no longer refuses the nightly and release builds afterwards. The CLI now knows whether it is a release, a nightly or a development build from how it was built, instead of guessing from its version number, and the version recorded in `install.launchers` is the one each project launcher and the version check use. Install advice about pinned CLI versions no longer suggests a nightly version that was never published.

  The `.taskless/` scaffold advances to version 13. Its migration moves a version recorded only as `install.cliVersion`, by a CLI that predates `install.launchers`, into `install.launchers`, so the CLI and the project launcher read that field alone. Run `init` to apply it. A CLI older than this release refuses a migrated project as newer than it understands, so update any pinned CLI in CI along with the migrated files.

- 92f4868: `auth logout` now cancels an interactive `auth login` that is waiting in another shell. Before, approving that login afterwards saved a token and logged the repository back in. The waiting login now fails with `AUTH_REQUIRED` and saves nothing, and finishing an interactive login no longer deletes a `--json` login another process started meanwhile. When an interactive login's code expires, it is now reported the same way as under `--json` (`AUTH_EXPIRED`, not `NETWORK_ERROR`), and the message says to run `auth login` again for a new code. A failed interactive login (expired, denied, or a failed request) now prints its error once rather than twice.
- 8cd0269: `taskless report --from` no longer loses a published report's delete URL when its local record cannot be written. Two publishes in the same second used to collide on the record's file name, leaving the second report live for 30 days with no way to delete it. A taken name now moves to a `_2`, `_3`, … suffix, which `--delete` accepts. If the record still cannot be written, the command exits with `REPORT_RECORD_FAILED` and prints the report's URL and delete URL, which the `--json` envelope also carries as `url` and `deleteUrl`.
- 841d046: `auth login --json` no longer logs a repository back in after `auth logout`. A step that was waiting on approval when you logged out now stops with `AUTH_REQUIRED` instead of saving the token or writing the pending login back to disk.

  `auth login --json` also keeps polling when the service asks for an interval longer than one step's 45-second wait. Each step now polls at least once, where before every step returned `pending` without polling until the code expired.

  The `cli_authenticated` telemetry event is now sent under the account that just logged in, with its organization, and the device's earlier anonymous events are linked to that account. Before, it was sent under the anonymous device id.

- 666ffe5: `rule create` and `rule improve` no longer leave part of a request on disk when one of its rules is refused. Every rule a request produced is now checked (its engine, its paths, and whether its file set is complete) before the first is written, so a refusal leaves `.taskless/rules/` as it was. Under `--json`, these refusals now report `RULE_GENERATION_FAILED` or `RULE_UNSUPPORTED` instead of `INTERNAL_ERROR`.

  An IO failure while the rules are being written (a full disk, a directory the CLI cannot write to) no longer leaves the earlier rules on disk either: every rule is staged under `.taskless/` first and moved into place afterwards, and a failure part-way moves back any rule already replaced, so `.taskless/rules/` is left as it was and the command reports `RULE_GENERATION_FAILED`.

- 08e3b3e: `taskless onboard` and `taskless report` no longer migrate `.taskless/` as a side effect. On a project whose scaffold is behind the CLI they now refuse with `SCAFFOLD_MIGRATION_REQUIRED` and ask you to run `taskless init`, the same way `check`, `validate` and `verify` do. Before, fetching the onboarding recipe or drafting a report could move and delete tracked files under `.taskless/` without saying so. A project with no `.taskless/` yet is set up exactly as before.

  `taskless rule create`, `rule improve`, `rule restore` and `rule rollback` refuse the same way, before contacting the service. Before, they migrated a behind scaffold on the way to writing the rule.

- fe80381: Recipe fixes for agents and for `@taskless/cli/prompts` consumers:
  - With `mechanics: false`, the `create-sg-rule`, `create-vale-rule` and `create-runtime-rule` prompts now cite other recipes by topic name, as `route` already did, instead of as `<taskless-cli> agent <topic>` commands a caller with no CLI cannot run.
  - The custom-rule threshold the legacy-rule recipes and `route` quote now comes from the same constant the detector uses, so the two cannot disagree.
  - `getRawInstructions` now also returns `defaults`, the package's value for every variable in the template. Render with `sprintf(text, { ...defaults, ...yourValues })` and supply only what you know better; `sprintf(text, defaults)` alone gives `getPrompt`'s text.
  - `create-runtime-rule` now covers four ast-grep capture gotchas: `TypeScript` and `Tsx` are separate languages, `foo($A, $$$)` does not match a one-argument call, and where a chained-call or `jsx_text` match starts. The reference runtime rule also captures `.tsx` files and its `Match` type declares `text`.

- 3c66641: Fix three places where `update` and `agent ok` gave the wrong reconcile advice.
  - `update --rules` from an older nightly of the same release no longer rewinds the recorded reconciliation and engine versions; it refuses and says to upgrade. It also refuses when the project's rules are recorded against newer engines than this CLI bundles. `info --json`, `init --json` and `update --json` now list those engines under `reconcile.enginesAhead`, so they explain why `check` refuses instead of reporting nothing due.
  - `update --json` on a project whose `.taskless/taskless.json` cannot be read now exits 1 with a `SCAFFOLD_MANIFEST_UNREADABLE` error envelope, instead of reporting `ok: true` with nothing due. In a directory with no `.taskless/` it reports `reconcile.required: false`.
  - `agent ok` no longer tells the agent to hold the rules step back for "a newer CLI" when only the skill needs reinstalling. With no CLI upgrade owed, it tells the agent to apply the rules step now.

- 17bfded: `taskless init` now puts back a Taskless allow rule that was removed from a harness permission file (`.claude/settings.json`, `.cursor/cli.json`, and the rest) by a hand edit, a revert, or a merge. Previously the install trusted its own record over the file, so a removed rule stayed removed and the wizard showed no edit. A permission file that was deleted is recreated with the rule.
- 30db133: `taskless rule restore` and `taskless rule rollback` no longer leave a half-written rule when a write fails part-way, for example on a full disk or an unwritable file. The rule is written in full under `.taskless/` first and then moved over its directory, and a failed move puts the previous version back, so `.taskless/rules/` is left as it was. Under `--json` that failure is now `RULE_RESTORE_FAILED`, and a served rule that cannot be written is `RULE_RESTORE_MISMATCH`, rather than `INTERNAL_ERROR`. The rule directory is replaced as a whole, so files the served rule does not include no longer survive a restore, and the "stale entries could not be removed" notice is gone.
- 70321e8: `agent route` no longer reads as though a detected linter is missing. It now names every detected tool that can host a rule, and Oxlint gets its own `create-legacy-rule --tool=oxlint` guide.
- 4637786: `taskless rule create` and `taskless rule improve` no longer report success for a request that delivered nothing. A request that ends in `pr`, `merged` or `closed` (the pull-request delivery path, reachable through `--resume`), in a status this CLI does not know, or with no status at all, now fails with `RULE_GENERATION_FAILED` and a message naming the state, instead of printing the success envelope with `rules: []` and exiting 0.

  Waiting on a request is also sturdier. The poll understands the service's `pushing` step and prints its own progress line for it, and a status the CLI does not know is now waited on rather than treated as final, so a step the service adds later does not end the wait early. The wait now has a 30-minute ceiling: a request that has not finished by then fails with `NETWORK_ERROR`, naming the last status and the `--resume` command that keeps waiting on the same request.

- d1a2af2: `verify --json` now reports a `status` on each rule: `passed`, `failed`, `not-run` (the rule failed before its tests ran) or `refused` (the execution policy declined to run them). Branch on it instead of combining `ok`, `ran` and `refused`, where reading `ok` alone could report a rule that never ran as passing. The change is additive: `ok`, `ran` and `refused` are still reported and are now derived from `status`, so they always agree with it. `validate` runs no tests and does not report `status`.

## 0.13.6

[Compare with v0.13.5](https://github.com/taskless/cli/compare/v0.13.5...v0.13.6)

### Patch Changes

- ea2b361: Fix the upgrade steps `agent ok` and `check` print. They told you to run the CLI with no arguments, which only installs from a terminal: anywhere else it printed the topic index and changed nothing. They now name `init`, which works in both.

  Your agent now finishes the job after you upgrade. Moving the CLI stays yours to do, and once you have, the agent applies the rules instructions itself instead of handing them back. On a project launcher run, the upgrade step now names `npx` rather than a placeholder.

  `agent ok` also offers the upgrade the way your harness runs it: with the `!` prefix in the Claude Code CLI, OpenCode, Codex, Gemini CLI, and Devin, and with `/shell` in Cursor. Another terminal is always offered, and it's the only offer when the harness isn't recognized.

- 2614cf0: Stop telling a new project its rules are out of date. Installing from the terminal never recorded that a new project had nothing to reconcile, so the first `agent ok` during onboarding asked for `update --rules` on a project with no rules. Installing now records it, and upgrading clears the message on any project that already has it and still has no rules.
- 6a09da2: Ask separately before changing your global agent settings. The installer now explains why it wants an entry in `~/.claude/settings.json`, shows the exact text, and defaults to no. Saying no still installs Taskless; your agent may just ask you to approve Taskless commands more often.
- 226e590: `verify` no longer reports success when a rule did not run. It used to exit 0 and print `ok: true` when a runtime rule's fixtures were skipped for want of `--dangerously-run-scripts`, so CI and agents read a rule nothing exercised as a pass. It now exits 2 and reports `ok: false` when nothing failed but a rule did not run, and still exits 1 when a rule failed.

  If a script or hook runs a bare `verify` in a project with runtime rules, it now needs to change: pass `--dangerously-run-scripts` if it should run them, or name `.taskless/rules/sg` and `.taskless/rules/vale`. Pre-commit hooks should do the latter, since `--dangerously-run-scripts` never belongs in a hook.

## 0.13.5

[Compare with v0.13.4](https://github.com/taskless/cli/compare/v0.13.4...v0.13.5)

### Patch Changes

- 2cc82a6: `taskless agent ok` is now a recipe that says whether your Taskless environment is up to date. It still confirms the CLI can run. It checks three things: whether a newer CLI is published, whether the installed skill matches this CLI, and whether the rules owe a reconcile. When all three are current it says "Your Taskless environment is up to date and you can proceed." Otherwise it lists numbered steps with the exact commands that fix each one. The Taskless skill tells the agent to hand those steps to you to run yourself (with `!` in Claude Code, or in another terminal) and to run `agent ok` again once you have. A local `taskless check` adds the same report as a single notice, without changing its results or exit code.

  The newer-CLI check asks only the npm registry, once, with a one-second timeout. It accepts the answer only if it is a strict semantic version, and says nothing if the lookup fails. It is skipped in CI and when `NO_UPDATE_NOTIFIER` is set, and under `NO_UPDATE_NOTIFIER` a local `check` shows no notice at all. `agent ok` reads `.taskless/` but never writes to it.

- ef2744a: Reconcile now tells Taskless whether it is running in CI. Every `POST /cli/api/v2/reconcile` carries `environment: { ci, provider? }`, using the CI detection telemetry already performs (`provider` is the hyphenated name, such as `github-actions`, when it is recognized). The service uses it only to record when a repository last reconciled from CI, which drives the dashboard's "CI set up" indicator; verdicts, entitlements and output are unchanged, and a local run sends `ci: false`.
- 0b41364: The `no-eval-call` entry in `@taskless/cli/reference.json` now flags a call to `eval` with any number of arguments, as its prompt asks, and carries a fail case for `eval()` and for `eval(a, b)`. Previously the reference rule matched exactly one argument, so a rule generated correctly from the prompt, with fixtures on each side of the arity boundary as `create-sg-rule` recommends, was graded against a reference that did not fire on them. The prompt now names the arities it expects. The corpus `version` is unchanged: the shape is the same, only the content of one entry moved.
- 0b2ed45: The `prefer-use-over-utilize` entry in `@taskless/cli/reference.json` now flags `utilized` and `utilization`, as its prompt asks, and carries a fail case for each. Previously the reference rule missed both, so a rule generated correctly from the prompt was graded against a reference that did not fire on those cases. The prompt now names the forms it expects. The corpus `version` is unchanged: the shape is the same, only the content of one entry moved.
- 408b230: Update the bundled Vale to 3.26.0. `.mjs`, `.cjs`, `.mts` and `.cts` files are now read as code, so a Vale rule over them sees comments only, as it already did for `.js` and `.ts`. A phrase in a rule now matches across a line wrap, and a `spelling` rule no longer flags common technical words such as `OAuth` and `npm`.
- 333cc04: `taskless verify --json` now reports every fixture case under each rule's new `cases` array, for `sg`, `vale` and `runtime` alike: `{ name, expected, ok, message?, files? }`, where `name` is the case's path under `tests/` (such as `fail/cast`). A failing case carries the same line `errors` prints for it as `message`, and its files as `files` (project-relative paths, the spelling `findings[].file` uses; a file over 64 KiB or one that is not text is left out). The entries are built from each runner's own per-case verdict, so a consumer no longer has to parse `errors` to learn which case failed. The field is additive: `errors` is unchanged, and `cases` is always present, empty when no case ran (for `validate`, a refused runtime run, or a rule that failed before its fixtures ran). It is also declared in the schema `@taskless/cli/schemas` publishes.

## 0.13.4

[Compare with v0.13.3](https://github.com/taskless/cli/compare/v0.13.3...v0.13.4)

### Patch Changes

- fa2ac04: `taskless check` prints only error-severity findings when `CI` is `true` or `1`, and ends with a count of the warnings, infos, and hints it left out. Pass `--include-warnings` to print them. `--json` output and the exit code are unchanged.
- cf968ff: `taskless detect` now finds a linter the way its ecosystem usually installs or runs it, not only from a dedicated config file, so a repository that lints on a tool's defaults no longer reads as having no linter.
  - **Dependencies** are read from every ecosystem's manifest: `pyproject.toml` dev dependencies (PEP 735 `[dependency-groups]`, which `uv add --dev` writes, `[tool.uv] dev-dependencies`, `[tool.pdm.dev-dependencies]`, Hatch environments, and Poetry groups, which were previously read by group name), every pip requirements file such as `requirements-dev.txt` or `requirements/*.txt`, `Gemfile` gems, `composer.json` `require-dev`, `go.mod` `tool` directives, and `Package.swift` packages.
  - **Config inside a manifest**: `[lints.clippy]` in `Cargo.toml`, a `[flake8]` section in `setup.cfg` or `tox.ini`, and the `prettier` and `stylelint` keys in `package.json`.
  - **A root CI or hook config that runs the linter**, such as a workflow running `cargo clippy` or a pre-commit hook from `astral-sh/ruff-pre-commit`. Being a Rust repository is not on its own evidence of clippy.
  - **New linters**: `standard`, `pint`, and `php-cs-fixer`. ESLint, Prettier, and stylelint gain their TypeScript and other missing config filenames.

- 172f963: Rules for a linter the repository already runs now follow a fixed order. The agent first looks for a rule the linter already ships, checking each tool's catch-all rules by name (`no-restricted-syntax`, `banned-api`, `noRestrictedImports`, and others). It writes a new custom rule in that linter only when the repository already has five or more of its own to model it on. Otherwise the request becomes a Taskless rule. `route` (topic v8) no longer asks the user to choose between a linter rule and a Taskless rule, and it describes each linter `detect` found in the repository. During onboarding (topic v11), the agent only enables rules the repository's installed packages already ship.

  `detect --json` reports `customRules` for ESLint, Biome, pylint, flake8, and Ruff: how many rules the repository wrote itself for that linter, and where they are. A count that cannot be read without running a JavaScript config is reported as `"unknown"`.

  `taskless agent create-legacy-rule --tool=<name>` serves a recipe for one linter, named as `detect` reports it: `ruff`, `eslint` (including typescript-eslint), `biome`, `pylint`, or `flake8`. Each recipe names the tool's catch-all rules, says how to confirm a rule exists in the installed version (`ruff rule`, `biome explain`, `pylint --help-msg`), and covers the traps that make a rule silently not fire, such as Ruff preview rules and ESLint 10's removal of `.eslintrc`. The ESLint recipe also lists eight well-known plugins, each with a docs link. Other tool names fall back to the generic recipe. `ast-grep`, `vale`, `prettier`, and `black` are refused with a pointer to the right recipe. `route` now names the `--tool` command for each linter it describes.

- 5d6da09: A nightly `init` installs beside the release and no longer offers to move `@taskless/cli` pins in scripts, CI, or hooks onto `@taskless/cli-nightly`. It also keeps the release's recorded version when the manifest predates `install.launchers`, so `.taskless/bin/cli.mjs` still has a version to run. A release `init` now retires the nightly: it removes `.taskless/bin/cli-nightly.mjs` and its lockfile, drops the nightly's recorded version and permission rules, and names any `@taskless/cli-nightly` pin left in scripts, CI, or hooks. Any `package.json` dependency on the CLI is now raised for removal in favour of the project launcher, and `pinnedCli` entries carry a `reason`.
- 0fc529b: `taskless init` now says when the project's rules need `update --rules`, on every run rather than only when the CLI version moves, with the same answer as `reconcile` (`{ required, engines, ruleMigrations }`) on `init --json` and `update --json`, and as `rules.reconcile` on `info --json`. Previously, moving between two nightlies of one release that bumped ast-grep or Vale reported nothing to walk, while `check` and `verify` refused with `RULES_ENGINE_MISMATCH` until `update --rules` ran.
- 2ade397: Every rule's fixtures are now case directories under `tests/` for every engine: `tests/pass/<case>/` and `tests/fail/<case>/`. `taskless verify` runs each case through the engine's own check, with the case directory as its root, so ast-grep `files:`/`ignores:` and a Vale rule's `.vale.ini` matchers apply to fixtures the same way they apply to your code. A fixture that only passed because the old runner ignored scope now fails, and the failure says the scope excluded it. ast-grep `valid:`/`invalid:` test YAML and `sg test` are no longer used.

  Run `taskless init` once to migrate. Migration 12 converts `.tests/` into the new layout: each ast-grep snippet becomes its own case, at a path the rule's scope admits, and each Vale document becomes a case named for it. It leaves anything it cannot convert in place and names it. The scaffold version moves to 12, so an older pinned CLI refuses a migrated project with `SCAFFOLD_VERSION_MISMATCH` until it is upgraded. A rule served in the old `.tests/` layout is converted as it is written, so nothing depends on the service changing. The `reference.json` corpus moves to version 4.

## 0.13.3

[Compare with v0.13.2](https://github.com/taskless/cli/compare/v0.13.2...v0.13.3)

### Patch Changes

- fa8b6e9: Update the bundled ast-grep to 0.51.0 (from 0.45.3).

  What a rule author sees:
  - **Haskell rules on `kind: type_synomym` are renamed to `kind: type_synonym`.** ast-grep's Haskell grammar fixed the typo in that kind name, and a rule still using the old spelling fails to load. Because `taskless check` loads every ast-grep rule together, `check` would report the failure and no ast-grep findings at all. `taskless update --rules` now applies the rename itself when it records a reconciliation, naming each file it rewrote. No other Haskell kind or field changed.
  - `taskless update --rules` applies mechanical rule rewrites for the engine versions a project's rules cross, keyed on the engine versions it last recorded rather than on the `.taskless/` layout version, so they never force a scaffold bump. `taskless update --json` lists them in advance. It now refuses with `SCAFFOLD_MIGRATION_REQUIRED` when the layout is behind; run `taskless init` first.
  - `sg` rules can target `Zig`.
  - A rule file ending in a stray `---` no longer stops `taskless check` from reporting any ast-grep findings for the project. ast-grep used to read the empty document after it as a broken rule and abort the whole scan. `taskless validate` still flags the file as multi-document YAML.
  - The `.taskless/` layout does not change, so a pinned CLI keeps reading the project.

- 21594b5: The CLI now runs only as the version a project records, and only on rules reconciled for its engines.
  - **A CLI that is not the version `.taskless/taskless.json` records refuses every command except `init`, `info`, `auth`, and `feedback`**, with `CLI_VERSION_MISMATCH`. That covers npx, `pnpm dlx`, a `devDependencies` install, and any other way of starting it. Run commands through the project launcher, `./.taskless/bin/cli.mjs`, which runs the recorded version, and upgrade by running `init` with the newer CLI. If CI runs a pinned CLI, move the pin in the same commit as the upgrade.
  - **`check` and `verify` refuse rules reconciled against a different ast-grep or Vale**, with `RULES_ENGINE_MISMATCH`, when `rules.engines` names an engine version this CLI does not bundle and the project has rules for that engine. Until now they ran the new engine against rules nobody had migrated. A rule still using a renamed kind could leave `check` reporting no ast-grep findings at all. When the rules are behind, run `update` and then `update --rules`, which applies the rule rewrites and records the bundled engines. A project that never recorded its engines is not affected.
  - `--allow-version-mismatches` skips both refusals, and `TASKLESS_ALLOW_VERSION_MISMATCHES=1` does the same from the environment.
  - npx is now only for installing, upgrading, and logging in (`auth` runs on any version). The `.taskless/README.md` written for new projects runs `check` through the launcher and names `init` for npx and `pnpm dlx`. `init`'s closing line says to run `./.taskless/bin/cli.mjs update` rather than the npx invocation that ran it, and the bare, non-interactive notice sends its reader to the launcher for recipes when the project has one.
  - **An agent can now log a user in.** `auth login --json` is a step an agent repeats until it finishes. The first call returns `{ ok: true, status: "pending", verificationUrl, userCode, expiresAt }` at once. Each later call waits at most 45 seconds, then returns `pending` again, `authenticated`, or an error. A code that expires fails with the new `AUTH_EXPIRED` code, and running it again starts a new login. `auth login --json` used to block silently until approval, which kept the URL from an agent whose tool shows output only on exit. It now prints a success envelope, including `already_logged_in` with its `source`, where it printed nothing. A started login is saved to `.taskless/.auth-pending.json`, gitignored and readable only by its owner, and `auth logout` discards it. `auth login` without `--json` is unchanged.

- 5616253: The setup wizard lists every supported harness by name (Claude Code, OpenCode, Cursor, Codex, Gemini CLI, Crush, Devin, and other Agent Skills harnesses), so you no longer need to know which directory your harness reads. Harnesses found in the project are listed first and pre-checked; harnesses found on this machine come next, unchecked. Installing stays project-local. Checking Codex now also writes its permission rule, even in a project without `.codex/`. Devin is new: it installs into `.devin/` when the project has one, and `.agents/` otherwise.
- 46ca90e: `init` no longer asks to "Remove Taskless from .claude/" when an upgrade only retires a stub there. A directory that keeps its Taskless skill is now described as losing that stub ("Remove 1 stub from .claude/?"). "Remove Taskless from" is reserved for a directory you deselected.
- ffaa50a: The setup wizard now offers to commit what it installed. An agent that works in a git worktree builds it from commits, so until the install is committed it sees no Taskless at all. Choose the suggested message, write your own, or commit it yourself; the commit carries only Taskless's files and leaves anything else you had staged alone. `init` without the wizard says the commit is owed instead.

  The onboard recipe (topic v10) now starts by checking for that case: in a worktree where `.taskless/` was never committed, it tells you to commit `init`'s files in your main checkout and start a new worktree, instead of onboarding into a checkout that has no install.

- 98dfa99: Onboarding now ends its final message with the report link, after the CI offer, so the link is the last thing the user reads instead of scrolling away under the CI pitch.
- f03aee7: `taskless init` and the setup wizard now end with a prompt you can copy. After one line of explanation, `Onboard this project with Taskless` prints alone on the last line, coloured on a colour terminal and plain otherwise, so a triple-click copies exactly the prompt to paste into your AI tool.

  Colour now follows stdout alone. Redirecting output to a file, as in `taskless init > out.txt`, prints it plain even when stderr is still your terminal, so no escape codes land in the file.

- 566b238: Telemetry can now be turned off for a whole project with `"telemetry": false` in `.taskless/taskless.json`. The file is checked in, so this applies to everyone working in the repository, CI included. Like `TASKLESS_TELEMETRY_DISABLED=1` and `DO_NOT_TRACK=1`, it skips the work as well as the send: no client is created and no network request is made. The setup wizard and `taskless init` now say that Taskless collects anonymous telemetry and name all three opt-outs, and `init --json` reports `telemetry: { enabled }` so an agent running the install can pass that on.
- b3aeca1: Update the bundled Vale to 3.24.0.

  Vale 3.24.0 warns about any key it does not recognise inside a matcher, including the `tskl) rule` breadcrumb every Vale rule config carries. The CLI now comments the breadcrumb out of the config it assembles for Vale, so `check` no longer prints one notice per matcher, and a file Vale cannot parse is again set aside with its own finding instead of failing the whole Vale run. Vale's warnings now arrive as one notice each.

  Two findings change for existing rules: C# `// ReSharper disable` and `// NOSONAR` comments are no longer linted, and a word after a link and a non-breaking space is now matched. `update` (topic v18) walks both.

  `validate` and `verify` now reject a Vale rule's `tests:` key. Vale 3.24.0 runs those cases with `vale test`, which Taskless never calls; a Vale rule is verified by its `.tests/pass` and `.tests/fail` documents. `update --rules` moves each case into one of those fixtures for you.

- 85025cb: The setup wizard's output reads as one block per step, and says plainly when the install is left uncommitted.
  - A migration's summary, and the `Created` lines for the project launcher, continue under the step that opened them instead of each starting a new one.
  - The telemetry notice is shown under a "Telemetry Information" heading, one sentence per line, and `init` prints the same lines. It, the README, and the `init` (topic v14) and `feedback-invite` (topic v5) recipes name `TASKLESS_TELEMETRY_DISABLED=1` and the `"telemetry": false` setting as the opt-outs. `DO_NOT_TRACK=1` still turns telemetry off; it is a cross-tool setting, so Taskless no longer advertises it as its own.
  - Cancelling the commit question (Ctrl+C), declining it, or a commit git refuses now closes the wizard with "Taskless is installed, but its files are not committed yet." instead of "Taskless is ready to go.", which read as though the commit had happened.

## 0.13.2

[Compare with v0.13.1](https://github.com/taskless/cli/compare/v0.13.1...v0.13.2)

### Patch Changes

- 9c88f49: The release and a nightly no longer undo each other's permissions. `init` now replaces stale project allow rules only for the package it is installing (`@taskless/cli` or `@taskless/cli-nightly`), and leaves the other package's rules in place. Each package also gets its own Claude Code `autoMode.allow` entry: the release keeps the `Taskless CLI:` label, and a nightly uses `Taskless CLI nightly:`. Neither build reads the other's entry as stale. One time only, the wizard offers to replace an existing `Taskless CLI:` entry that names both packages with the release-only text.
- b222841: `init` now installs a project launcher, `.taskless/bin/cli.mjs` (`cli-nightly.mjs` for a nightly), that runs the CLI version recorded for it in `.taskless/taskless.json`. The installed skill and recipes fetched through the launcher name it instead of a pinned `npx` call, so the skill no longer changes on every release, and every harness's permission file gets a version-free rule for it. The `ci` recipe now generates `node .taskless/bin/cli.mjs check`, with Node supplied by the job, so a repository without a `package.json` can run Taskless in CI. The `hooks` recipe runs the launcher too, instead of adding `@taskless/cli` as a dev dependency. When the launcher started the CLI, the commands it prints for you to run next name the launcher, and `.taskless/README.md` lists it first.

  Each package's Claude Code `autoMode.allow` entry now also covers its own launcher, so one time only, the wizard offers to replace the existing entry. More than one string under a package's label now counts as stale, and the wizard folds them into one. Settings edits are colored as migrations: `ALLOW` green, `REMOVE` uncolored, `REPLACE` yellow, and `SKIPPED` red, which marks an edit you have to make yourself. A missing or stale global entry after `init` prints as a red `SKIPPED (global):` line.

  The launcher no longer runs the CLI through `npx`. The first run of a recorded version installs it into `.taskless/.cache/` with `npm ci`, from a lockfile `init` writes beside the launcher (`.taskless/bin/cli.lock.json`, or `cli-nightly.lock.json`). Later runs start it from there without the network. Each release derives that lockfile from the dependency tree its CI tested, so every machine installs the same versions, `tsx` and `esbuild` included, where a fresh `npx` install resolves whatever their ranges allow that day. Commit the lockfile with the launcher; the cache ignores itself in git, and `init` and the launcher remove versions nothing records any more. The install uses the nearest `.npmrc` at or above the project, so a private registry keeps working. The `ci` recipe now caches `.taskless/.cache` between runs.

- cb82a6e: Every `taskless agent <topic>` recipe now opens with the rule the installed skill already states: run each Taskless command as its own shell call, with nothing chained to it, and write files with your file tools. Agents copy a recipe's own examples, so two that chained a command were rewritten: `check` now runs `git diff --name-only` separately instead of substituting it, and `create-vale-rule` measures one rule with `check --json --rule <id>` instead of piping into `jq`. Every topic version is bumped, so a cached recipe is refetched.
- 4c865ad: Interrupting `taskless check` with Ctrl-C or SIGTERM now reliably removes the run's `.taskless/.run/` directory. Before this fix, a log entry that was still being written could recreate its file mid-removal, and the directory was left behind until a later run swept it.

## 0.13.1

[Compare with v0.13.0](https://github.com/taskless/cli/compare/v0.13.0...v0.13.1)

### Patch Changes

- d4957dc: The Claude Code trust entry now stays current, and Taskless commands stop tripping auto mode by being chained.
  - Running `npx @taskless/cli` with no arguments now offers to replace a `Taskless CLI:` entry in `~/.claude/settings.json` whose text is out of date, under the same one question it asks for every settings edit. `init` still never writes outside the project: it warns, and `init --json` reports the entry as `stale`.
  - The entry also covers a pinned Taskless call when the same command line sets a variable, changes or creates a directory, or redirects the call's output to a file. Every other command on the line is still judged on its own.
  - The installed skill tells agents to run each Taskless command on its own line, and when auto mode refuses one while the entry is already present, to say so rather than asking the user to add it again.

- 58c59cf: The installed Taskless skill now tells agents to run each Taskless command as its own shell call, with nothing chained around it. An agent that wrote `echo ======` between two commands lost the second one in zsh, which treats the separator as an error and drops the rest of the line, so `detect` was skipped without anything reporting it.

## 0.13.0

[Compare with v0.12.0](https://github.com/taskless/cli/compare/v0.12.0...v0.13.0)

### Minor Changes

- 55b82fe: The `/tskl` slash command is removed. `taskless init` no longer installs it, and upgrading removes the copies an earlier install wrote, from `.taskless/commands/` and from each tool's `commands/tskl/`. Other files in a tool's `commands/` directory are left alone.

  What to do: ask your agent in plain language instead, such as "set up taskless" or "add taskless to CI". The Taskless skill picks that up the same way `/tskl` did. The `init --json` envelope drops `commandsInstalled` and each target's `writtenCommands`, and keeps `removedCommands`, which is where the removal shows up.

- 6c661e9: **Breaking: the two rule-checking commands are renamed for the question each one answers.**

  | 0.13       | before 0.13 | question                                                               |
  | ---------- | ----------- | ---------------------------------------------------------------------- |
  | `validate` | `verify`    | Is the rule well formed? Decided from its files alone.                 |
  | `verify`   | `test`      | Does the rule check what you want? Runs `validate`, then the fixtures. |

  What to change:
  - **A call to `taskless test`** fails as an unknown command. Call `taskless verify`. The output is the same.
  - **A call to `taskless verify`** still runs, but it now runs the rule's fixtures as well, so it is stricter and slower. For the old quick check, call `taskless validate`. The JSON envelope is unchanged.
  - **A pre-commit hook installed from the `hooks` recipe** runs `taskless test` and fails after the upgrade until it says `taskless verify`.
  - **The `verify-rule` agent topic** is now `validate-rule`.
  - **The `./schemas` export `verifyTestOutputSchema`** is renamed `ruleCheckOutputSchema`, with no alias. The schema itself is unchanged.
  - **`@taskless/cli/reference.json`** moves to `version` 3. Its shape is unchanged, but `enforcedBy` now reads `"validate"` or `"verify"`, so each value names a different command than it did in version 2. The corpus's own `version` is the signal a consumer should refuse on, not the package version.

  `validate` also catches more on an ast-grep rule:
  - It has ast-grep load the rule on its own, so a `kind` the grammar does not have (a keyword such as `readonly`, a Markdown inline construct such as `link`) is rejected under that rule's name, in ast-grep's own words. Before, it passed and then broke every `sg` rule's report in `check`.
  - A top-level `strictness:` is rejected under the new constraint `sg-no-top-level-strictness`. ast-grep ignores the key there, so the pattern stayed narrowed while the rule read as fixed.
  - It reports three silent authoring traps from `create-sg-rule` as notices, which never fail a rule: `$$$` beside a comma, `follows`/`precedes` without `stopBy: end`, and a callee `regex` that misses awaited generic calls in TypeScript and Tsx.

  `verify` runs an ast-grep rule's fixtures against a config holding only that rule, so another rule ast-grep refuses no longer fails it under the wrong name.

  Installed skills pin their CLI version, so a project keeps the old names until it upgrades, and the upgrade rewrites the skill with the new ones.

### Patch Changes

- ec8ea7a: New `taskless agent ok` topic: it prints one line confirming the CLI can run, through the invocation it was launched with, and does nothing else. The Taskless skill now runs it once per session before any other Taskless command, so a harness that blocks download-and-run commands (Claude Code's auto mode, for one) stops the agent before it starts work rather than partway through. On a blocked command the agent names the exact command in one message and offers three ways forward: it adds an allow rule for exactly that invocation (handing the user the change when the harness blocks the agent's own edit), the user approves it through their agent's permissions command such as `/permissions`, or the user approves every Taskless command by hand in chat. It never proposes an allow rule that wildcards the package name or version, and never asks what the user wants while blocked. A request that names no task, such as "let's use taskless", goes straight to onboarding, so its one question is the only one the user sees.
- 7140552: `check` no longer reports a clean result for paths it never scanned. A path outside the project, existing or not, is refused with `INVALID_INPUT` and exit 1. A path that does not exist is still skipped with exit 0, so raw `git diff --name-only` output can still be piped in, but the skipped paths are now named in a notice (`notices` under `--json`).
- eaa4061: An agent can now send the Taskless team general feedback (`taskless agent feedback`) or a bug report (`taskless agent bug-report`) on the user's behalf, without a GitHub account. Both show the user the exact payload and send only on their explicit yes, and both appear in the `taskless agent` index. A bug report's version information is filled in by the CLI from local state. The invited rule-authoring survey's recipe is renamed to `taskless agent rule-feedback`; its questions, invite, and cadence are unchanged. `feedback send` payloads now carry a required `kind` (`rule`, `general`, or `bug`). With telemetry disabled, nothing is sent and the CLI points to https://github.com/taskless/cli/issues instead.
- 1339697: The rule-authoring recipes now tell the agent where a rule's test cases should come from. `create-sg-rule`, `create-vale-rule`, `create-runtime-rule`, and `improve-rule --anonymous` have it copy cases from real code in the repository before inventing any, and name the cases it invented in its report. They also have it read the linters `detect --json` finds and write cases those linters would accept. Apart from the construct the rule checks, cases stay in the repository's idiom, with no placeholder types such as `Record<string, never>` and no nesting a reviewer would send back. `create-remote-rule` and `improve-rule` apply the same standard to the cases and references they send to the generator. `verify` is unchanged and does not judge fixture style.
- aceb1b9: Claude Code's auto mode can refuse a Taskless command even when the project allows that exact version, because its classifier overrules project allow rules for downloaded code and reads its own exceptions only from your user settings. The setup wizard (`npx @taskless/cli` with no arguments) now lists every settings edit together, as aligned `ALLOW (project):`, `REMOVE (project):`, and `ALLOW (global):` statements, each naming the command and the file, under one question, "Make these changes to your settings?", and on yes adds one entry to the top-level `autoMode.allow` list in `~/.claude/settings.json` (or under `CLAUDE_CONFIG_DIR`). The entry starts `Taskless CLI:`, names no version, and covers a Taskless call only when it names an exact version; it is added once, after `"$defaults"` when `init` creates the list, a later install that finds it leaves it alone, and one that does not offers it again. Only the interactive wizard writes it: the batch `init` never writes outside the project, and instead warns when the entry is missing, naming the file, the key, and the text to add. `init --json` reports it under `globalTrust`. When a classifier does refuse a Taskless command, the skill now tells the agent to stop without retrying and hand you that entry, rather than offering a project allow rule that cannot help.
- 60763fb: The line `taskless init` prints after a successful install now points only at the Taskless skill: ask your AI tool to onboard with Taskless. It no longer mentions `/tskl onboard` or a terminal `onboard` command.
- ff6d75b: Released builds now pin their own version. The installed skill and the `agent` recipes name `npx @taskless/cli@<version>` instead of the unpinned `npx @taskless/cli` or `@latest`, as nightlies already did, so an agent runs exactly the version the project installed. Commands the CLI prints for you, such as an authentication remedy, are pinned the same way. Upgrading is unchanged: re-run `init`. Two places stay unpinned: a reference stub's reinstall line, so stubs do not change on every release, and `.taskless/README.md`, which is written once and read across upgrades.

  `init` now also reports stale Taskless pins in CI and git-hook files (GitHub Actions, GitLab CI, CircleCI, husky, lefthook, pre-commit, and the rest of the files `detect` recognizes) by file and line, through the same notice and `pinnedCli` JSON field as `package.json` pins. It recommends the version to move to and never edits the file.

  `init` now also allows exactly the installed CLI in each agent it installs for, so a harness that gates download-and-run commands lets Taskless through without a prompt: Claude Code (`.claude/settings.json`), Cursor (`.cursor/permissions.json` and `.cursor/cli.json`), OpenCode (`opencode.json[c]`), and Codex (`.codex/rules/taskless.rules`, when Codex is present). Each rule names one version and cannot match another. Every edit is announced, as `Edited <file>` with a green `ALLOW:` line, and the wizard shows it and asks before writing. Each file ends up with exactly one Taskless rule, the installed version's: any other allow rule for `@taskless/cli` or `@taskless/cli-nightly`, whatever version it names and however it got there, is removed and shown as a red `REMOVE:` line. Deny rules and rules for anything else are never touched, and a file that denies the command or does not parse is left alone and reported. `init --json` carries the same edits under `permissions`. Agents Taskless does not install into use per-command approval through the skill.

  The setup wizard's tool list now has one `.agents/` row, labelled with the detected harnesses that read it, such as `OpenCode, Codex, and other .agents harnesses (.agents/)`, instead of separate `Codex` and `Agent Skills` rows. Gemini CLI and Crush are now detected, and install the skill into `.agents/`.

- bf27a23: `taskless report` now assumes 15 minutes and $110 an hour per prevented review comment, replacing 4 minutes and $120. The new figures match the example tskl.es publishes: 15 minutes covers reading the change before writing a comment, and $110 is a $210k engineer's hourly base plus a little overhead. Both remain sliders on the published report.
- 100c1e6: Onboarding now mines commit history for fixes that recur, alongside review comments. In a repository reviewed before its pull requests open, or written mostly by agents, the commits are often the only place a rule-shaped pattern shows up. The report recipe states that only review comments count toward `surfaced`. A fix-up commit, a blame date, or a finding today does not.

  `taskless report` follows the current tskl.es ReportV1 schema, which prices reviewer time, agent tokens, and dollars on the server. The payload no longer carries `projection` or a rule's `complexity`, and the facts file no longer accepts `estimates`. Each Taskless Cloud candidate in the facts now requires `estimatedViolations`, the agent's estimate of how many instances of its pattern are in the code today.

- a36bab1: `taskless verify` (formerly `taskless test`) now says when an ast-grep rule's `files:`/`ignores:` globs match no file in the project. A fixture snippet has no path, so the globs never apply to it, and a rule scoped to `lib/**` in a project that keeps its code in `src/` used to pass `taskless test` while `check` never ran it. The rule still passes; the result carries a notice naming the globs, on the human output and in `notices` under `--json`. Rules scoped by `language:` alone are not checked, since a project with no code in that language is honestly clean.
- 7f66001: `taskless agent create-sg-rule` now collects its ast-grep authoring traps into one **Quirks** section, and the recipe moves to topic v7. Each entry gives the symptom (a config error that aborts the scan, or a rule that silently matches nothing), a minimal repro, and the workaround, and the table says which ones `validate` reports. Two new entries: a keyword such as `readonly` is not a valid `kind` (read kinds from `--debug-query=ast`, not the CST dump), and in TypeScript and Tsx `await f<T>(...)` parses as a call of the await expression, so a rule keyed on the callee silently skips every awaited generic call. Both workarounds cover the common shapes (`private readonly x`, optional and decorated parameters, method callees) and pass `verify`.
- c50b899: `taskless detect --json` now reports ast-grep and Vale configurations as linters (Taskless's own configuration under `.taskless/` excluded), the command-line tools on the host's `PATH` (`gh`, `git`, `jq`, and now `glab` for GitLab repositories) under `hostTools`, and an `agent` section of commands an agent may choose to run to check whether a source is usable, such as `gh auth status`. Detection still runs nothing and stays offline. `taskless info` lists `glab` among its tools too.

  New `taskless report` publishes an unlisted Taskless report to tskl.es: a page showing the rules in this repository, what they find in the code today, and how often review raised each one's pattern. The CLI counts what the rules find itself, by running the same scan as `check --anonymous`, and an agent cannot supply or change those numbers. When the CLI could not run every rule (a rule written into another linter, a runtime rule, or a scan that failed), it publishes no counts rather than a partial total. With no flags it prints a draft of what the CLI knows, including those counts, and the facts an agent still has to supply; `--from <facts.json>` checks there are at least three working Taskless rules, withholds any fixture that looks like it holds a secret or contact detail, validates against the tskl.es schema, publishes, and records the report in `.taskless/reports/` (gitignored, since each record holds the URL that deletes it); `--delete <record>` takes a report down. Every rule on the page carries the agent's one- or two-sentence explanation of why it is worth holding in this codebase, screened like the titles. The new `report` agent topic walks an agent through it. Migration 11 creates `.taskless/reports/`.

  Onboarding now asks one question, "Do you want me to set up Taskless for you?", and does the rest: it mines every source it can reach, writes every rule the repository can enforce locally (always logged out), marks onboarding complete, publishes a report, sends Taskless onboarding feedback, and ends by strongly encouraging running the rules in CI. It asks anything else only when it cannot find enough rules for a report. GitLab merge requests are mined through `glab` the way GitHub pull requests are through `gh`.

## 0.12.0

[Compare with v0.11.2](https://github.com/taskless/cli/compare/v0.11.2...v0.12.0)

### Minor Changes

- 60cef76: The CLI now speaks the Taskless v2 rule API, which addresses rules by their own id and protects every rule, not only runtime checks. **Upgrade before the service raises its minimum version:** once 0.12.0 is released, 0.11.x can no longer generate rules or verify runtime rules against the service.

  What you may need to react to:
  - **`taskless check` fails when an issued ast-grep or Vale rule has been edited.** Logged in, every file of every rule is checked against what Taskless issued, and an edited rule of any engine does not run. For ast-grep and Vale rules the run also fails, naming each changed, removed, or added file. To fix it, run `taskless rule restore <ruleId>` rather than editing the rule back by hand. The same applies to an issued rule copied or renamed to a new id: the copy does not run, and the run fails naming the rule it came from. Logged out, with `--anonymous`, or with `--dangerously-run-scripts`, nothing is checked, as before. Rules you wrote yourself are unaffected.
  - **`taskless check` never rewrites your rules.** It used to try to repair a changed runtime rule in the middle of a run. It now reports the change and names the command to run.
  - **`taskless rule create --json` prints `requestId` instead of `ruleId`.** The old field always held the request id, never a rule id. The ids of the rules that were written are in `rules`, and those are what `taskless rule improve` takes.

  New: `taskless rule restore <ruleId>` repairs a rule to its current revision, and `taskless rule rollback <ruleId> <revisionId>` makes an earlier revision current. Both verify every file before writing it. On a plan that does not include rule recovery, they print how to recover the rule from your git history instead.

  Upgrading also tidies a `.taskless/` that an earlier migration left half-moved: test files still sitting in `.taskless/sg/rule-tests/` (from rules whose ids ended in a timestamp) are moved into their rule's `.tests/`, and the empty legacy directory is removed. A test that matches no rule is left where it is.

  Rules generated by 0.11.x or earlier were issued through the v1 API and are treated as locally written: ast-grep and Vale rules keep running, and runtime rules need to be regenerated.

### Patch Changes

- 92b3715: Installing `@taskless/cli` no longer downloads the JavaScript libraries its build already bundles into `dist/` (zod, yaml, citty, @clack/prompts, posthog-node and seven others). They are now `devDependencies`. The only runtime dependency left is `tsx`, which the CLI locates and spawns to run runtime rules, plus the platform's ast-grep and Vale binaries through `optionalDependencies`, unchanged.
- e61c7e1: `taskless check --rule <id>` (repeatable) restricts a run to the named rules, so a rule can be measured over the whole project without running every other rule and filtering the JSON afterwards. The filter applies to both static engines and to runtime rules, keeps every exclusion a whole-project run applies, and refuses an id no rule directory has.
- 20952fb: `taskless check` now says when it ran rules without verifying them, and what would let it verify them. Logged out, `--anonymous`, no usable GitHub `origin`, or a reconcile that cannot complete each print one notice naming the fix: `auth login` or a `TASKLESS_TOKEN` in CI, dropping `--anonymous`, the specific remote problem, or the GitHub App installation steps `rule create` already gives. The notice prints whether or not the project has runtime rules, so an unauthenticated CI job no longer runs its ast-grep and Vale rules unverified without a word. Under `--json` it is an entry in `notices`; the exit code is unchanged.
- 104300b: Add `taskless rule revisions <ruleId>`, which lists a rule's recent revisions and marks the current one, so you can pick a revision for `taskless rule rollback` without opening the dashboard. The listing works on every plan. Under `--json` it prints `{ success, ruleId, revisions, truncated }`. The `recover-rule` agent recipe now walks through choosing a revision, and a rollback to a revision that isn't the rule's names `rule revisions` as the fix.
- e61c7e1: `taskless detect` recognizes oxlint alongside eslint, biome and stylelint, from `.oxlintrc.json`, `.oxlintrc.jsonc`, `oxlint.config.ts`, `oxlint.config.mts`, or an `oxlint` entry in `package.json`.
- d75cd64: `-d <path>` / `--dir <path>` now works before a subcommand. `taskless auth -d .` and `taskless -d . info` used to fail with "Unknown command `.`", because the path was read as the subcommand's name. Only the `--dir=<path>` spelling worked.
- 3e67725: Four error messages now give a remedy that works as written. On a plan without rule recovery, `check`'s git steps restore a rule from the commit before the one that changed it (`<commit>~1`), and from `HEAD` when the change is not committed yet; restoring from the change itself put back nothing for a deleted rule. A rule id held by two engines now says to rename the locally written rule rather than the issued one, and lists where the id appears inside it. Migration 5 no longer asks for migration 4 to be re-run, which nothing can do, and says to move the loose rule files by hand and run `init` again. `update --rules` on a project with no `.taskless/` names `init` instead of "run the CLI once". Error codes are unchanged. The `check` agent recipe moves to topic v6.
- 0e69bb4: The feedback survey is replaced for 0.12.0. Only the kind of rule the user was trying to create is required now; the user's own words, the completion verdict, what worked, what did not, the agent in use, and the most valuable rule so far are all optional. A `skip` at the invite no longer dismisses the survey: the agent sends its own account of the session and leaves the user's words out. `feedback dismiss` is reserved for a user who asks that nothing be sent. Every install is invited once more, since the new survey keeps its own cadence. A user who wants to see the agent's account first can reply `review`: the agent shows every answer in the chat, shows it again after each correction, and sends only when the user is satisfied.
- 44df6a1: `rule create --from`, `rule improve --from` and `feedback send --from` now say what is wrong with a request file. A validation error names each failing field (`prompt: expected string, received undefined; successCases.0: …`) instead of repeating bare messages, a read failure gives the resolved path and the reason (`ENOENT`, `EISDIR`), and a JSON error carries the parser's position. `rule meta` names fields the same way. The built CLI also registers zod's English messages explicitly, since zod declares itself side-effect free and bundling had dropped them, leaving every issue as a bare "Invalid input".
- fbe5e50: Every `--help` now opens with a line telling an agent that wants to install or update Taskless to run `init` first. An agent without the Taskless skill tends to start from `--help` and improvise commands; `init` installs the skill and recipes that keep sessions consistent. The command names the launcher and the exact build you ran, so a pinned nightly points at itself.
- ebd3ba8: `taskless init` names any `package.json` pin of `@taskless/cli` or `@taskless/cli-nightly` that would run an older CLI than the one that just ran (a dependency whose installed build or range is behind, or a script spelling out an older version), with the version to move it to, and offers the bump. The notice is boxed like the restart-your-agents banner, so it is not lost in the install output. Scripts, CI and git hooks run that pin, and a CLI older than the project's `.taskless/` refuses the layout. The install does not edit `package.json`. The workspace packages a project declares (`pnpm-workspace.yaml`, or the `workspaces` field) are read as well as the root, and a dependency is judged by the version that package actually runs: its own `node_modules` link, else the hoisted one. `init --json` and `info --json` both carry the pins as `pinnedCli`, each naming its `manifest`, and plain `info` lists them. The `init` (topic v4), `info` (topic v2) and `update` (topic v15) recipes tell an agent to offer the bump, and `update` now reads the pins from `info --json` rather than re-running `init`.
- e61c7e1: Scaffold migration `9` — the one that renames a rule id held by more than one engine — now survives being interrupted, and no longer double-suffixes a fixture you had already named `<id>-sg-…`.

  Migration 9 has not been in a released version, so nothing on disk anywhere was produced by the old behaviour and there is no repair step to run. `latest` is `0.11.2`, tagged 2026-09-19; the migration landed 2026-09-22.

  **It could not resume.** It renamed the rule directory first and then chased the files inside it, but renaming the directory is what resolves the collision, and the migration returns early when no collision is left. So a run that died in between — a `Ctrl-C`, a full disk, an editor holding a file open — left `sg/no-eval-sg/` containing `no-eval.yml` with `id: no-eval` and fixtures still under the `no-eval-` prefix. `verify` reported that as broken, and running `taskless init` again fixed nothing, because every later run found no collision and returned.

  The order is reversed: the rule file, its `id:` field, the `.tests/` fixtures and a Vale rule's `.vale.ini` are all rewritten under the old directory name, and the directory rename is the last thing to happen. A directory rename is a single atomic operation, so it is the moment a rule is done. A rule interrupted before it still collides and is picked up by the next run; a rule interrupted after it is already whole. Each inner step also tolerates having already run, and every file rewrite is committed by renaming a temporary sibling, so an interrupted write cannot truncate a rule file.

  One asymmetry can survive an interruption. Where `sg` and `vale` both hold an id, a complete run moves both and neither keeps the bare id. If a run is interrupted between the two halves, the half that finished keeps its suffix and the other keeps the bare id, because the collision it would have been renamed for is gone. The tree is collision-free and every rule is internally consistent; only the symmetry is lost. Rename it yourself if you want the pair to match.

  **A fixture already named `<id>-sg-…` is no longer renamed again.** The predicate picking fixtures to rename matched every name it produced, so `no-eval-sg-basic-test.yml` in `sg/no-eval/.tests/` came out as `no-eval-sg-sg-basic-test.yml` on the first run. Such a fixture is already at the right prefix, so it now keeps its name and only its `id:` field follows — which still matters, since ast-grep attributes cases by the `id:` inside the file and a stale one reads as a rule that shipped no cases.

- e61c7e1: A failing schema migration is now reported once instead of twice, and the message names the migration that refused. `runMigrations` used to print `Migration N failed: <message>` itself and then rethrow the original, so the caller printed the same text again without the migration number — the longer and more useful the refusal, the worse it read. The prefix now rides on the rethrown error, so there is one string and one printer, and the original `CLIError` code (for example `SCAFFOLD_CONFLICT`) is preserved.

  `taskless init --json` also emits an error envelope when a migration fails. It previously wrote nothing at all to stdout and put prose on stderr, leaving a machine consumer with only the exit code; it now writes the standard `{ ok: false, code, message }` envelope, with the migration number in `message`.

- e61c7e1: `taskless check` now marks every notice it prints. A run with more than one advisory used to print the first behind a `Notice: ` marker and the rest as bare, unindented lines with nothing identifying them as notices — so a Vale config advisory sitting beside Vale's own diagnostic read as stray output. `verify` had the same defect and it was fixed earlier; `check` did not get the fix until now.

  A second, related gap in the same output: the notices from runtime rule planning — what was repaired, what could not be, and why — were printed by their own loop with no `Notice: ` marker at all, while engine notices were marked. `check --json` merges both into one `notices` array, so the same message looked like two different kinds of thing depending on which list it arrived on. Every notice `check` prints is now marked, and every line of one is.

  The cause was that notices were joined into one string before they reached the renderer, so `check --json` also published array elements that were several notices glued together, with no separator a consumer could rely on to split them back apart. Notices are now carried as a list from producer to output: in `check --json` the `notices` array keeps its name and type, and only its element boundaries change — one element is now exactly one notice.

  **What a consumer crosses:** the optional `notice` string on `verify --json` and `test --json` per-rule results is now a `notices` array of strings, present and empty rather than absent when there is nothing to say. The same replacement applies to the exported `verifyOutputSchema` (its `schema` layer) and `valeVerifyOutputSchema`. Read `notices` where you read `notice`, and render one marker per element instead of splitting on a separator. It was replaced rather than mirrored because a joined `notice` kept alongside would preserve the convention this change removes, and nothing ever published the separator that would have made splitting it safe. `check --json` consumers need change nothing.

- 3d3c187: Onboarding now settles when the new rules run before it asks to mark itself complete. After the rules are materialized, the onboard recipe tells the user which CI systems and commit-hook tools the repository has, offers to wire `check` into CI (`agent ci`) and into a pre-commit hook (the new `agent hooks` topic), and asks the consent-gated mark-complete question on its own, so a "yes" can no longer be read as an answer to both. `detect --json` gains two additive fields for this, `ci` and `hooks`, read from configuration at the repository root.
- e61c7e1: `taskless info --json` renames its `tools` key to `harnesses`, and gives
  `tools` to the command-line binaries found on `PATH`.

  **This is the consumer-visible part.** The array that lists Claude Code,
  Codex, Cursor and OpenCode, with each one's installed skills and their
  staleness, is unchanged in shape — it now lives under `harnesses`. Anything
  reading `.tools[].skills` from `info --json` reads `.harnesses[].skills`
  instead. The new `tools` array carries `{ name, present, applicable, path? }`
  for `gh`, `git` and `jq`.

  `present` is established by looking for a file of that name on `PATH`.
  Taskless does not spawn a detected binary, does not read its version, and does
  not hash it, so `present: true` is presence and not a working install. A
  sha256-against-published-releases tier was considered and dropped on
  measurement: GitHub publishes digests for `gh`'s release archives and
  installers rather than for the extracted binary, and a Homebrew-installed `gh`
  2.97.0 matched 0 of the 21 official digests — a tier that reports "unverified"
  for the ordinary macOS install path is worse than no tier at all.

  `applicable` is the separate question of whether a tool could accomplish
  anything where it is being asked to. `gh` in a repository with no GitHub
  `origin` is present and inapplicable, and reporting that as "missing" would
  produce the one instruction that cannot help — "install `gh`".

  The `onboard` recipe (topic v4) uses both. Its source menu now states what was
  found rather than telling the agent to run `command -v gh`, says in one line
  why a source is not offered instead of dropping it silently, and no longer
  names Linear as the expected issue tracker: a bug-tracker scan is offered when
  the agent has an MCP that reaches one, with Jira and Linear as examples of the
  class. `@taskless/cli/prompts` is unaffected — with no host state supplied the
  recipe renders its full menu, unchanged.

  `patch` rather than `minor`: the package is `0.y.z`, where semver puts added
  surface outside the stability guarantee.

- b9bd4e3: `taskless check` stops suggesting `taskless rule restore` to an organization whose plan does not include restoring rules. For an edited or missing rule, and for a renamed one, it gives the `git log` and `git restore` steps for the rule's directory instead, so a user is no longer sent to run a command the service will refuse. The plan is read from the `whoami` call the CLI already makes, so no request is added. When the plan is unknown, the suggestion is `rule restore` as before, and `rule restore` still asks the service on every plan.

  `taskless rule revisions` lists a rule's revisions on every plan as before, but on a plan without rule recovery its closing line says rolling back is not included instead of naming `taskless rule rollback`. The `check` and `recover-rule` agent recipes tell an agent to read which recovery the CLI offered before running `rule restore` or `rule rollback`.

- a9b2d34: `@taskless/cli/prompts` now renders the `<taskless-cli>` marker when the caller passes no `invocation`, on every build. A nightly used to substitute its own `npx @taskless/cli-nightly@<version>` into the recipe body, so `getPrompt(topic, { header: false })` still carried a CLI version and the rendered text changed on every nightly. Pass `invocation` to name a launcher of your own. `taskless agent <topic>` is unchanged and still names the build it was run from.

  `mechanics: false` now also covers the passages that name a recipe as a command to fetch. In `route`, the final step names the destination by its topic name (`create-vale-rule`) rather than by its fetch command, and the failure fallback and `See Also` cite topic names, so the render carries no CLI invocation at all. The default rendering is unchanged.

- c4b06fa: A token the Taskless service rejects no longer leaves you at a dead end. `taskless auth login` now checks a saved token with the service and replaces it when it has been revoked or has expired, instead of refusing because a token is present, so the `auth login` that every authentication error recommends actually works. Every "authentication was rejected" message now names the command to run, including the `rule create` and `rule improve` messages that only said "Log in again." When the token comes from the `TASKLESS_TOKEN` environment variable, those messages, `taskless auth`, `auth login` and `auth logout` say so, since only changing the variable fixes it.
- 3dc2095: The setup wizard no longer asks "Log in to taskless.io now?". Setup needs no account, since local `sg` and `vale` rules run without one. `taskless auth login` is unchanged, and commands that need an account still say so.
- e61c7e1: Two rules can no longer share an id across engines. `verify` fails a rule whose id is also a directory name under another engine, and a new scaffold migration (`9`) renames the ones that already exist.

  `.taskless/rules/sg/no-eval/` beside `.taskless/rules/vale/no-eval/` was silent: `check`'s human output prints `error[no-eval]` with no engine, so a collision shows two identical lines, and every id-addressed command had two answers to choose between.

  **Your rule ids may change on upgrade, and `check` output changes with them.** The first `taskless init` after upgrading renames the colliding `sg` and `vale` copies to `<id>-<engine>` — `sg/no-eval` becomes `sg/no-eval-sg`, `vale/no-eval` becomes `vale/no-eval-vale`. Where both move, neither keeps the bare id, so nobody has to work out which of their two rules kept the name. If `<id>-<engine>` is already taken it uses the next free `<id>-<engine>-2`, `-3`, … and never overwrites an existing rule.

  **A `runtime` rule is never renamed** and keeps the bare id, so a collision between `runtime` and another engine moves only the other one. Runtime rules are the signed and blessed tier, and this keeps the upgrade clear of that machinery. Nothing is left colliding either way, because one engine can only hold one directory per id.

  Everything the rename touches is inside the rule's own directory: the directory name, the rule file, its `id:` field, an sg rule's `.tests/` fixtures and their `id:` fields, and a Vale rule's `.vale.ini` breadcrumb and both segments of its `<id>.<id>` assignment. Every rename is printed — old path, new path, and each file rewritten — as is any runtime rule that kept its id, so you can see exactly what moved before committing it. Update any CI config, baseline file or suppression comment that names an old id — including `check --rule <id>`, which errors with `RULE_NOT_FOUND` rather than reporting zero findings when the id it names has been renamed out from under it.

  `.taskless/rule-metadata/<id>.yml` is left where it is rather than following either rule, since a symmetric rename gives it no owner. In practice there is nothing there: this CLI has never written a sidecar, because the service does not return the metadata block they are written from.

- b5cdbc8: `rule create` and `rule improve` no longer give up on the first transient failure while waiting for a generation request or fetching the rules it produced. A network failure, `408`, `429`, or `5xx` is retried on the next 15-second poll, and the command fails only after 8 in a row. A rejected token, a documented error, or a response the CLI cannot read still fails immediately.

  Both commands now take `--resume <requestId>` to pick up a request a previous run submitted, instead of submitting a new one. When a command gives up, its message names the request id, says the request may still complete on the service, and gives the `--resume` command to run.

- 7357ec5: Rule service failures now say what went wrong and whether to retry. A network failure names its cause (for example `getaddrinfo ENOTFOUND`) instead of `fetch failed`, and a network failure, `408`, `429`, or `5xx` adds advice to try again. `check` no longer describes a request the service rejected, such as `validation_error`, as the service being unavailable. `rule restore`, `rollback`, and `revisions` report `validation_error` as `INVALID_INPUT` with the service's details, where they previously reported `NETWORK_ERROR`. Every plan refusal now shows the upgrade link, including on `rule create`, `rule improve`, and fetching a generated rule.
- 36fa856: Messages that tell you what to run now print a command you can run as shown. They used to hard-code `taskless`, which is usually not on `PATH` when the CLI was launched with `npx @taskless/cli` or `pnpm dlx`. They now use the same launcher-aware prefix the authentication and rule-recovery errors already used, for example `npx @taskless/cli@latest auth login`. This covers `auth`, `check`, `rule create`/`improve`/`meta`, `onboard`, `agent`, `feedback send`, the install wizard, the non-interactive banner, and the Vale and missing-fixture notices. `check` with no rules now also names the `--from` that `rule create` requires.
- 84cd35d: `taskless check` now exits 1 when the Taskless service withholds a runtime rule because the organization's plan does not include runtime rules, instead of printing a notice and exiting 0. The output names the withheld rules and links to the upgrade page, and `--json` carries an `entitlement` object. If a CI job starts failing with this, the rules did not stop matching: they stopped running, and the fix is the plan, not the code. Unauthenticated and `--anonymous` runs, and `sg` and `vale` rules, are unchanged.
- e61c7e1: `test` now reports the findings an ast-grep rule's fixtures produced, with the
  message as ast-grep rendered it. Previously only Vale and runtime rules carried
  `findings`; an ast-grep rule reported an empty array, so a rule whose message
  interpolated its metavariables in the wrong order fired in exactly the right
  places and was reported green.

  Each snippet is replayed through `ast-grep scan --stdin`, so the language comes
  from the rule's own `language:` key and no temporary file is written. A finding
  names the test YAML that declares the snippet, at the snippet's real line and
  column in that file.

  Additive, and `patch` under the pre-1.0 rule: the `findings` array was already
  present on every rule result and documented as possibly empty, so nothing a
  consumer reads changes shape. Vale and runtime behaviour is untouched, and the
  verdict `ast-grep test` decides is unchanged — findings are gathered after it
  and cannot alter it.

- 023048f: `taskless share` prints the Taskless banner over a scannable QR code for taskless.io, with `npx @taskless/cli` beneath it, for showing Taskless to someone in person. The link carries `utm_source=cli`, `utm_medium=share`, and the CLI's base version as `utm_content`, so a visit is credited to the command and to the release that sent it. `--json` prints the URL instead.
- 44af078: The installed Taskless skill's `metadata.version` now names the build that wrote it. A nightly or `self` build rewrote the skill body to pin itself but left the frontmatter at the last release, so `info` compared that stale stamp against itself and reported the skill current either way.
- 057683c: The install summary shown by `taskless init` now decides whether to colour its output the same way the rest of the CLI does, rather than running its own detection that could disagree (for example, colouring output when `TERM` is unset while the rest of the CLI prints plain text). `picocolors` is no longer a dependency.
- e61c7e1: `test --json` now reports the findings a rule's fixtures produced.

  Each rule result carries a `findings` array: the same finding shape `check --json` prints — `source`, `ruleId`, `severity`, `message`, `file`, `range`, `matchedText`, and the optional `note` and `fix` — plus a `bucket` of `"pass"` or `"fail"` naming the fixture that produced it. The rendered `message` is the point. A rule whose message interpolates its captures can have the slots in the wrong order, fire on every `fail/` fixture, stay quiet on every `pass/` one, and be reported as a rule that passed; the rendered message is the only evidence otherwise, and until now the only way to see it was a second `check` run against a fixture path you had to construct yourself.

  The array is **always present and empty rather than absent** — for a rule that produced nothing, one whose verification failed before its fixtures ran, a refused runtime rule, `verify` (which runs no fixtures at all), and ast-grep rules, whose findings are not surfaced yet. Fail-bucket findings are reported on a passing run too, since that is the only run that produces them.

  On the human path a passing rule still prints one line. A **failing** rule now prints the findings that bear on the failure beneath it, labelled by bucket and rendered the way `check` renders a finding. That includes pass-bucket findings: `pass fixture wrongly fired: <file>` said _that_ it happened and never what matched.

  Vale and runtime rules only. ast-grep follows separately: the vendored binary's `sg test` has no `--json` and no output-format flag, and its fixtures are inline YAML scalars rather than files.

  No flag was added, and nothing new is executed: the findings were already in hand and were being discarded.

  **If you consume `@taskless/cli/schemas`:** `zod`'s `.parse()` strips keys the schema does not declare, so a consumer still on the previously published `verifyTestOutputSchema` will silently drop `findings` from the payload it returns until the dependency is upgraded. Nothing breaks — but the field simply not being there, on a CLI that is emitting it, is the kind of thing that generates a bug report.

- 4b1735d: When `.taskless/.env.local.json` is tracked by git, the warning now gives the steps that help: `git rm --cached` to untrack it, check `.taskless/.gitignore`, and if the commit was pushed, replace the token with `auth logout` then `auth login`. Before, it only said to gitignore the file, which does nothing for a file git already tracks.
- e61c7e1: Update the bundled Vale to 3.22.0.

  For a rule under `.taskless/rules/vale/`, what you can now write:
  - `scope: text & ~link` (and `~strong`, `~emphasis`, `~code`) runs on the paragraph and blanks the element's text out of it before the rule sees it, so a wording or casing rule can leave link text and bold terms alone without giving up the sentence around them. Positions after the blanked element do not move. The release note's `text.raw` and `paragraph.link` spellings are not scopes; `verify` rejects them, so write the bare inline name.
  - `split: true` on a `spelling` rule checks the parts of an identifier (`getHTTPResponsze_v2` reports `Responsze`) and places each at its own position. 3.21.0 accepted the key and did neither.
  - A `frontmatter` or `frontmatter.<key>` rule reports every occurrence in a field at the field's own position; a token appearing twice in one field was reported once.
  - A one-line MDX element's text (`<Note>...</Note>`) is linted.

  What changes for a rule you already have:
  - **`BasedOnStyles =` is removed from every rule's `.vale.ini`, by migration 0008 on the next `init`, and `verify` now rejects the key with any value (`vale-config-no-based-on-styles`).** Every earlier version of the `create-vale-rule` recipe wrote the line into every matcher, where it was inert: no bundled style loads unless a run-level `BasedOnStyles` names one, and the assembled header names none. On 3.22.0 an empty value clears every setting a file inherited from an earlier matcher, and the assembled run config is every rule's matchers in id order, so a rule writing the line under `[docs/**]` silenced every alphabetically earlier rule under `docs/`, and `[*.md]` beside another rule's `[*.{md,markdown}]` silenced the first on every `.md` file, with nothing reported. `check` and `verify` refuse to run until `init` has migrated the configs, and name it; commit the rewritten files. A migrated config enables exactly what the old one did on 3.21.0.
  - A rule whose `scope` negates `link`, `strong`, `emphasis` or `code` no longer sees that element's text inside a paragraph. Through 3.21.0 the paragraph still carried it, so findings inside those elements disappear. Drop the negation if the rule was meant to reach them.
  - The isolating config `test` and `verify` build no longer writes `BasedOnStyles =`. Measured on both binaries, nothing fires without it and `Vale.Spelling` never could, so fixtures behave as before.

  Not changed for a rule this CLI assembles: a `[formats]` key may now be a file name or a glob, but no rule config can carry one and the assembled header writes none, so the extension still decides the parser. `UNSET` as a rule's value behaves as `NO` and is not accepted; `YES` and `NO` remain the two values.

  `taskless agent update` carries the same list, with what to do about each.

- d08a19d: Update the bundled Vale to 3.23.0.

  A Vale rule over code comments reads less than it did: a comment addressed to a tool (`//nolint`, `# noqa`, `eslint-disable`) and a Python docstring's `:param:` field are no longer linted, and Kotlin (`.kt`, `.kts`) is now comment-aware, where it was linted as one block of prose. Those findings disappear, and none appear in their place.

  A standalone `scope: doc(<leaf>)`, such as `doc(h2)`, now lints the element's own text, where it matched nothing; `text & doc(h2)` behaves as before. `verify` now accepts a rule's `tests:` key, which Vale reads for `vale test` and was already loading without complaint.

- e61c7e1: `verify` validates a Vale rule's `.vale.ini` against a schema and names the constraint each rejection violates. The config is parsed into an ordered structure and checked there: an assignment above the first matcher, a matcher without its `tskl) rule` breadcrumb, a key naming another rule, a value other than `YES`/`NO`, a `BasedOnStyles` assignment with any value, a config with no matcher or no `YES`, and a `NO` matcher that precedes every `YES` (both judged by each matcher's final verdict, so a `YES` a later `NO` in the same matcher overrides does not count) are each rejected under a `vale-config-*` constraint that `verify --json` reports in `violations[]` and `reference.json` publishes. A repeated key, a `[*]` matcher, and a `.taskless/**` matcher are reported as a notice without failing the rule.

  `check` runs the same schema before assembling the Vale run config, and a rejected config refuses the Vale engine for that run: the failure names the rule and the line, reaches the exit code, and ast-grep still runs. A rule is never silently left out of the assembled config. Accepted configs are written verbatim under their breadcrumb, so the one string edit assembly used to make (dropping a copied-in `StylesPath`) is gone; that line is now a rejection. Advisories reach `check`'s notices. To find every rejected line at once, run `taskless verify`.

- e61c7e1: `verify` warns when a Vale rule's `raw` list has more than one entry, since Vale concatenates them into one pattern rather than alternating them; the `create-vale-rule` recipe explains the `(a|b)` form. The warning rides on `notice` and does not fail the rule.
- e61c7e1: `agent create-vale-rule` (topic v13) corrects two claims that cost rule authors work. Vale patterns are not RE2-only: Vale compiles with Go's `regexp` and falls back to `regexp2`, so lookahead, lookbehind and backreferences work, and the recipe no longer tells you to split a rule that one pattern expresses. Two silent limits are measured and documented alongside it: a backreference does nothing as a `swap` key, and the implicit word boundary on `tokens`/`swap` lands after a trailing lookahead, so that lookahead has to peek at a non-word character. `check` on a rule's `.tests/fail` bucket is a supported way to read a rendered message, because `.taskless/` is excluded from the whole-project walk only; when that bucket comes back empty, the recipe now sends you to the rule's own config, specifically a `[.taskless/**]` matcher, before the pattern.

  `verify` carried the same imprecision and now states both halves: a `[.taskless/**]` matcher is unnecessary on a whole-project check, AND it silences the rule on a path you name, such as the rule's own fixture bucket. It was previously described as acting only under a bare `vale` invocation, which read as harmless. `agent update` (topic v10) is corrected to match.

- e61c7e1: `check` no longer skips Vale target files over 128 KB. The guard
  (`VALE_MAX_FILE_BYTES`, added in 0.11.2) was written against Vale 3.20.0,
  whose lint time grew superlinearly with the size of a single Markdown block,
  so one large file could consume the run's whole timeout and, because Vale
  writes nothing until the run finishes, cost every other file its findings.
  The same release moved the vendored Vale to 3.21.0, whose perf work makes that
  cost linear regardless of block structure, so the cap no longer separates a
  cheap file from an expensive one. Re-measured on the reproduction from
  taskless/cli#325 against the vendored 3.21.0 binary (darwin/arm64, warm, median
  of three):

  | fixture                         | Vale 3.20.0 | Vale 3.21.0 |
  | ------------------------------- | ----------- | ----------- |
  | 3.2 MB, one block (`huge.md`)   | ~81,000 ms  | ~230 ms     |
  | 3.2 MB, blank-line separated    | ~4,400 ms   | ~290 ms     |
  | 128 KB, one block (the old cap) | ~770 ms     | ~26 ms      |
  | 25 MB, one block                | —           | ~2,200 ms   |

  What a user sees: a file that 0.11.2 named in a `Vale did not check N file(s)
over 131072 bytes` notice is linted again and produces findings; the notice is
  gone. The per-file retry for a target whose front matter Vale cannot parse
  (taskless/cli#300) is unchanged, as is the 60 s run timeout. Vale still emits
  nothing until the run completes, so a run killed by an external time limit
  still loses every finding; with linear cost that takes a file in the hundreds
  of megabytes rather than the hundreds of kilobytes.

- e61c7e1: `verify` now rejects a Vale `substitution` rule whose `swap` key carries a backreference. No capture group survives a swap key: Vale compiles a rule's keys into one alternation, wrapping each in a capture group of its own and rewriting the author's groups to non-capturing, so `\1` refers to Vale's wrapper and matches nothing. Vale reports none of this, so the rule loads, runs and silently never fires. The detector is character-class aware, since `\1` inside `[…]` is an octal escape and works. `$1` in the swap _value_ is unaffected and still works. The `create-vale-rule` topic goes to v14: the claim that Vale tries Go's `regexp` before falling back to `regexp2` is removed (there is no fallback; it compiles with `regexp2` unconditionally), the `swap` constraint is generalised, and the leading-lookbehind mirror of the trailing-lookahead limit is documented.
- e61c7e1: `taskless --version` and `-v` print the version. Before, both fell through to the full usage banner, and `-v` was not recognised at all.

## 0.11.2

[Compare with v0.11.1](https://github.com/taskless/cli/compare/v0.11.1...v0.11.2)

### Patch Changes

- 80e5309: Update the bundled ast-grep to 0.45.3 (from 0.45.2).

  What a rule author sees in `taskless check` on ast-grep rules:
  - An inline `ast-grep-ignore` comment in scanned code now takes effect only when it is the comment's first alphabetic text. A comment that merely mentioned the directive as prose above a flagged line used to suppress the finding; it no longer does, so findings can appear that were hidden before. Move `ast-grep-ignore` to the start of the comment if the suppression was meant.
  - The same prose mentions no longer produce `unused-suppression` hints.
  - Rule files, `taskless verify`, and the language list are unchanged. Nothing installed under `.taskless/` needs migrating.

- b8b6f32: Fixed reference stubs (`.claude/`, `.agents/`, etc.) freezing a stale,
  unpinned `npx @taskless/cli` invocation into their own frontmatter
  `description` forever, even on a nightly install whose canonical
  `.taskless/skills/taskless/SKILL.md` correctly names the pinned
  `@taskless/cli-nightly@<version>` package. A stub's `description` is copied
  verbatim from source and, unlike canonical content, is never rewritten for
  the current build target — so any CLI invocation baked into it would go
  stale on the very first release that changed. The invocation is removed from
  the skill and command `description` fields entirely: the canonical file
  already carries the correct, per-build invocation, and a stub always defers
  to it, so there is no longer a second copy that can drift.
- 2d088fa: `info --json` now includes `install.onboarded`, matching the field the
  `onboard` recipe already instructs agents to read from that command. Before
  this, the field was written to `.taskless/taskless.json` and enforced by
  `onboard`'s own gate, but omitted from the `info --json` payload, so an agent
  following the recipe read `undefined` and re-ran a full discovery pass on a
  project that had already onboarded. A manifest that omits the field now
  reports `onboarded: false`, matching the strict-equality gate `onboard`
  itself applies, rather than `null` or leaving the key out.
- 548f268: `init --json` now writes only the parseable envelope to stdout. Previously,
  the non-interactive install path (also reached from `init --no-interactive
--json`) unconditionally logged human-readable prose — the "no tools
  detected" fallback notice and the per-target skill/command summary — to
  stdout ahead of the JSON envelope, so `taskless init --json | jq .` failed
  with a JSON parse error. That prose now goes to stderr, where it stays
  visible to a person watching the terminal without corrupting a machine
  consumer's view of stdout, matching how `verify`/`test` and the migration
  notice already behave under `--json`.
- b68b095: `taskless init` is now the batch install in every context, and `--no-interactive` is dropped: a bare `npx @taskless/cli` in a terminal is the wizard, `init` is the install and upgrade path for agents, scripts, and CI, and `agent init` is the recipe. A script that still passes the flag gets `init` unchanged. `init` ends with an upgrade trailer naming the directories that hold changed files and, after a CLI version move, pointing at `taskless update`; the `--json` envelope gains `cliVersion`, a per-target `targets` summary, and a `changed` flag. A canonical `.taskless/` file whose bytes already match the bundle is no longer rewritten or reported as written. The `agent` subcommand serves every recipe under a fetch-time directive (fetch again next task; a session that installed or upgraded Taskless holds a stale skill), which the `@taskless/cli/prompts` export does not carry and which `header: false` strips with the version. The `agent init` recipe is rewritten for the agent that runs it, and the skill and `tskl` command say a recipe is fetched again for each task. The skill and command sources name the CLI through the `%(TASKLESS_CLI)s` placeholder, rendered at install, so a nightly or dev build no longer depends on finding the literal `npx @taskless/cli` in prose.
- 54cd0c0: `check` no longer loses every finding in a run because one file's front
  matter could not be parsed. A Vale front-matter error used to abort the
  entire Vale invocation before any result was written, so `results` came back
  `[]` for the whole run regardless of how many other files had findings — and
  `[]` was indistinguishable from a genuinely clean pass.

  `runVale` now retries around a file Vale's own error attributes to one of the
  run's targets, excluding it and reporting it as a per-file finding
  (`ruleId: "vale-parse-error"`, `severity: "error"`) instead of failing the
  whole run. Every other file's findings are reported normally. A failure Vale
  does not attribute to a single target file — a malformed rule, a timeout, a
  crash — is unaffected and still fails the run exactly as before.

- 46eccf7: `.taskless/.gitignore` now ignores `/.tmp-*`, the scratch request files the agent recipes write (`.tmp-rule-request.json`, `.tmp-improve-request.json`), so a file an agent forgot to clean up is a stray rather than a commit. This is scaffold migration 7; the scaffold's own `version` field carries the compatibility signal, and a project at 6 gains one ignore line the next time it is bootstrapped.

  A `feedback` subcommand joins the CLI, reached only through the survey invite a served recipe carries and so absent from the `taskless agent` index: `feedback send --from <file>` validates a human-keyed payload (`verbatim`, `goal`, `completed` as `Yes`/`No`/`Unknown`, optional `workedWell` and `needsImprovement`), maps it to the PostHog survey's question ids, and captures `survey sent`; `feedback dismiss` captures `survey dismissed`. Both hold the next invite off for 20 days and, under the telemetry opt-out, say nothing was sent and exit 0.

  Two recipes back it: `taskless agent feedback` tells the agent it is the survey's respondent (the user's reply verbatim, the rest from its own account of the session) and embeds the payload schema; `feedback-invite` is the fragment a served recipe carries, rendered header-less.

  The four recipes where an agent-driven session most often goes wrong (`onboard`, `create-sg-rule`, `create-vale-rule`, `create-remote-rule`) now end with a short feedback invite when telemetry is on, the run is not in CI, and the survey's `next_ask` has passed. Serving it captures `survey shown` and holds the next invite off for 10 days; `taskless onboard` and `taskless agent onboard` both carry it. The `@taskless/cli/prompts` export never does. `DO_NOT_TRACK=1`, `TASKLESS_TELEMETRY_DISABLED=1`, or `CI=true` means no invite is served.

- 3cfbe5b: `rule create --json` and `rule improve --json` now emit the standard `{ ok:
false, code, message }` envelope on stdout when a file-set rule arrives with
  a stray `tests` field, instead of throwing a bare, unreported `CLIError`.
  Previously the guard threw from inside the command's own `try` without going
  through the command's `fail()` helper, so under `--json` nothing was written
  to stdout at all — prose landed on stderr and the process exited 1,
  indistinguishable from a crash, and the `RULE_GENERATION_FAILED` code the
  `create-remote-rule` recipe documents as a branch target was never actually
  reachable for this guard. Both call sites now route through `fail()`, and the
  duplicated guard itself was consolidated into one shared check so the two
  copies cannot drift again silently.

  Not addressed here: rules written to disk earlier in the same delivery loop
  (before the guard fires) are still not named in the failure envelope. The
  published envelope shape (`CLIErrorEnvelope`) has no field for a partial file
  list, and adding one is a schema change out of scope for this fix.

- b6668ea: Corrected the published `@taskless/cli/schemas` docstrings for
  `verifyOutputSchema` and `valeVerifyOutputSchema`, which named a command form
  — `taskless rule verify <id> --json` — that was removed when rule addressing
  moved from id to path. No runtime behavior changes; the schemas themselves
  are unchanged. A consumer reading these docstrings (e.g. via editor
  tooltips or generated docs) would previously be pointed at a command that
  does not exist.
- 878a53d: `check` no longer risks losing every Vale finding in a run to one oversized
  file. Vale's cost is quadratic in a single file's size (measured against the
  pinned binary: 128KB is ~0.8s for one rule, 384KB is already ~7s), and
  `VALE_TIMEOUT_MS` bounds the whole run, not one file — a large enough
  document could consume most or all of that budget on its own, and a timeout
  discards every other file's findings along with it (the same failure #300
  fixed, on a path #300 did not cover).

  `runVale` now excludes a target file over 128KB (`VALE_MAX_FILE_BYTES` in
  `src/rules/vale/run.ts`) before invoking Vale at all, the same preemptive
  treatment already given to a format Vale cannot parse — but only when some
  Vale rule's own `.vale.ini` section could actually reach that file.
  `assembleValeConfig` now returns the section patterns it wrote alongside the
  config path, and the size scan globs by those patterns (`findOversizedFiles`
  in `src/rules/vale/formats.ts`) instead of walking every file in the project.
  A first version of this fix scanned the whole tree unconditionally and named
  `pnpm-lock.yaml` and `packages/cli/CHANGELOG.md` as "not checked" on this very
  repository, even though no rule's matcher touches either file — Vale was
  never going to open them, so that was a false positive, not a caught coverage
  hole. Excluded files are named in a `notices` entry rather than a finding:
  unlike an unparseable file (where Vale itself proves the file was a real
  target by erroring on it), this exclusion is a preemptive guess from a
  filesystem walk, and a soft advisory fits an unconfirmed guess better than a
  hard error.

  A consumer may now see a `check` that previously counted a large file's
  prose findings instead report a `notices` entry naming that file as skipped
  — but only for a file some rule's own scope actually reaches. 128KB is
  comfortably past hand-written prose (roughly 20,000 words); this should only
  affect generated output, pasted data, or exported notes checked directly
  against a matching rule.

- 665802d: Telemetry now records six adoption dimensions on every event: `workspaceId` and
  `repositoryId` (both hashed), `envOS`, `ci`, `ciProvider`, and `languageStack`.
  `cli_check_completed` also reports `ruleCount`, so a scan that loaded no rules
  is distinguishable from one that loaded rules and found nothing.

  Nothing to react to. No command changes behaviour, no output changes shape, and
  every dimension falls back to a sentinel rather than failing — telemetry is not
  a precondition for any command. `TASKLESS_TELEMETRY_DISABLED=1` and
  `DO_NOT_TRACK=1` continue to short-circuit before any of it is resolved, so the
  opt-out remains an opt-out of the work rather than only of the send.

  `patch` rather than `minor` because the package is pre-1.0, where added surface
  does not earn a `minor`, and because none of this is API a consumer can call.

- 18871a1: Update the bundled Vale to 3.21.0.

  For a rule under `.taskless/rules/vale/`, what you can now write:
  - `scope: doc(<selector>)` picks part of a document by CSS selector, where a heading and everything under it is a `section`: `text & doc(section:has(> h2:contains("Decision")))` is one section's prose, `~doc(...)` is everything outside it, and a `metric` scoped to `doc(...)` puts a word budget on that section alone. A leaf element on its own (`doc(h2)`) is inert; chain it (`text & doc(h2)`). `verify` accepts the family and leaves the selector to Vale, which rejects one it cannot compile at load.
  - A `metric` honors its `scope`: `scope: sentence` measures each sentence rather than the whole document. An absent scope, or `scope: text`, still measures the document.
  - `.ipynb` is a format: Markdown cells are read as Markdown, code cells as their kernel's comments, raw cells and outputs not at all. Findings point at the notebook file's own lines.
  - `BlockIgnores` and `TokenIgnores` in a rule's `.vale.ini` now apply under an `[*.html]` matcher.

  What changes for a rule you already have:
  - A `[glob]` section repeated in a rule's `.vale.ini`, or a key repeated inside one, now keeps its last assignment rather than its first. Precedence is last-wins in both directions, so a disable placed after the enable it narrows works in every shape.
  - An unknown `action` name is refused when the rule loads, and one config serves the whole run, so a typo there fails every Vale rule in the project. `verify` now rejects a name outside `replace`, `remove`, `suggest`, `convert`, `edit`.
  - A `metric` that declared a `scope` was measuring the whole document anyway; it now measures what the scope names, so its findings move.
  - A rule matching `[*.ipynb]` was linting the notebook's JSON; it now reads cells, so findings from outputs and metadata are gone.

  `taskless agent update` carries the same list, with what to do about each.

- 4626c20: Fixed `check --json` reporting a `raw`-scope Vale finding's `range.start.line`
  one line earlier than the flagged text (#297). A `raw` pattern is
  conventionally anchored with a leading `\n` so it can require "start of line"
  against the unparsed document; that `\n` is part of Vale's reported match, and
  Vale attributes `Line` to the newline ending the previous line rather than to
  the line the flagged text is actually on. The mapper now counts a match's
  leading newlines and adds them back before converting to the 0-indexed
  `CheckResult.range` every source uses.

  `default`-scope findings were not affected: Vale already reports the correct
  1-based line for them, and `range.start.line` is 0-indexed by design (every
  source in `CheckResult.range` is — `format.ts` adds 1 back when it displays,
  and #297's "off by one" for default-scope rules was this documented
  convention compared against a 1-based file line, not a bug).

## 0.11.1

[Compare with v0.11.0](https://github.com/taskless/cli/compare/v0.11.0...v0.11.1)

### Patch Changes

- 31bd62d: `taskless rule delete` now refuses an id that two engines hold, instead of
  deleting the first one it finds and reporting success. Nothing is removed in
  that case, both paths are named, and `--json` reports a new
  `RULE_ID_AMBIGUOUS` code. Rule ids are not unique across engines: nothing
  enforces it, and the shipped demonstration rules carry no suffix, so the
  uniqueness the search relied on was never a property of ids this CLI accepts.
- 178aa0a: Four agent recipes (`create-vale-rule`, `route`, `update`, `verify-rule`) had their bodies changed since v0.11.0 without their `# Topic:` version being bumped, so a consumer with a cached copy had no signal that the content moved. Their topic versions are now bumped to match, so a stale cache is refetched. `verify-rule` is the one that matters most: a cached v2 describes a reporting contract the CLI no longer emits, missing the `○` mark for a rule that did not run, the `refused` field, and the instruction to read `ran` before `ok`.
- f0aea9c: Agent recipes are `.md` files rather than `.txt`, which is what they have always
  been: headings, tables, fenced blocks and emphasis throughout. Vale has no
  markdown parser for a `.txt`, so every command example and identifier inside a
  fence was prose to a prose rule, and two recipes had to be exempted from the
  hedging rule entirely to keep the run quiet. Both are checked now. The
  `create-vale-rule` recipe gains a section on writing an exception zone, with the
  measured constraint on where the directives can go.
- b93dfff: A `.taskless/taskless.json` that cannot be parsed is now reported as an unreadable file rather than as "schema version 0", and `init` refuses it instead of overwriting it.

  A manifest with a leftover merge conflict, a truncated write, or a partial editor save used to read as version 0. `check`, `verify` and `test` reported that guess as fact ("This project's .taskless/ is at schema version 0, and this CLI expects 6", from a file whose first line reads `"version": 6`), and the remedy they named destroyed the file: `init` re-ran every migration, re-read the manifest it still could not parse, and wrote back `{"version": 6}` with `install` (targets, cliVersion, onboarded) and `rules` (reconciledTo, engines) silently dropped.

  Absent and unreadable are now different states. An absent manifest still migrates from 0, unchanged. An unreadable one produces the new `SCAFFOLD_MANIFEST_UNREADABLE` code, names the file and the parse error, and asks you to repair or delete it. `init` fails on it too, leaving the file byte-for-byte as it found it.

  The interactive `init` wizard reads the manifest before it migrates anything, so it hits the same refusal. It now closes its own prompt frame with the repair-or-delete message rather than letting the error print after a frame nothing closed.

  The new error code is added surface, not a rename, so no existing consumer changes behavior.

- c323180: A delivered file set now defines what a rule directory contains, rather than being merged into it. Writing a rule removes any file the set does not name, so `check`'s repair of a drifted rule no longer leaves behind a stray capture that reconcile never reported and the repair never replaced. Test fixtures under `.tests/` are kept: nothing there reaches an engine, and the CLI writes fixtures there itself that no delivered set names. Neither half of that write acts through a symlink: a link standing where a delivered file belongs is unlinked rather than written through, and a rule directory that is itself a link is refused. A file the purge cannot remove is now named in the error instead of silently ending the pass.
- 212fd7b: A rule delivered without any `.tests/` fixtures is now reported, and still written. A fixture-less rule works; what it cannot do is demonstrate that it does, since `taskless test` reports a pass over zero executed cases and that reads exactly like a rule proven to work. The warning names the rule and says so.

  Reported rather than refused, deliberately. The holder of a fixture-less rule did not author it and cannot add fixtures the service will bless, so a refusal would leave them with no action available. Warning first means a gap in the seam surfaces from a report rather than from a blocked user, and the decision to harden it into a refusal can be made on evidence.

  The report reaches both audiences. Under `--json` the prose is suppressed and the message is carried in an optional `notices` array on `rule create` and `rule improve` output; otherwise it goes to stderr. A machine consumer cannot read stderr prose, and an unattended caller is the one most likely to act on a fixture-less delivery — `check` already settles this trade the same way. `notices` is optional, so every payload that parsed before still parses. The `create-remote-rule` and `improve-rule` recipes tell an agent to read it.

  The warning is raised only when the rule genuinely has no fixtures, not merely when the payload carried none. `.tests/` survives a delivered set that does not mention it, and locally written fixtures accumulate there that no later set names by construction — so a locally tested rule, redelivered, would otherwise be told nothing proved it while the proof sat in the directory just written.

  The service now requires fixtures at construction, so a delivery without them should not occur — but `files` is a flat `{path, content}[]` in the published contract, with nothing that says one of them must be a fixture. The requirement is real and not visible across the seam, which is why this is checked against what actually arrived.

- b8efc93: Add `taskless demo`, which writes an example rule into the project so a tier
  can be run, read and deleted rather than described. One sample per engine, and
  each subject is chosen so the sample demonstrates its own tier:
  - `taskless demo sg` — flags `eval(...)`. The evidence is one expression in one
    file, which is what makes it `sg` rather than runtime.
  - `taskless demo vale` — flags `utilize` in markdown and suggests `use`, scoped
    to `**/*.md` so a demonstration never widens into a project's source.
  - `taskless demo runtime` — flags any `process.env` read whose key is not
    declared in the repository-root `.env`. Deciding that needs both files at
    once, so it cannot be an `sg` rule.

  Run in that order they answer what a single sample cannot: why there are three
  tiers.

  The rules ship with the CLI rather than being generated, so none can arrive
  mis-tiered or incomplete. CI runs every one of them over the shipped bytes on
  each change, and six mutation tests assert their fixtures still fail when they
  should.

  `check` will not execute the runtime sample. A runtime rule runs only when an
  authenticated reconcile returns its signature, and a locally written rule was
  never issued one, so it is skipped with the reason `check` already gives.
  Running it uses the documented `--dangerously-run-scripts`. The `sg` and `vale`
  samples are inert data and run under `check` like any other rule.

  The same three rules are published as `@taskless/cli/reference.json`, as a
  conformance corpus rather than a pile of examples. Each entry carries the
  generation prompt it answers, the rule itself, and the held-out cases — kept
  apart, because the useful comparison is the cross: run a generated rule against
  our cases, and our rule against the generated cases. From one flat file set
  neither of those can be set up.

  The corpus states its own protocol and carries the constraints `verify` and
  `test` enforce beyond the engine's own schema, each saying which command
  enforces it. A generator that never reads our recipes cannot know them, and
  without the list a refusal is indistinguishable from a disagreement about the
  subject.

  `verify` now also refuses an `sg` rule whose `id:` does not match its directory.
  Previously it passed: `test` could not find the rule at all, and `check` ran it
  but reported findings under a name no directory has, so nobody could locate what
  produced them.

  Only the runtime rule carries a signature, deliberately
  `1;h=sha-256;d=<64 zeros>`: well-formed, so it reaches signature comparison
  rather than failing at the parser, and unmistakably synthetic, so it can never
  be mistaken for a blessed one.

- 265da21: `route` is now exported from `@taskless/cli/prompts`.

  It was withheld because it contains local mechanics a service consumer cannot
  run, and because a consumer could adjudicate ambiguous calls from the three
  authoring recipes. Both halves were wrong in the same way. The mechanics are
  real and a consumer ignores them, which is a smaller adaptation than restating
  the criteria; and adjudicating from the destinations is what the platform
  generator actually tried. It hand-wrote the same judgement, arrived at
  `static | runtime` with nowhere to put `vale`, and generated every prose rule as
  an ast-grep rule while its own delivery layer could already serve a Vale one.

  Exporting a chooser without its destinations strands a consumer that can route
  but not author. Exporting destinations without the chooser strands one that can
  author but not route, and it writes its own chooser rather than stopping.

  `getPrompt` gains `mechanics: false`, which replaces the two steps that gather
  evidence by running the CLI with a statement of what the caller supplies
  instead. `invocation` could not serve this: it substitutes a binary name inside
  a command, so a consumer with no CLI rendered an instruction to run something
  that does not parse. The default rendering is unchanged, byte for byte.

- 0a9c8b9: The deprecated-path guard now skips `generated/` at any depth.

  `typeScriptSources` excluded only a top-level `src/generated`, so a nested
  generated directory would have had every deprecated path in its transcript
  reported as a call site. The exclusion exists because a generated directory is
  the schema's own transcript rather than a call site, and that reasoning does not
  depend on how deep it sits.

- 386ca1d: `taskless rule delete` now resolves which engine holds a rule instead of
  assuming ast-grep.

  `deleteRuleFiles` hardcoded `.taskless/rules/sg/<id>/`, which was invisible
  while ast-grep was the only engine a rule could be delivered for. A Vale or
  runtime rule could be written and then not removed, and `delete` reported
  "not found" for a rule plainly on disk. The failure message named an
  `sg/` path that a non-ast-grep rule was never going to be at.

  Also corrects seven comments describing the pre-`0005` layout
  (`.taskless/<engine>/rules/`) rather than the current
  `.taskless/rules/<engine>/`. One of them is in `types/runtime-rule.ts`, which
  defines the harness contract and is where a reader goes to be sure.

  Publishes the rule layout table as `@taskless/cli/layout`.

  `ENGINES`, `ENGINE_LAYOUTS`, `RULES_DIRECTORY`, `RULE_TESTS_DIRECTORY` and
  `isKnownEngine` are now importable as data, from an entry that reaches no
  filesystem, network, telemetry or command tree — so a Worker can load it. A
  service building a rule payload can validate against the table the CLI itself
  dispatches on rather than transcribing it.

  The build enforces the constraint: `assert-library-graphs` walks each library
  entry's resolved chunk graph and refuses to emit one that imports a host
  capability or reaches the CLI entry. `tsconfig.prompts.json` becomes
  `tsconfig.public.json`, since it now supplies declarations for both public
  subpath exports.

  Refuse a runtime capture rule whose `match` mode this build does not
  implement, instead of silently treating it as `anchor`.

  The two modes scan different things: `anchor` is a syntactic narrow, `broad`
  a whole-language enumerator. Defaulting an unrecognized third mode to
  `anchor` did not degrade the capture, it reinterpreted it — the capture ran,
  matched a fraction of what it was written for, and reported the shortfall as
  a clean pass.

  Discovery now refuses the capture, per file rather than per rule, so one
  unimplemented mode cannot take a rule's other narrows down with it. `verify`
  names the file, the offending value, and the valid modes, so a capture
  dropping out of the run is explained rather than left looking like a rule
  that found nothing.

  Every reason a runtime capture rule is refused is now explained by `verify`.

  Discovery dropped a capture silently for six distinct reasons — not a YAML
  mapping, no `metadata.taskless` block, a `kind` other than `runtime`, a
  non-string `language`, `name` or `id` — and a dropped capture makes a rule
  report nothing, which is indistinguishable from a rule that passed. `verify`
  now names the file and the reason for each.

  Discovery and `verify` share one assessor, so "verify says the rule is fine"
  and "the run silently skipped that capture" cannot come apart.

  A capture declaring a `metadata.taskless.version` this build does not
  implement is now refused rather than read as if it were version 1.

  A runtime rule now has exactly one executable file, enforced rather than
  assumed.

  Only `check.ts` is signed; the capture `*.yml` are inert data the reconcile
  gate neither signs nor reports. A second module beside `check.ts` would be
  code reachable from a blessed entry point without being blessed itself — one
  relative import away — so tampering with it bypasses the gate while `check.ts`
  still matches its blessed digest. Such a rule is refused, and `verify` names
  the file.

  Every extension a check could import is covered, not only `.ts`, and the
  search is recursive: "one import away" is not "one directory away", so a
  nested directory would otherwise carry unsigned code straight past the check.
  A rule's `.tests/` fixtures are excluded at any depth, since a check reads
  real files under a root and a fixture that is itself TypeScript is ordinary.

  A generated rule can arrive as a file set.

  `files: [{ path, content }]`, each path relative to
  `.taskless/rules/<engine>/<id>/`, validated against `ENGINE_LAYOUTS` — so
  "is this a complete rule" is answered from the table the CLI dispatches on
  rather than from per-engine prose. `files` and `content` are mutually
  exclusive, and the legacy single-`content` payload every published CLI
  receives keeps working unchanged.

  Completeness is enforced because every missing piece fails silently: a
  runtime rule with no `check.ts` is never blessed and is held, and a Vale rule
  with no `.vale.ini` has no matcher enabling it and never fires. Both leave
  `check` exiting 0.

  Delivered paths are refused before anything is written: absolute paths, `..`
  segments, backslashes, unnormalized segments, duplicates (including two paths
  differing only in case, which are one file on a case-insensitive filesystem),
  and one path being an ancestor of another. The whole set is assessed as a
  unit, so a refused delivery leaves no directory behind rather than a
  half-written rule that verifies as broken two steps from the cause.

  The generated API types now carry the delivery union, and the client narrows
  on it.

  `rules` is published as `SingleContent | Sg | Vale | Runtime` rather than one
  shape with optional fields, so a runtime file set states `signature` as
  required. Reading `content` or `tests` off a rule no longer type-checks
  without asking which variant arrived, which is the property doing its job:
  the client cannot treat an unsigned runtime rule as deliverable.

  It also closes a case that reached the filesystem. A payload carrying neither
  `files` nor `content` fell through to the single-content branch and handed
  `yaml.stringify` an `undefined`, which returns the string `"undefined"`
  rather than throwing. The rule file was created and its contents were that
  word. It is now refused before the directory exists.

  A rule the service blessed is now repaired, instead of only reported.

  `check` used to parse reconcile's `unsafe`, `unknown` and `missing` verdicts
  and read none of them. `unsafe` (bytes that drifted from what the server
  blessed) and `missing` (a rule the server expected and this disk never had)
  are now re-fetched from `POST /cli/api/rule/{ruleId}/restore`. `unknown` is
  not, because a file the service never issued has nothing to fetch; it gets an
  explanation instead, since "on your disk, never issued" is ordinary and read
  as an unexplained skip.

  Restored bytes are verified against the signature reconcile ALREADY sent,
  not against the one the restore response carries. Checking a response against
  itself proves only that the service is internally consistent, which it would
  also be if it returned a newer generation of the rule. Restore repairs a rule;
  it does not upgrade one, and that is now a property with a test rather than a
  promise.

  Nothing repaired runs in the pass that repaired it. Restore rewrites the
  working tree and promotes nothing into the current run, so an `unsafe` rule
  stays withheld; the next `check` reports the repaired signature and is blessed
  through the ordinary path. A repair that cannot happen is a notice, never a
  failed `check`, because a rule that was not repaired stays withheld and that
  is already the safe state.

- a1ba72f: Reclaim a reference stub whose recovery instruction names a CLI build you are no longer running.

  Every stub outside `.taskless` ends with the line that makes a missing canonical file recoverable: "If `<path>` does not exist, run `<command>` from the project root to restore it, then read it." That command was frozen at whichever build wrote the stub. Install a nightly once and go back to the released CLI and every install afterwards reported "up to date" while the line kept pointing at `npx @taskless/cli-nightly@<pinned>` — a version that may no longer be published, in exactly the situation where the reader has nothing else to fall back on.

  An install now rewrites a stub whose recovery command names a build other than its own, with one exception: the released, version-free `npx @taskless/cli init` is left alone by every build. It resolves for any reader, so a nightly has no reason to replace it, and the released and nightly builds do not rewrite each other's stubs on repeat installs. Stub bytes written by a released build are unchanged.

- 319afda: Rule repair now takes a drifted rule's id from the reconcile entry that reports it, rather than parsing it out of the reported `check.ts` path. The server sends `ruleId` on every `unsafe` entry, so the parse and its fallback are gone. The parse tied repair to a filesystem layout that has moved twice, and a further move would have broken it silently: a wrong id, a 404 from restore, and a rule left unrepaired and unexecuted with nothing reported.

  A reconcile entry that arrives without a usable `ruleId` is now skipped with a notice instead of becoming a request. The service's schema requires the field, but the CLI decodes the response with a cast rather than a schema, so a rollback or a regression could previously send the CLI to `/cli/api/request/undefined/restore`. This covers `missing` as well as `unsafe`; the rule stays withheld, which is already the safe state, and the notice reaches the `--json` envelope so a CI run can see it.

- 2f8016b: `check`, `verify` and `test` no longer migrate `.taskless/` as a side effect of
  reading it.

  Migration `0005` moves and deletes tracked files, and these three commands
  performed it on the way to doing their real work. So a command whose whole job
  is to report rewrote the repository, with nothing on the human path to say so:
  the diff landed in whatever commit came next, and in CI it ran on every
  checkout.

  It also made a migration impossible to verify. Comparing findings before and
  after cannot be done when asking the question performs the change, so a
  migration that silently dropped a rule could not be caught by the one check
  that would catch it.

  These commands now refuse a project whose scaffold is behind, name
  `taskless init` as the fix, and leave the working tree untouched. The refusal
  carries `SCAFFOLD_MIGRATION_REQUIRED` on the `--json` envelope, distinct from
  the existing `SCAFFOLD_VERSION_MISMATCH`, which is the opposite direction and
  asks the caller to upgrade the CLI instead.

  The cost is a wall the user meets once after an upgrade, where before they met
  nothing. That is the visible version of the same event.

  `init --json` is new, and carries the `migrated` field that `check`, `verify`
  and `test` used to report. The field followed the behaviour rather than being
  dropped: a CI script still needs to know the working tree was rewritten and
  what moved. It is gone from those three envelopes, where it can no longer
  occur; it was always optional and conditional, so nothing that read it
  correctly breaks.

- aa4ee7b: `@taskless/cli/node/runtimes` publishes the engine binary resolver.

  It exports `resolvePlatformBinary` along with the `AST_GREP_BINARY` and
  `VALE_BINARY` specs, so a service that verifies a generated rule can locate the
  same ast-grep and the same Vale that `taskless check` executes, instead of
  pinning the engine version by hand in a second place.

  The second pin is the problem it removes. A generator sandbox pinned
  `@ast-grep/cli` at 0.41.1 while this package pinned 0.45.2, and a capture that
  narrows differently across those four minors verifies clean in the sandbox and
  matches nothing on the machine that runs it — a rule that passes its gate and
  never fires, with both sides reporting success. Installing this package and
  asking it where the binary is makes the engine version a consequence of the CLI
  pin rather than a fact tracked alongside it.

  `node/` is in the specifier because resolution spawns each candidate to make it
  identify itself, reads the filesystem, and consults `PATH`. `/prompts` and
  `/layout` remain host-free and a Worker still imports them; the build now
  requires every published export to declare which of the two it is, so this
  entry's exemption is written down rather than inferred from a missing list
  entry.

  Resolution still reports a miss as `{ path: undefined, tried }` rather than
  throwing. That is what lets `check` lose one engine instead of the whole run,
  and it is why a verifier should fail closed on `undefined` itself: a sandbox
  whose optional dependency did not install resolves nothing for the same reason a
  laptop does, and skipping verification there reports a clean generation for a
  rule nothing checked.

- b2ae152: `@taskless/cli/reference.json` now states how its fixtures group into cases, and names the tree its paths are relative to. `version` is `2`. Corpus v1 has not appeared in a released version, so the two ship together and no consumer ever sees the change; the `version` field is the compatibility signal for this artifact, not the package version.

  `tests` was a flat `{ path, content }[]`, so recovering which files belong to which case meant knowing that a `runtime` case is a directory, a `vale` case is a document, and an `sg` rule's cases are `valid:`/`invalid:` keys inside one ast-grep test file. That is a fact about this repository, and every consumer transcribed it. It cost the Cloud eval team a rule that failed the fixtures shipped beside it: their request format carried one anonymous blob per case, so the two-file `runtime` case could not be expressed and the rule was graded against half of itself.

  `tests` is now an object carrying a `grouping` discriminant, the same file list, and — for the groupings the CLI itself defines — the cases, each naming the path a runner is handed and the files it holds. `sg` publishes `grouping: "ast-grep-test"` and no cases, because that grouping lives inside ast-grep's own documented schema rather than ours.

  A new top-level `layout` block publishes the rule tree — `.taskless/rules/{engine}/{id}`, which file is the rule for each engine, where its config and captures go — and each entry carries its own resolved `directory` and `ruleFile`. Without it the corpus published paths relative to a root it never named, so a consumer materializing a rule had to assume where the CLI looks. Every value is generated from the table the CLI dispatches on, so it cannot describe a layout the CLI does not implement.

  `taskless verify --json` and `taskless test --json` now report, per rule, which published constraint a rejection violated: `violations` pairs a `constraintId` from `reference.json`'s `constraints[]` with the message reporting it. `errors` is unchanged and still carries every message, so this is additive — a consumer reading only `errors` sees what it saw before. Previously, mapping a rejection back to the rationale the corpus publishes meant matching on our wording, and rephrasing an error message is not a breaking change, so that mapping rotted silently.

  An error no published constraint describes is left unattributed rather than given the nearest plausible id, because a wrong attribution sends a reader to a rationale that does not explain their failure.

  New export `@taskless/cli/schemas` publishes the shapes that output is produced from: the `verify`/`test` envelope, the per-engine rule-verify schemas, and the constraint and error-envelope types. A consumer parsing our JSON hand-writes an interface for it today, which is a copy nothing checks — the CLI can add a field or change what one means and the copy stays confidently wrong. Data only: nothing there reaches the filesystem, a process, the network or the command tree, and the build refuses to emit it if that changes.

  The entry ships its own copy of zod, deliberately. Resolving the consumer's would make validation depend on whichever version resolved on their side, so the same payload could parse there and not here and the schema would stop being a statement about what this CLI emits. `parse()` is also stronger than a JSON Schema of the same shape — it strips keys it does not declare, where a JSON Schema validator hands the object back unchanged.

  The CLI remains the execution surface. No `verify()` or `test()` function is exported: both spawn a vendored platform binary, so anywhere a function call could run them `npx @taskless/cli verify --json` runs too.

  `@taskless/cli/layout` gains `TASKLESS_DIRECTORY` and each engine's `fixtureLayout`.

- 56d00a6: Calls the rule service's renamed `/cli/api/request` paths instead of the
  deprecated `/cli/api/rule` family.

  The id was never a rule id. `POST` returns a ticket, `GET` returns N rules each
  carrying their own `id`, and the service's own spec, its `meta.ticketId` field
  and its SQL all called it a ticket — the route was the outlier. Both identifiers
  still ride every response and the legacy paths still serve, so nothing changes
  for anyone; this moves the CLI's calls before the deprecation window closes.

  `generate:api` now vendors the API's OpenAPI document to
  `src/generated/api.schema.json` alongside the generated types, so a contract
  change arrives as a readable diff rather than only as regenerated declarations,
  and a test reads that document to fail if any source file still calls a path the
  API marks deprecated.

- 702a65c: `resolvePlatformBinary` now reports which tier answered.

  `PlatformBinaryResolution` gains `source` — `platform-package`,
  `node_modules/.bin`, or `PATH`. Only the first is the pinned install, so only it
  tells a caller the binary is the one this CLI ships.

  The entry's documentation previously said to gate that on `isPlatformBinary`. It
  cannot: that checks a file exists and answers `--version` as the right tool,
  which every tier satisfies by the time a path is returned, so a second call is
  always true. A consumer following the advice would have believed it had required
  the pinned engine while a `PATH` binary of any version passed. The one consumer
  this was written for had already worked that out and hand-rolled a prefix
  comparison against a package root it derived itself, which is this resolver's
  search order copied into another repository.

  `tried` still names the actual package rather than the tier, because a failure
  saying `platform-package` is less actionable than one naming something a user
  can install.

  Also adds a test that each engine version constant matches the
  `optionalDependencies` pin that installs it. The existing vendor-contract tests
  spawn each engine and assert `--version` matches the constant; neither is
  sufficient alone, since those read the binary the pin installed and never look at
  the pin. The constants are not published: a consumer wanting the pinned engine
  reads `source`.

  A third check closes the last link: each engine is spawned from **inside its
  pinned platform package** and its `--version` compared to the constant. The
  existing vendor-contract tests spawn whatever resolution returned, which is the
  pinned package only when that tier wins, so they closed this by luck of ordering
  rather than by asserting it. `source` is what lets the tier be required instead
  of assumed.

- 42c0574: `init` now prints a banner when an install moves the CLI version, telling you to
  reload skills or start a new session.

  An AI tool reads its skill and command listing once, at session start, so a
  session that is open during an upgrade keeps serving the previous copy for the
  rest of its life. Nothing errors. Because a Taskless recipe is embedded in the
  bundle at build time rather than fetched, a stale skill names a stale CLI
  invocation and serves a stale recipe, so the answer is wrong rather than
  missing.

  The banner fires on a version move in either direction, which covers an upgrade,
  a downgrade, and a stable/nightly swap. A first install is not a move and stays
  quiet, as does re-running an install on the version already recorded.

- 8f4df96: `taskless rule meta` now says why it has no data, instead of reporting the rule as missing.

  The `.taskless/rule-metadata/<id>.yml` sidecar is written from the `meta` block of a rule status response, and the rule service does not populate that block. No sidecar has ever been written, so `rule meta` failed with `RULE_NOT_FOUND` for every id, including rules plainly on disk. It now fails with the new `RULE_META_UNAVAILABLE` code and an explanation, and points at the ticket id that actually drives iteration.

  `rule improve` now reports `RULE_NOT_FOUND` when the service has no such ticket id, instead of folding that 404 into `NETWORK_ERROR`. The two ask for different things: one says re-check the id, the other says retry.

  The `improve-rule` recipe no longer routes through `rule meta`. It takes the ticket id from the `ruleId` field of `rule create --json`, which is the id the iterate endpoint is addressed by, and falls back to the local-only flow when nobody has it. `rule-meta`, `rule`, `delete-rule`, `create-remote-rule`, and `create-sg-rule` were corrected where they described the sidecar as something that exists.

- 37b49e1: Document where a runtime rule's test fixtures go.

  `create-runtime-rule` described a rule directory as `captures/*.yml` plus
  `check.ts` and said nothing about `.tests/`, so an agent authoring a runtime
  rule had no statement of the fixture layout at all. `verify-rule` reported
  runtime tests as "not run" without saying what was not being run.

  Both now state it: cases live in `.tests/pass/` and `.tests/fail/`, and a
  case is a **directory** whose path is the `root` the harness hands the
  check, so it may hold as many files as the case needs. That last part is
  load-bearing rather than incidental — a runtime rule exists because its
  evidence spans more than one file, so a layout allowing one file per case
  could not express the rules the tier is for.

- 74a0e63: A runtime rule can no longer disappear from `check` without being reported. An
  unreadable `captures/` directory was read as "this rule has no captures", so the
  rule was dropped before it was signed and appeared in neither the executed nor
  the skipped list: `check` printed nothing about it and exited 0. The same
  swallow made an unreadable `.tests/` directory report as a missing fixture, and
  an unreadable `.taskless/rules/runtime/` root removed every runtime rule at once,
  so a project whose only rules are runtime printed "No rules configured" and
  exited 0. Separately, a rule blessed by the server and then lost during
  materialization is now reported as skipped, whatever caused the loss.
- 63634d1: The installed `.taskless/README.md` and Taskless skill no longer describe a
  layout two migrations old.

  Both named `rule-tests/`, a directory `0005` deletes, and the README described
  rules as living under `sg/rules/` and `vale/rules/` rather than the current
  `rules/<engine>/<id>/`. The skill line is the one that mattered most: it is a
  trigger description, so it taught an agent to look in a directory the migration
  had removed.

  `0001` writes the README on every run and says it "overwrites stale content
  from older versions", which is true and not sufficient. Migrations only run
  above the recorded version, so a project already at 5 never ran `0001` again
  and kept its stale copy permanently. Migration `0006` rewrites it, so an
  existing project gets a correct description rather than only new installs.

  The README's layout section is now derived from the rule layout table instead
  of described beside it, so the words cannot disagree with the directories they
  describe. `LATEST_SCHEMA_VERSION` is exported for the same reason: tests
  hardcoded the current version in ten places, and the version matrix listed
  prior versions literally, so each new migration silently stopped covering the
  version it had just made prior.

- af1045e: A terminal `unsupported` now says why, instead of always blaming the plan.

  The message was hardcoded to an entitlement explanation and ignored the
  `error` the service sends with the status. That was accurate while the only
  way to reach `unsupported` was an account lacking a capability. The service
  now also terminates a request as unsupported when the CLI is below the floor
  a runtime rule needs, and a user on an older CLI was being told to upgrade
  their plan: they would ask an administrator for a capability they already
  had, and the one command that would have fixed it was never mentioned.

  The service's reason now wins whenever it sends one. The entitlement text
  remains the fallback for an `unsupported` that arrives without a reason, and
  a blank reason counts as none rather than printing a heading with nothing
  under it.

- ba65178: Vale moves to 3.20.0. The last release vendored 3.18.0, so 3.19.0 is part of
  this crossing too and no consumer sees it on its own.

  An exception zone that did nothing now takes effect. Vale records the region
  each `<!-- vale <id>.<id> = NO -->` and `= YES` pair covers and suppresses the
  alerts inside it, where an inline pair at a continuation indent used to be read
  once per block and cancel itself out silently. A marker already sitting in a
  project's documents was inert and is now live, so findings can disappear with
  nothing reporting the drop. `taskless agent update` says how to tell that from
  a rule that broke.

  Directives also reach `scope: raw` rules now, which they never did before. A
  rule about a shell command, a flag, or a package name was exempt-or-remove with
  nothing in between, and can be exempted case by case again. At `raw` scope the
  directive line is itself linted text, so a rule whose token appears in its own
  id reports a finding on the marker that silences it.

  `sequence` accepts `exceptions`, which the derived vocabulary picked up and the
  schema now allows.

  Carried over from 3.19.0: Elixir (`.ex`, `.exs`) gained comment and `@doc`
  extraction, so it leaves the plaintext fallback for the comment tier. This
  narrows what a Vale rule matching Elixir reports — the code body is no longer
  prose, and findings that came from it disappear silently. MDX gained coverage in
  the other direction, since a JSX element's children are read as the Markdown
  they are, so prose inside a wrapping component such as `<Steps>` or `<Aside>` is
  linted where it previously was skipped, and carries the component name as a
  `text.class.<name>` scope a rule can target.

  Every row of the format-tier table was re-probed against the 3.20.0 binary and
  none of them moved. The direction that table cannot report was checked at the
  source instead: the v3.19.0...v3.20.0 tree adds no format handler, so no format
  was learned.

## 0.11.0

[Compare with v0.10.2](https://github.com/taskless/cli/compare/v0.10.2...v0.11.0)

### Minor Changes

- f7ee186: Partition `.taskless/` by rule engine. Migration `0004` moves ast-grep rules to `sg/rules/` and `sg/rule-tests/`, the runtime tree to `runtime/rules/` and `runtime/rule-tests/`, and scaffolds an inert `vale/`. Files move byte-for-byte, so runtime rule signatures survive.

  The directory a rule sits in now **is** its engine: dispatch reads the path and never parses a rule file to decide who owns it. `check` runs ast-grep against the committed `.taskless/sg/sgconfig.yml` instead of generating an ephemeral config each run.

  A rule engine the CLI does not recognize is now rejected with a message instead of failing silently: an unsupported engine from the server previously exited 0 with no output, which read as success.

  Runtime rules are discovered under `runtime/rules/` rather than the pre-migration `runtime-rules/`. Migration `0004` moves that tree byte-for-byte, so the signatures the server validates are unchanged.

  `check` and `rule verify` read the committed `.taskless/sg/sgconfig.yml` rather than writing an ephemeral config on every run, so the config ast-grep uses is the one you can edit and review. A pre-migration rule set still gets a generated config, so an unmigrated project keeps running.

  Existing projects keep working without action. The pre-`0004` `.taskless/rules/` still runs as ast-grep, and a delivered rule that names no engine is still treated as ast-grep — a rule engine this CLI does not recognize is rejected rather than guessed at. A migration that would have to merge a file into an engine directory now refuses up front with `SCAFFOLD_CONFLICT` rather than failing part-way.

- d4fca88: Add a `@taskless/cli/prompts` subpath export exposing the CLI's knowledge prompts as importable, topic-keyed render functions.

  `getPrompt(topic, options?)` and the `PROMPTS` map return fully rendered recipe text, with every `%(KEY)s` placeholder already resolved from values the package holds, so a consumer never handles a template dialect. Topic names are typed as `PromptTopic` and start at `static`, the one recipe a service-side consumer can act on; everything else stays internal until a consumer needs it. `PromptOptions` covers the anonymous variant, a `packageManagerDlx` override, and `header: false` for callers placing the text in an LLM system prompt, where the CLI version in the header would otherwise churn the prompt-cache key on every publish.

  The export is sourced from the same embedded recipes and the same render path `taskless help <topic>` serves, so the two surfaces cannot drift, and it carries no CLI runtime, so a Worker can import it without pulling in the command tree.

- 8c91857: Name the CLI by its full invocation everywhere an agent is told to run it.

  Agent recipes said `taskless agent route` — a binary almost nobody has on `PATH` — in 114 places, `npx @taskless/cli …` in 40 more, and only the second form was rewritten for non-prod builds. A nightly's recipes therefore sent readers to the released package. All of it now renders through one new sprintf variable, `%(TASKLESS_CLI)s`, which resolves to a caller-supplied invocation, else the build's own invocation when that build is not prod, else the agent-fill marker `<taskless-cli>`.

  `@taskless/cli/prompts` gains `getInstructions(topic, options?)` and `getRawInstructions(topic, options?)`, both returning `{ text, variables }`. The raw form hands back the unrendered template and the list of variables it contains, so a host that knows its own launcher can render the text itself; `variables` comes from sprintf-js's own parse rather than a regex over the template. `PromptOptions.invocation` is the only way a consumer sets `TASKLESS_CLI` — the render path stays free of `process` so it remains importable from a Worker.

  Fixes launcher detection in user-facing error messages. `getCliPrefix()` read only `npm_config_user_agent`, which every pnpm entry point sets, so running the CLI from a `package.json` script told the user to run `pnpm dlx @taskless/cli@latest`. Detection now reads the path the binary was launched from, recognizes npx and `pnpm dlx` only, and answers "unknown" for everything else. The package specifier comes from the build target, so a nightly's error messages name `@taskless/cli-nightly` at its own version.

- a5cff75: Report a missing GitHub remote as a boundary on remote rule generation, not as a broken repository.

  Remote rule generation needs a verifiable org, which comes from a GitHub `origin`. Local rule authoring, `verify`, `test` and `check` do not, and never did. Previously all three no-remote situations failed with one code and a message telling the user to fix their repository, which reads as a setup or auth problem rather than as one tier being unavailable. A project that is not a git repository at all, such as a notes vault, had no obvious path forward.

  Three codes replace the single collapsed one, because the remedies differ and an agent has to pick one:

  | Code                      | Situation                             | Remedy                          |
  | ------------------------- | ------------------------------------- | ------------------------------- |
  | `NOT_A_GIT_REPOSITORY`    | the directory is not a git repository | `git init`, or author locally   |
  | `NO_ORIGIN_REMOTE`        | a git repository with no `origin`     | add a remote, or author locally |
  | `UNSUPPORTED_REMOTE_HOST` | an `origin` that is not GitHub        | author locally                  |

  `NO_GITHUB_REMOTE` is **retained** and remains a valid member of the error-code contract, so consumers and recipes that branch on it keep working. Error codes are an agent contract: adding one is safe, renaming one is not.

  Each message now names the local authoring path that still works, so the refusal is something a reader can route around rather than a dead end. None of the three is ever reported as an authentication failure, which is pinned by a test: an agent that saw `AUTH_REQUIRED` here would send the user through `auth login`, which cannot fix any of them.

  Telling "not a git repository" from "no `origin`" needs a second question, since both fail the same `git remote get-url origin` call. That probe runs only on the failure path, so an ordinary run still spawns one process rather than two.

  `taskless info --json` now also reports `repositoryUrl` and `ghOwner`, so a caller deciding whether remote generation is available reads the same resolution the CLI enforces instead of shelling out to git and reaching a different answer. `repositoryUrl` is the canonical GitHub URL or `null`; `ghOwner` is the owner segment or the literal `[unknown]`. Both resolve without failing, including on a host with no git installed, and both are present under `--anonymous` because capability state is not auth state. `taskless auth` is unchanged and stays plain text.

  Telemetry now records `gh_owner`, so it is possible to see which GitHub owners use the CLI, including on anonymous runs. It resolves from the git remote rather than from the token, and is the owner segment when one is found or the literal `[unknown]` when not, so runs with no resolvable owner stay countable rather than disappearing from aggregates. `gh_owner` rather than `gh_org` because the first path segment of a GitHub URL is an organization or a user account, and telling them apart needs an authenticated API call an anonymous run cannot make; owner type is never inferred.

  `route` no longer offers remote generation when no GitHub owner is identifiable, reading `ghOwner` from the `info --json` call it already makes rather than re-deriving the remote, and says the tier is unavailable rather than silently dropping it. `create-remote-rule` guards the same constraint itself, before it collects anything, for the times an agent reaches it without going through `route`. Both state that `auth login` does not fix it: no GitHub owner is a property of the project, not the session.

- 38f7676: `taskless update` now tells an agent what an upgrade changed for the rules already in a project, and records when that work is done.

  **BREAKING for anyone scripting `taskless update`.** It used to mean "reinstall the skills non-interactively", which is what `taskless init --no-interactive` already does through the same code path, and what running `taskless` does on its own. Scripts relying on the old behavior should call `taskless init --no-interactive`.

  The word is reclaimed for the job an agent actually needs. Running the CLI migrates the `.taskless/` layout and refreshes skills: that is the directory, and it is automatic. No migration can rewrite the rules themselves, and a rewriter that now requires a `fix`, or a rule whose matching semantics shifted under a new engine, is a question about content. An agent that has run a migration and watched it succeed will otherwise reasonably conclude the upgrade is finished.

  `taskless update` with no flags serves a ledger: one section per release, in order, saying what that version means for existing rules. Sections are cumulative, and a version with nothing to do says so explicitly, because an agent cannot tell "nothing here" from "nobody wrote this". The first entry covers 0.11.0: the newly required `fix` on rewriters, Markdown's block-only grammar and its two opposite failure shapes, `sg run --lang` accepting alias spellings, and the matching-semantics changes that alter what a valid rule matches with no error at all.

  `taskless update --reconciledTo=<version>` records that the walk finished, in a new `rules` section of `.taskless/taskless.json` alongside the existing `install`. It stores the CLI version and the ast-grep and Vale versions the rules are now valid against.

  The two namespaces are separate because they drift. `install` records how the scaffold got here and moves on a skills refresh; `rules` records what the rules are valid against and moves only on a completed reconciliation. Keying rule work off `install.cliVersion` would let an agent skip entries it never performed, and it would fail quietly: the walk would report nothing to do while the rules stayed wrong.

  The version is validated rather than trusted. A value ahead of the installed CLI is rejected, since this build carries no entries for it, and the marker is never moved backwards.

  `taskless info --json` reports both namespaces, so an agent reads where to start from the same payload it already fetches.

- 6b07695: Ship Vale as per-platform binary packages.

  The CLI now declares `@taskless/vale-<os>-<cpu>` as `optionalDependencies` pinned
  to an exact version, so installing it also brings down a verified Vale binary for
  the host platform — no lifecycle script, and nothing to download at runtime. Only
  the matching platform installs; unsupported hosts install cleanly with none
  present and continue to fall back to a `vale` found on `PATH`.

- 0e03ee9: Add Vale as a second static-tier rule engine, give every engine one rule layout, and rename the agent-facing command.

  `check` now dispatches by engine and runs ast-grep, Vale, and runtime rules
  concurrently, merging their findings into one result set. An unavailable Vale
  reports itself and the other engines still return. A Vale that times out or
  rejects its config fails the check rather than passing as a clean run.

  **Every rule is now one directory**, `.taskless/rules/<engine>/<id>/`, holding
  the rule, any per-engine config, and its tests in `.tests/`. Writing a rule
  means creating a directory and deleting one means `rm -rf`. Nothing outside it
  is touched either way, so concurrent authors never collide on a shared file.

  Vale rules carry their own `.vale.ini` declaring which files they apply to.
  The single config Vale reads is assembled from those per-rule files on each
  run, gitignored, and regenerated, so hand edits to it have no effect. ast-grep
  keeps its `files`/`ignores` inside the rule and needs no second file.

  **`rule verify` is replaced by two path-addressed commands.** `verify <path>`
  checks that a rule has the components its engine requires and needs no tests,
  so it works while you're still authoring. `test <path>` runs the rule's tests,
  after running `verify` and stopping if that fails. Both take a rule directory,
  an engine directory, or nothing at all for the whole project, and both report
  one result per rule. Addressing by path rather than id removes the ambiguity
  that arose when two engines held the same rule id.

  Projects on an older layout migrate automatically on the next command.

  **BREAKING: `taskless help <topic>` is now `taskless agent <topic>`.** The
  command is named for who reads it. Agents fetching a procedure are not asking
  for help, and the old name is gone rather than aliased.

  **BREAKING: topics are addressed by a single token.** `taskless help rule
create` becomes `taskless agent create-sg-rule`; multiple positionals are no
  longer joined into a topic key. A topic name is now a literal string an agent
  copies rather than a phrase it can reorder. The renames:

  | Was                | Now                                     |
  | ------------------ | --------------------------------------- |
  | `rule create`      | `create-sg-rule` / `create-remote-rule` |
  | `rule improve`     | `improve-rule`                          |
  | `rule delete`      | `delete-rule`                           |
  | `rule verify`      | `verify-rule`                           |
  | `rule meta`        | `rule-meta`                             |
  | `static`           | `create-sg-rule`                        |
  | `existing`         | `create-legacy-rule`                    |
  | `engine-selection` | `route`                                 |

  `route` now applies the engine reasoning itself and names a concrete
  `create-*-rule` topic, so `engine-selection` is removed rather than renamed —
  its criterion is stated once, in `route`. Every authoring recipe is rewritten
  for the rule-directory layout.

  **BREAKING for `@taskless/cli/prompts` consumers.** `engine-selection` is no
  longer exported. `TOPICS` is now `create-sg-rule`, `create-vale-rule`, and
  `create-runtime-rule`, so a consumer that decides an engine can reach the
  procedure for each destination. Because the export is a string union, a
  consumer passing the removed name dynamically breaks on upgrade rather than at
  build time.

### Patch Changes

- 87abaf3: Fix the pass/fail counts reported when a rule's `ast-grep` tests fail.

  `ast-grep test` echoes the source of a failing test case, and `verify` scraped
  its counts with unanchored regexes over stdout and stderr combined — so a
  fixture containing text like `'7 passed; 0 failed'` was read as the summary and
  `verify` reported `✗ failed (7 passed, 0 failed)` for a run that actually had 0
  passed and 1 failed. The counts are now read from the summary line itself
  (`test result: ok.` / `Error: test failed.`), with ANSI colors stripped first.

  This only affected the reported numbers, never the pass/fail verdict, which
  comes from the exit code — but those numbers are handed to the agent driving
  `improve-rule`, where a wrong count can steer the next edit. Test output is also
  now decoded with a `StringDecoder` per stream, so a multi-byte character split
  across a chunk boundary is no longer mangled.

- 8e4084c: Upgrade the vendored ast-grep from 0.41.0 to 0.45.2, and add `Markdown` and
  `Dart` to the languages `sg` rules can target.

  **One breaking change reaches user rules.** A `rewriters:` entry now requires a
  `fix:`. It was optional in 0.41.0, and the regenerated rule schema makes
  `verify` name the offending rewriter directly. It cannot be migrated for you:
  `fix` is replacement text, so a tool can find every affected rewriter but
  cannot write one. Nothing shipped here uses `rewriters:`, so this only affects
  rules you wrote yourself. Elsewhere the schema barely moves: `matches:` widens
  from a plain utility-rule id to also accept a parameterized call object, which
  is backward compatible, and the top-level property set is unchanged.

  **`Markdown` is narrower than the name suggests, and the routing recipes now
  say so.** tree-sitter-markdown splits its grammar into block and inline halves
  and ast-grep exposes only the block tree. `atx_heading`, `setext_heading`,
  `fenced_code_block`, `list_item`, `paragraph`, `section` and `document` are
  real kinds, and headings discriminate by level. Everything inside a line is one
  opaque `inline` node: there is no `link`, `emphasis` or `strong_emphasis`.
  Naming one is a config error that exits 8 and takes the whole scan with it;
  writing it as a pattern instead matches nothing forever with no error at all.
  So "link text must not read click here" is a Vale rule, not an `sg` rule, and
  "every doc has exactly one h1" is neither, because ast-grep has no count and no
  absence assertion. `.md` is the first extension both static engines claim, so
  `route` now says which question each answers rather than leaving it to the file
  extension.

  Also: the `sg` alias is deprecated as of ast-grep 0.45.0 and prints a banner to
  stderr on every run. On a host where only `sg` resolves, that banner used to be
  decoded into user-facing messages as if an engine had reported it. It is now
  stripped.

- 307fb3a: Keep a whole-project `check` out of the paths git ignores.

  `check` reported prose findings from inside gitignored directories. The case
  that surfaced it was a git worktree at `worktrees/<name>/`, which is a complete
  second checkout: every Vale rule fired again over another branch's documents,
  including code an agent was mid-edit on. That makes the finding count move when
  a worktree appears or disappears with nothing in the output explaining why, and
  the general shape is the same for `dist/`, vendored trees, and local scratch
  directories — a check reporting on files nobody maintains.

  Only one engine was wrong, which is why it was hard to attribute. ast-grep's
  walker is the `ignore` crate and `sgWalkArgv` has always passed `--no-ignore
hidden` without `vcs`, so a bare scan already skipped `worktrees/`; measured
  against ast-grep 0.41.0, it skips a hidden-_and_-ignored `.turbo/` too. Vale
  has no notion of a VCS and walked everything. So the two static engines
  disagreed about which files the project contains, and only the prose findings
  duplicated. On a fixture repository with a worktree present, a bare `check`
  went from 6 findings to 4; the two that left were both Vale, both a second copy
  of a finding already reported against the tracked file.

  The set comes from `git ls-files --others --ignored --exclude-standard
--directory -z`, which is the complement of the tracked-plus-untracked set the
  question is usually phrased as. The complement is the one that scales:
  `--directory` collapses a wholly-ignored directory to a single entry, so
  `node_modules/` costs one line rather than forty thousand, and the result is
  short enough to hand Vale as `--glob` exclusions without meeting `ARG_MAX`. No
  new dependency — `.gitignore` is not one file or one syntax question once
  nested ignore files, `.git/info/exclude`, a global `core.excludesFile` and
  negation patterns are involved, and git already answers all of it in one call.

  The exclusion belongs to the walk `check` chose for itself. `check
worktrees/probe` names an ignored path deliberately and still checks it, on the
  same terms as the existing `.taskless/` exclusion. A directory that is not a
  git repository, or a host with no `git` on its `PATH`, gets an empty ignore set
  and the walk that shipped before this change. Standing _inside_ an ignored
  directory is treated as explicit too: git answers `./` there, meaning
  "everything here", and honouring that would return an empty check with nothing
  saying why.

  The converter skip notice no longer names files inside ignored paths. An
  `.adoc` under `worktrees/` is not a file this run declined to convert; it is a
  file this run was never going to open, and naming it would send the reader to
  investigate a directory the exclusion is there to keep out.

- 1fb9dda: Rewrite the CLI README around what you actually do with Taskless: installing it,
  driving it from your coding agent with the `taskless` skill and `/tskl` command,
  running `taskless check` in CI, and where to find the docs. Telemetry — and the
  two environment variables that turn it off — is now stated plainly instead of
  being left to the source.
- 93ed5ec: Name Codex in the install picker, so Codex users can see that it supports them.

  Codex has always been detected and installed into `.agents/`. The tool-selection
  step just never said so: it read `Claude Code / Cursor / OpenCode / Agent
Skills`, and the entry that serves Codex is the one whose label only makes sense
  if you already know `AGENTS.md` is the file Codex reads. A GPT-centric founder
  looked at that list and concluded we did not support GPT. He was wrong, and the
  list is why he thought it. Somebody who believes their harness is unsupported
  does not file a bug, they leave.

  The picker now offers a `Codex` row alongside the generic `Agent Skills` row,
  both pointing at `.agents/`. Two rows for one directory is deliberate: people
  scan a list for the name of the tool they use, and `Agent Skills` still has to
  be there for anyone on a harness the catalog does not enumerate. Neither label
  is redundant, so neither one goes.

  That makes the catalog a list of rows rather than a list of directories, which
  was an assumption the code held in three places. A single `.agents/` selection
  used to match one row; it now matches two, and would have been pre-checked
  twice, planned twice, written twice, and reported twice in the install summary.
  The pre-checked set, `detectSelectedDirectories`, and the install plan all
  collapse the catalog on `dir` first. The dedupe is on the directory rather than
  on the Codex row specifically, so the next pair of rows that share a
  destination inherits it instead of reintroducing the bug. Ticking either row
  selects `.agents/` once, and ticking both is the same install as ticking one.

- f13d501: Stop corrupting non-ASCII characters in ast-grep's error output.

  `runAstGrepScan` and the runtime narrow both decoded ast-grep's stderr one
  chunk at a time with `chunk.toString()`. A multi-byte UTF-8 sequence split
  across a chunk boundary was decoded as two invalid sequences, and both halves
  became replacement characters before the pieces were joined — the original
  bytes unrecoverable by then. Each stream now uses a single `StringDecoder`,
  flushed on close, matching what the Vale runner and `verify` already do.

  The corrupted text only ever reached an error message, so no scan result was
  ever wrong. But that message is the one a user reads when ast-grep rejects a
  rule file, naming a rule id or a path — which is exactly where a non-ASCII
  character turns up.

- 71f4394: Tell the routing recipe what the local engines can actually read.

  `route` chose between `sg`, `vale`, and the runtime tier on the shape of the
  evidence alone, and had nothing to say about language reach — so a rule over a
  GitHub Actions workflow was escalated to `create-runtime-rule`, which needs a
  login, because nothing stated that ast-grep parses YAML. It does. Nothing in
  the repository could have said so either: the vendored ast-grep schema types
  `language` as a bare string with no enum, `verify` never checks the field, and
  `detect --json` reports the repo's own languages in a different vocabulary.
  Vale self-reports nothing at all.

  `route` now states both engines' reach, and `create-vale-rule` repeats Vale's
  where a matcher is written. Both read the lists from constants pinned to the
  engine versions this CLI ships, rather than from prose typed into the recipe —
  an engine bump that changes what a binary parses now fails a vendor-contract
  test instead of leaving a confident, wrong sentence in front of an agent.
  Vale's reach was measured by probing the shipped binary, tier by tier, since it
  publishes no capability listing.

  The Vale half carries a hazard worth naming on its own. Vale supports
  reStructuredText, AsciiDoc, XML, DITA, and MDX by shelling out to an external
  converter, and this CLI ships none of them — so one such file caught by a
  rule's glob exits 2 with an `E100` and abandons the whole run, silencing every
  other Vale rule over every other file. `create-vale-rule` had been offering
  `[*.{md,mdx}]` as its example of widening a matcher.

  `.xml` is the one entry where naming the converter is not enough. It needs
  `xsltproc` **and** an XSLT stylesheet, and a stylesheet is document-specific, so
  there is nothing to ship and installing the program does not make `.xml`
  lintable — unlike `asciidoctor`, which genuinely fixes `.adoc`. Vale says so
  differently depending on the host, too: `xsltproc not found` where the program is
  absent, `no XSLT transform provided` where it is present, and macOS ships
  `/usr/bin/xsltproc` while a typical Linux CI image does not. The contract test
  now asserts Vale's checker tag, which is the same everywhere, rather than a
  substring of the converter name.

- 9e886b8: Spell the telemetry property `ghOwner` rather than `gh_owner`.

  Telemetry names events in `snake_case` (`cli_run`, `cli_check_completed`) and properties in `camelCase` (`cliVersion`, `durationMs`, `errorCount`). `gh_owner` was added in the previous change with the event convention applied to a property by mistake, and it was the only property in the codebase spelled that way.

  No migration is needed for anyone reading this: the property was introduced in this same unreleased cycle, so no stable build ever emitted `gh_owner` and no saved insight can be filtering on it.

  The convention is now stated normatively in the `analytics` spec, so it can be checked rather than inferred from whichever names happen to exist.

- 87392fa: Make `--help` work on every command, instead of running the command.

  `taskless check --help` printed no usage — it ran `check`. So did every other
  subcommand: `--help` was parsed as an unrecognized flag and the command body
  executed anyway, which meant asking `init` how it works installed skills, and
  asking `check` how it works migrated the `.taskless/` scaffold. The only place
  help worked was the bare `taskless --help`, whose own output tells you to run
  `taskless <command> --help`.

  `--help` and `-h` are now recognized at every depth, including nested commands
  (`taskless auth login --help` describes `login`, not `auth`), and a working
  directory passed before the command (`taskless -d ./repo check --help`) no
  longer confuses which command you asked about. The usage text itself is
  unchanged, and nothing else about how commands run has changed.

- ac83a00: Hold the agent-facing recipes to the house writing style.

  `packages/cli/src/agent/*.txt` is bundled into the published CLI and served by `taskless agent <topic>`, so it is text users and agents read on every authoring run. It was the largest prose surface the house-style rules did not cover. `no-em-dashes`, `no-blocklist-phrases` and `no-hedging` now reach it, and the 270 existing em and en dashes are rewritten as periods, commas, colons or parentheses depending on what each one was doing.

  No instruction changed meaning. The recipe-content tests, which assert exact phrases from `route.txt`, `create-sg-rule.txt`, `create-vale-rule.txt` and others, all still pass.

  Two scoping notes worth knowing for anyone widening further. These files are `.txt`, which Vale treats as plain text: there is no markdown parser, so fenced blocks and code spans are **not** skipped the way they are in a `.md` file, and command examples are checked as prose. And `create-vale-rule.txt` and `verify-rule.txt` are excluded from `no-hedging`, because both teach rule authoring through a worked example named `no-simply` and the token appears throughout as an identifier rather than as hedging.

- 32da4f9: Stop the engine-partition migration from relocating a rules tree that is already partitioned.

  A `.taskless/` with no `taskless.json` — a manifest that was never committed, or was deleted — reads as version 0, so every migration runs against it. Migration `0004` then applied its `rules/` → `sg/rules/` move to a tree already in the current layout, burying every rule at `.taskless/sg/rules/sg/<id>/`; `0005` scaffolded fresh empty engine directories over the gap. Nothing errored. `check` scanned a tree with no rules in it and exited 0 on a clean report, so a project that had silently stopped being checked was indistinguishable from one that passes.

  `0004` now reads the shape of `.taskless/rules/` before moving it. A tree holding engine directories and no loose rule files is newer than the migration, not older, so it is left alone. A genuinely pre-`0004` tree of flat `rules/<id>.yml` files still moves wholesale, as before. And a tree holding both — an already-partitioned layout with a stray `rules/<id>.yml` beside it, as a merge-conflict leftover produces — migrates only the stray files: moving the directory to collect them would carry the partitioned rules down with it, and `0005` never brings them back, which is the same silent clean pass by another route.

- 8d9d9cf: A project with no recorded rules marker now walks the ledger from the beginning, and `taskless update --rules` replaces `--reconciledTo=<version>`.

  Previously an absent `rules.reconciledTo` meant "nothing to walk", on the reasoning that a project created at the installed version has no history. That was right about new projects and wrong about every existing one: a project that predates the ledger has had none of its entries applied, so reading absence as up to date silently excused exactly the population the entries were written for. The 0.11.x entry would have reached nobody.

  Absent now means `0.0.0`, so every section applies. New projects stay correct because `init` stamps the marker at creation, which is what makes the two distinguishable: present means accounted for, absent means predates the ledger. The stamp never overwrites an existing marker, so re-running setup cannot reset one a real walk earned.

  `--reconciledTo=<version>` is replaced by the flag `--rules`, which stamps the running CLI's version. The value was never load-bearing: the CLI knows its own version, the only sensible endpoint of a walk is the installed one, and accepting a value only made it possible to claim a walk that did not finish. Removing it removes the two guards that existed to police it and every way of supplying it wrongly. The backwards guard remains, because an older CLI running on the same project would otherwise rewind the marker.

  The ledger heading is now `Migrating to 0.11.x`, since the entry describes the release series rather than one patch.

- e25117b: Report the `.taskless/` layout migration on the `--json` envelope.

  `check`, `verify`, and `test` migrate the scaffold before they can do their real
  work, and that rewrites files in the working tree: rules move into per-rule
  directories, configs are deleted, `taskless.json` and `.gitignore` are rewritten.
  Until now the only trace was one line of prose on stderr, so a CI script reading
  `{"success":true}` had no way to learn that its checkout had changed underneath
  it. The migration would then land in an unrelated commit, or run mid-suite and
  fail tests that had nothing to do with the change being made.

  Those commands now carry a `migrated` field when, and only when, a migration
  ran:

  ```json
  {
    "success": true,
    "results": [],
    "migrated": {
      "from": 3,
      "to": 5,
      "applied": [4, 5],
      "files": {
        "added": [".taskless/rules/sg/no-eval/no-eval.yml"],
        "modified": [".taskless/taskless.json"],
        "removed": [".taskless/sgconfig.yml"]
      }
    }
  }
  ```

  The field is absent when nothing happened, so presence is the signal and no
  consumer has to read empty arrays to decide. Paths are relative to the project
  root and sorted.

  The migration keeps happening automatically, because these commands need a known
  layout to run at all and the alternative is a hard failure on every upgrade. The
  human notice improved to match the new field: it names the source and target
  versions up front, and prints the files it touched on completion.

- 0cc713e: Split the release pipeline so each workflow file carries one release design.

  `release.yml` held two jobs with opposite trust properties behind one header.
  It is now `release-cli-changeset.yml` — which reads contributor-authored
  changesets and opens the Version Packages PR holding no npm credential and no
  OIDC identity — and `release-cli.yml`, which keeps the credential-free
  "is this version already on npm?" gate together with the publish job it
  protects, so an OIDC-capable job is never instantiated on an ordinary merge.
  `vale-binaries.yml` is renamed `release-vale.yml` to match.

  The build and publish steps themselves are unchanged — same triggers, same
  `permissions: {}`, same action pins, same OIDC trusted publishing behind the
  same `npm-production` approval. Two operational details do differ: `check` and
  `publish` no longer share the `release-*` concurrency group, and the release
  now runs as two workflow runs instead of one, so its check contexts are
  `Release CLI Version PR / …` and `Release CLI / …` rather than `Release / …`.
  Neither is a required check.

  The header comments also get one correction: they claimed `npm-production` had
  no required reviewers, and it has had one all along, so a release has always
  waited for a human approval that the file said was not there.

  Publish unreleased work on `main` as `@taskless/cli-nightly`.

  Every push to `main` that has changesets pending now publishes the CLI under a
  second package name, stamped `<next-version>-<yyyymmddhhmmss>x<short-sha>` — so
  merged-but-unreleased behavior is installable with `npx @taskless/cli-nightly`.
  A nightly is the same build as the release it anticipates and keeps the
  `taskless` executable, so it is a drop-in; the rename happens at pack time, so
  `@taskless/cli`'s own version history stays releases-only. Installing both
  globally collides on the binary and is unsupported.

  Two credential-free gates decide whether anything is built — pending changesets
  first (before any install), then whether the commit already has a nightly — so
  the publishing job is never instantiated on an ordinary push, and the merge of a
  Version Packages PR publishes the real release and no nightly with no rule
  special-casing it.

  A nightly now ships instructions for itself. The skills, commands, and recipes
  a nightly installs name `npx @taskless/cli-nightly@<version>` — pinned to the
  build being installed — instead of `npx @taskless/cli`. Previously a nightly
  carried the released CLI's text verbatim, so an agent following it ran the
  released binary: no error, just instructions for a different package, on a
  build installed precisely to exercise unreleased behavior. The version is
  stamped once and passed to both the build and the pack, so the version the
  instructions name is always the version on npm, and a nightly build without a
  valid version fails rather than falling back.

  The nightly's duplicate-suppression gate also now fails closed. An unreadable
  registry response used to read as "this commit has no nightly", and since each
  build stamps a fresh timestamp, a re-run after one would have published a
  second nightly for the same commit successfully and silently.

- 226061d: A nightly now reports the version it is, not the release it anticipates.

  Installing a nightly wrote the previous release into `.taskless/taskless.json`
  — `install.cliVersion: "0.10.2"` — while the skills written beside it, by the
  same command in the same run, pinned every invocation to
  `@taskless/cli-nightly@0.11.0-…`. The manifest attributed the install to a
  version that never performed it, which matters because `install.cliVersion` is
  what answers "what installed this?", and that question gets asked precisely
  when someone is running a nightly to reproduce unreleased behavior.

  A nightly's version is stamped when the publishable artifact is produced, and
  the committed `package.json` is deliberately left untouched — so the build was
  reading a file that could not know the answer. It now takes the same stamp that
  names the published package, so the version a nightly reports and the version
  it sends an agent to are the same string by construction.

  This also corrects `taskless --version`, the CLI version in recipe headers, and
  the `cliVersion` telemetry property on nightly builds. Released builds are
  unaffected. A nightly that cannot determine its own version now fails the build
  rather than quietly reporting the released one.

  The build now also refuses to emit a nightly whose reported version and
  embedded invocation disagree. Both derive from the same stamp, so they cannot
  diverge today — but that was true of the two values in this bug as well, right
  up until one of them started reading `package.json` instead. Deriving from one
  source is not the same as being checked against it.

- c4a252b: Onboarding now reads the routing surface before it proposes rule candidates.

  The `onboard` recipe asked the agent to synthesize its bullet list of
  hypothetical rules first and consult `route` only afterwards, once per accepted
  bullet. So the list a user picked from was written without knowing what kind of
  rule anything would be, or what the repository already lints — and a candidate
  with nowhere to go looked exactly like a good one until the user had already
  chosen it.

  The recipe now fetches `taskless agent route` and runs `taskless detect --json`
  before proposing anything, and each bullet carries the destination it would
  route to: `- no-direct-db-access [sg]: …`. The annotation is provisional —
  `route` still decides for real at materialization time, when it has the rule's
  full description — but an unroutable candidate is now visible while it is still
  cheap to drop.

  The destination criterion itself has not moved. It is still defined once, in
  `route`; onboarding reads it rather than carrying a copy that would drift.

- a7ec7a1: Complete the `help` → `agent` rename. The user-facing command was renamed in
  0.10.0, but the internals kept the old name: the recipe directory moved from
  `packages/cli/src/help/` to `packages/cli/src/agent/`, the `cli-help` OpenSpec
  capability is now `cli-agent`, and the shipped skill and `/tskl` command no
  longer tell agents to run the removed `npx @taskless/cli help <topic>` (they
  now use `agent`, with the single-token topic names — `route`, `improve-rule`,
  `delete-rule`, `create-sg-rule`, and siblings).

  **Telemetry rename (hard cut, no dual-emit).** The `cli_help` event is renamed
  to `cli_agent`. The `topic` property is unchanged. PostHog dashboards keyed on
  `cli_help` will need updating — nothing is emitted under the old name.

- bafeeed: Stop a nightly from writing a `.taskless/README.md` that sends the reader to
  the released package.

  `.taskless/README.md` is written into the user's repository and overwritten on
  every migration run, so what it names is shipped content. It hardcoded
  `@taskless/cli@latest`, which meant a nightly wrote a README instructing its
  reader to install the release over the nightly they had installed minutes
  earlier to exercise unreleased behavior.

  The obvious repair was not available. `applyCliInvocation` rewrites
  `npx @taskless/cli` and `npx @taskless/cli@latest` and nothing else, and the
  README shows two launchers, so routing it would have corrected the `npx` line
  and left the `pnpm dlx` line naming the release. One right line beside one
  wrong one is worse than two consistently wrong ones, because it looks fixed.

  So the two halves of the answer are now handled separately, which is how
  `util/package-manager.ts` already frames it. The **specifier** is a build-time
  fact and was the whole bug: it comes from `pinnedSpecifier()` and is applied to
  both launchers, so a nightly names `@taskless/cli-nightly` at its own version
  on the `pnpm dlx` line and the `npx` line alike. The **launcher** is a runtime
  fact and stays a menu in every build. This file is read long after it is
  written, by someone who may reach for either package manager, and detecting the
  launcher would make its bytes depend on how one particular run happened to be
  launched, in a file many projects commit and the migration rewrites every time.
  A `self` build, whose invocation is a path that no launcher fronts, gets that
  one invocation instead of a menu. A released build's README is byte-identical
  to before.

  The `agent` topic index carried the same defect in its human-facing hint and is
  now routed through `applyCliInvocation`, which is all that line needs.

  Third time for this defect class, so it also gains a lint rule of its own.
  `no-unrouted-cli-invocation` reports a string literal under `packages/cli/src/`
  that names the released package outside a call to `applyCliInvocation`. It sits
  on source rather than on the build output because nothing about the artifact
  distinguishes routed content from unrouted content: a prod build legitimately
  contains every one of these strings, and the rewrite happens at runtime.

- afb4831: Let ast-grep rules see inside hidden directories such as `.github/`.

  ast-grep's file walker skips dot-directories unless told otherwise, and
  `runAstGrepScan` never told it otherwise. No `sg` rule could match anything
  under `.github/`, `.circleci/`, `.vscode/` or `.husky/`, so `check` reported
  nothing and exited 0 on a workflow file it flags correctly the moment the same
  bytes live in a non-hidden directory. Vale has no such blind spot, which left
  the two static engines disagreeing about whether `.github/` existed at all.
  Both `check` and the runtime engine's ast-grep narrow now pass
  `--no-ignore hidden`.

  Only `hidden` is passed, and deliberately not `vcs`: `.gitignore` is still
  respected, so the wider walk does not start reporting findings in `dist/` or
  anywhere else a project has already said it does not want scanned. Rule
  discovery is untouched — `ruleDirs` walks by its own rules, so a rule's
  `.tests/` directory is still skipped rather than parsed as a rule.

  `.taskless/` is excluded from the wider walk, because it is hidden too and
  reaching it is not a fix. A rule definition is structured YAML full of `id:`,
  `language:`, `severity:` and `rule:` keys, so an ordinary user-written Yaml rule
  fires on the CLI's own rule files — a finding in a directory the user did not
  author and cannot edit without disabling their rule. The exclusion applies only
  when `check` walks the whole project on its own; an explicit path stays a
  request, which is the rule the Vale runner already follows.

  `.git/` is excluded on the same terms. ast-grep has no exclusion of its own for
  it and `.gitignore` does not list it, so the default hidden-directory skip was
  the only thing holding it back: without this, a whole-project `check` descended
  into `.git/objects` and `.git/logs` on every run, and `.git/hooks/*` scripts
  matched language rules never meant to lint VCS internals.

  Both engines now decide "whole project" the same way, and it is no longer
  `paths.length === 0`. An explicit `.` is normalized to the literal path `"."`
  before it reaches either runner, so a length test read the most ordinary way of
  asking for a whole-project check as a user-named path and skipped the exclusions
  — `check` was clean while `check .` reported findings inside `.taskless/`. Vale
  was already wrong in the same way and for the same reason, independently of the
  hidden-directory change, so the predicate is now shared rather than written
  twice.

- 066e5d8: Stamp a `self` build with the release it anticipates rather than the one it follows.

  `build:self` reported the committed package version, so on a `main` carrying
  unreleased work it wrote `install.cliVersion: "0.10.2"` into the committed
  `.taskless/taskless.json`. That names a release predating the tree, and it is
  indistinguishable from the value a real install of that release would write, so
  the file silently lost whatever it held.

  A self build now stamps `<next>-self`, where `<next>` is what the pending
  changesets propose. The suffix names what the build anticipates rather than what
  it follows, and it is unmistakable in a diff. It is safe for the reconciliation
  ledger, which compares the numeric core, so `0.11.0-self` and `0.11.0` are the
  same version to a walk, exactly as a nightly and its release are.

  Only the `self` target changes. A prod build still reports the committed
  version.

- 73cdc45: Fail `test` for an ast-grep rule that never demonstrates it can fire.

  `verify` checked that a rule's `-test.yml` existed and never read what was in
  it, and `ast-grep test` reports an empty `invalid:` bucket as `1 passed; 0
failed` and exits zero. A rule whose fixtures were all `valid:` therefore
  reported `ok: true, ran: true` while `check` found nothing anywhere — verified
  looking verified, having proved nothing. `test` now counts the `valid:` and
  `invalid:` entries across every test file a rule owns and requires both, which
  is the rule Vale fixtures have always been held to.

  **This rejects rules that passed before.** Any sg rule with an empty or absent
  `invalid:` bucket now fails `test` until a fixture is added that the rule
  actually matches. That is the intended effect: adding one is how the underlying
  mistake surfaces.

  The mistake that prompted this is worth knowing about, because the pattern
  looks correct. A trailing `$$$` next to a comma does not mean "zero or more" —
  the comma is itself an AST node, and under ast-grep's default `smart`
  strictness every node in the pattern must match, so `fetch($URL, $$$REST)`
  never matches `fetch(url)` and silently starts at two arguments. A leading
  `$$$` is worse: `foo($$$, $A)` collapses to exactly one argument. Upstream
  considers this intended and 0.45.2 behaves identically, so there is no version
  to upgrade to; write the pattern as an object with `strictness: ast` to ignore
  the separator, or use `any:` with one branch per arity. `verify --schema` now
  carries a worked example, and the behaviour is pinned against the vendored
  binary so a bump that changes it fails loudly.

  `create-sg-rule` states all of this where a pattern is written: the arity table
  measured against the pinned binary, both remedies and the fact that
  `strictness: ast` moves a trailing `$$$` from two arguments to one rather than
  to zero, and the fixture requirement with a case on each side of an arity
  boundary. It also names ast-grep's `language:` vocabulary from the same pinned
  constants — nothing local validates that field, an unrecognized spelling takes
  the whole scan down, and `Tsx` is a different parser from `TypeScript` rather
  than an alias. `improve-rule` gains the two notes that matter when a rule is
  rewritten rather than written: read the pattern for a comma-adjacent `$$$`
  before reporting it as too narrow, and re-check both fixture buckets after the
  service returns a narrowed rule.

- 9e87aa6: Stop a rule with no tests from failing every other rule's ast-grep test run.

  Migration `0005` created a rule's `.tests/` only as a side effect of moving a test file into it, so an ast-grep rule that had no test at version 3 — or one whose test file did not match the `<id>-YYYYMMDD-test.yml` shape the migration can attribute to a rule — arrived in the new layout with no tests directory at all. Assembly then named that directory as a `testConfigs` entry anyway, and ast-grep 0.41.0 treats a `testDir` it cannot read as fatal to the whole invocation rather than to the one rule: `taskless test` on _any_ rule died with `Cannot read rule directory .taskless/rules/sg/<other-id>/.tests` and exit 6, naming a rule the author had never touched. `--filter` does not scope that away, so there was no way to run one rule's tests around it.

  `0005` now gives every `rules/sg/<id>/` a `.tests/`, holding a committed `.gitkeep` when it would otherwise be empty — git does not track empty directories, so without one the repair would not survive a commit and the failure would come back in CI. Assembly separately omits any `testDir` that is not on disk, which is what rescues a project a nightly already stamped at version 5: migrations short-circuit once the manifest is at the latest version, so those installs never re-run the amended `0005`, and the same state is reachable at any version by creating a rule directory by hand. Neither change turns a missing test into a pass — `verify` still reports "No test file found" and `test` still reports "Skipped: no test file found", both reading the rule directory rather than the generated config.

- 3927c29: Tell the reader how to restore a canonical file a reference stub cannot find.

  The stub written into `.claude/`, `.cursor/`, `.opencode/`, and `.agents/` was
  two sentences: this is a stub, read `.taskless/skills/<name>/SKILL.md`. When
  that canonical file is not on disk, the agent does not fail to find a skill. It
  finds the skill, follows it to a path that does not exist, and the stub says
  nothing about what to do next. Command stubs had the identical shape and the
  identical dead end.

  Two ordinary situations produce it. An install writes untracked files, so a
  worktree created before they are committed has the stub and not the canonical
  file, which is how it was first hit. And a project that ignores
  `.taskless/skills/` commits the stub and never the canonical file, permanently.
  Nothing in the CLI causes the second case: `addToGitignore` is only ever called
  with `.env.local.json`, `/sgconfig.yml`, and `.run/`. A repository that builds
  the CLI makes that choice for itself, and this one does.

  Both stubs now carry one more line naming the command that restores the file.
  The command is `init` rather than a bare run, because a bare invocation
  installs only from a TTY; without one it prints a preamble and hands off to
  `agent`, which is precisely the context an agent reading a stub is in. And it
  is this build's invocation rather than a hardcoded `npx @taskless/cli`, passed
  through the same rewrite canonical content uses, so a `dev` or `self` build
  names its own binary and a nightly names the nightly instead of sending someone
  to install the released package over it.

  Stub frontmatter still carries no version, and nothing added here varies per
  release, so the footprint outside `.taskless` moves once and then holds. A stub
  already on disk is rewritten once by the next install, detected on a fragment
  of the sentence that is the same in every build so a prod install and a local
  one do not rewrite each other's stubs on every run.

- 5031fbd: Stop deriving `--json` error codes from the text of an error message.

  `rule create` and `rule improve` chose between `AUTH_REQUIRED` and
  `NO_GITHUB_REMOTE` by running `/git remote|origin/i` over the human-readable
  message that `resolveIdentity` threw. The codes exist so a machine consumer
  never parses English, and the code itself was being picked by parsing English.
  It happened to be right only because both repository-URL messages contain the
  words "git remote"; rewording or translating either one would have silently
  told every `--json` consumer to log in when the real problem was the project's
  git remote.

  Each failure now throws a `CLIError` carrying its own `CLIErrorCode`, and both
  call sites read that field through one shared helper. No new code was added.

  The emitted codes for existing scenarios are unchanged:

  | Condition                                   | Code               |
  | ------------------------------------------- | ------------------ |
  | Not logged in                               | `AUTH_REQUIRED`    |
  | Not a git repository, or no `origin` remote | `NO_GITHUB_REMOTE` |
  | `origin` remote is not on `github.com`      | `NO_GITHUB_REMOTE` |

  One code does change, for a scenario that is unreachable today: an unexpected
  throw from the org-resolution step now reports `INTERNAL_ERROR` rather than
  whichever of the two codes its wording happened to match. That step swallows
  every network and HTTP error and falls back to a nil-UUID org subject, so it
  cannot fail in normal operation; anything escaping it is a CLI bug rather than
  a state the caller can act on.

- a596e54: Close the gaps in `create-vale-rule` that produce a rule which is green
  everywhere and reports nothing.

  A malformed Vale rule fails loudly. A Vale rule that is merely _wrong_ passes
  `verify`, passes `test`, and never fires — and nobody re-checks a green rule.
  The recipe now documents each of those failures as an observed behavior of the
  pinned Vale binary rather than as a caution in principle:
  - **The measured `scope` vocabulary**, with what each value actually reaches.
    `raw` subsumes `code` and `text`; `~` negation and `&` chaining are accepted;
    and a negation over a scope Vale does not know (`~fenced`) is a silent no-op
    that removes the exclusion you wrote the rule for.
  - **`scope` is per-rule.** Taskless assembles one config per run, which invites
    the assumption that scopes interact. They do not.
  - **A `raw`-scoped rule cannot be suppressed** by `<!-- vale Rule = NO -->`,
    because it reads the unparsed document — so a rule about a shell command needs
    `raw` and trades away per-case exemption.
  - **A punctuation-only token needs `nonword: true`**, because Vale wraps every
    token in word boundaries and an em dash has no word character on either side.
  - **How to scope a rule _out_**, with a second matcher assigning `NO`.
  - **Collocation guidance** for a banned word, checked by writing the `pass/`
    fixture from the literal sense first.
  - **Fixture design for a subject that appears in code**: `fail/` must carry it
    inline, fenced, and in prose.
  - **`limit`** in the common-fields table, **`vocab`** with the per-check fields
    it actually belongs to, and that Vale loads only `.yml` — a style file renamed
    to `.yaml` is silently not loaded at all.
  - **Fixtures run under an isolating config**, so a green `test` is not evidence
    the rule's matcher glob reaches any real file.

  Vale's check types are now enumerated from the binary rather than the docs.
  There are **twelve**, not eleven: the docs fold `readability` into `metric`.
  The per-check field tables are measured the same way, which corrects three
  published claims: `capitalization` takes `prefix` (singular) and rejects
  `prefixes` and `suffixes`, `capitalization` rejects `ignorecase`, and
  `occurrence` rejects `exceptions` and `vocab`.

  `verify` now schema-checks a Vale rule structurally, before Vale is invoked.
  It previously validated `level` and the presence of the rule's `.vale.ini`, so
  `extends: nonsense` and `scope: fenced` both verified clean. It now also checks:
  - **`extends`** against the twelve check types, naming the accepted set.
  - **`scope`** as a grammar over measured operands — a bare value, a list, `~`
    negation, `&` chaining — rather than a flat enum, which would have rejected
    working rules. It is deliberately stricter than Vale in one place: a negation
    over an operand Vale does not know (`~fenced`) fires on everything, having
    silently lost its exclusion, and is rejected.
  - **Per-check fields**, so a field belonging to another check type is caught
    before Vale reports `E201`. `consistency` and `spelling` are exempt because
    the binary accepts any key on those two.

  The ordering is the point for two of the three: Vale reads one assembled config
  per run, so an unknown `extends` or a foreign field reaching the binary takes
  down **every** Vale rule's findings, not just the offending rule's.

  The schema is hand-authored, because Vale publishes no JSON Schema and its
  machine-readable field knowledge is behind a paid hosted MCP. What holds it to
  the binary is a corpus of 82 minimal rules, each with a document it must flag,
  run through both the vendored Vale and the schema, asserting the two agree —
  with guards so that a rule which "did not fire" because its fixture was
  unreachable cannot pass as a measurement. A Vale upgrade that changes the
  vocabulary fails a test that names the value.

- 4960987: Stop one AsciiDoc file from disabling every Vale rule in the project.

  Vale supports AsciiDoc, reStructuredText, XML/DITA and MDX, but it parses none
  of them by itself — it shells out to `asciidoctor`, `rst2html`, `dita` or
  `mdx2vast`, and the `@taskless/vale-*` packages ship the binary with none of
  those alongside it. On a host without the converter Vale does not skip the file:
  it prints one `E100 [lintAdoc] Runtime error` on stderr, writes nothing at all to
  stdout, and exits 2. The abort is Vale's own and it is not scoped to the file
  that caused it, so every finding from every other file in the run was destroyed
  before it was ever serialized. Measured against the example project, adding a
  single `.adoc` took a check that reported five Vale findings across four files
  down to zero — reported as a raw JSON blob among the results, and exiting 1 the
  same way any ordinary failing check does.

  `runVale` now excludes the converter-dependent extensions from Vale's own walk,
  so the rest of the project is checked normally and the skipped files are named
  in a notice that says which converter would put them back in scope. The tiers
  live in one table in `rules/capabilities.ts` — the same record the agent recipes
  render their format lists from — measured against the pinned binary rather than
  transcribed from documentation. That is how `.asc` and `.rest`, a third AsciiDoc
  spelling and a second reStructuredText one that crash identically and were in
  neither bug report, ended up covered. Measurement also corrected four
  extensions that a documentation reading had put in the wrong tier: `.tex`,
  `.rmd`, `.mkd` and `.mkdn` are all read as plain text by this Vale, not parsed,
  so excluding them would have dropped files Vale lints perfectly well. A
  per-extension test re-measures every row against the real Vale — each tier by
  the property only that tier has, since ordinary prose fires in all of them — so
  a version bump that moves a format between tiers fails there instead of silently
  turning the engine off again.

  The engine moves to Vale 3.18.0 in the same release, and the table carries a
  standing instruction to re-measure every row on a version bump — so every row
  was re-probed against the new binary rather than carried over. Eight moved.
  `.mdx` gains a native parser and leaves the unsupported tier, so a matcher like
  `[*.{md,mdx}]` — the worked example above — is legitimate again, and `[*.{md,typ}]`
  takes its place as the broken one. `.typ` moved the opposite way: Typst now
  parses through `typst2vast`, an external program this build does not ship, so a
  Typst file is excluded from the run rather than read as prose the way 3.17.1
  read it. `.rmd` and the new `.qmd` and `.myst` are parsed as markup, and `.qml`,
  `.scss` and the new `.qdoc` are comment-aware where they previously fell through
  to plain text.

  The `.typ` move is the one that mattered to get right. An extension missing from
  the table is read as prose, which is harmless — but the moment Vale routes it to
  a converter, that same omission is a crash that takes down every Vale rule in
  the run. Bumping the binary without re-measuring would have introduced exactly
  the failure this table exists to prevent, under an extension nobody was
  watching. Re-probing also caught one change the release notes do not mention:
  PHP comment extraction now requires a real `<?php` tag, where 3.17.1 linted a
  bare `//` comment without one.

  Two details are load-bearing and were both wrong on the first attempt. Vale
  honours exactly one `--glob` and keeps the last, so the `.taskless/` exclusion
  and the format exclusions have to travel as one negated alternation or the first
  is silently discarded. And Vale matches a `--glob` against the basename only
  when the pattern contains no `/` — combined with `.taskless/**` the whole
  expression goes path-wise, at which point a bare `*.adoc` stops matching
  `docs/guide.adoc` and the crash survives one directory down from wherever it was
  tested. Vale's error output is also decoded now rather than forwarded verbatim,
  so a failure reads as a sentence naming the missing program instead of a
  five-field JSON object.

  **These formats are now stated as unsupported rather than as needing a tool.**
  The notice used to end "Install it and put it on your PATH to have these files
  checked", which offered a path this build does not ship, does not test, and for
  `.xml` cannot deliver — an XSLT stylesheet is specific to the document, so no
  install makes it lintable. It also made behaviour host-dependent: macOS ships
  `/usr/bin/xsltproc` and typical Linux CI images do not, so the same repository
  checked differently depending on the machine. The exclusion is unconditional
  for that reason, and the programs are still named as the reason rather than as
  a remedy.

  The comment tier was reconciled against Vale's own documentation at
  docs.vale.sh/formats/code, which adds `.bsh`, `.csx`, `.pod`, `.py3` and `.sbt`
  once measured. It also documents `.pyi`, `.qml` and `.scss` as comment-aware,
  and on 3.17.1 a bare non-comment line in each of them lints. 3.18.0 makes the
  claim true for `.qml` and `.scss` and still not for `.pyi`, which stays in the
  plaintext tier. That divergence is the argument for probing rather than
  transcribing: the docs describe whatever Vale is current, and copying the list
  would have shipped `.pyi` as comment-aware and been wrong for both builds. `.pod` is a reminder of how easily this is misread — it lints Perl
  comments but not POD blocks, so probing it with `=head1` looks like no support
  at all.

- 616c14e: Derive the Vale rule schema's vocabulary from the vendored binary instead of
  transcribing it by hand.

  `pnpm generate:vale-schema` runs the pinned Vale against rules it writes itself
  and emits `src/generated/vale-vocabulary.ts` — twelve check types, three levels,
  ten per-check field tables, twenty-eight scope operands, two open scope
  families — plus a divergence report. `src/schemas/vale-rule.ts` imports it and
  stays what it was: the zod layer, the scope grammar, and the error messages that
  explain blast radius to an author. Every corpus row that predates the generation
  passes against the generated schema unmodified, and rows were added to cover
  ground the generation newly measured.

  One of those measurements found a real gap. Vale decodes a check's own fields
  case-insensitively, so `Tokens:` means `tokens:`, but a few keys are read off
  the raw mapping before that decode and are not synonyms of their capitalised
  spellings. Assuming that set was the three header keys was wrong: `scope` and
  `name` are read literally too, so `Scope: raw` fails the run with
  `E201 has invalid keys: 'scope'` while the schema, having lowercased it, was
  accepting it. For `scope` that was the worse half of the bug, because
  canonicalising the key also routed the value past the scope grammar, which is
  the only thing that ever inspects it. The set is now derived as a per-key
  two-run differential (the lowercase spelling must run clean; the capitalised one
  either runs clean too or draws a diagnostic) and emitted as
  `VALE_LITERAL_KEYS`, with corpus rows for `Scope:`, `Name:` and, as the contrast
  that keeps them from proving too much, `Tokens:`.

  What a transcription lost was not the answer but the question. Every value in the
  previous schema _was_ measured — by a script that was then discarded, leaving the
  next person to raise `VALE_VERSION` with a failing test and no way to reproduce
  the measurement it was failing against.

  The measuring is also where the errors live, so the generator is built around one
  rule: **every verdict comes from the process exit status and the structured JSON
  output, never from matching stdout against an error phrase.** A Go panic contains
  no `has invalid keys` string, so a phrase-grep scores a crash as a clean run —
  which is exactly how a tokenless `sequence` rule once came to look like a check
  that validates nothing. A run's outcome is a closed set of `clean`, `diagnostic`,
  `panic`, and `unrecognized`, and the last one is fatal at every call site.

  Two of the four vocabularies are self-enumerating: an unknown `extends` or
  `level` makes the binary name its own accepted set. If either of those lines
  stops matching, generation **fails** rather than emitting a short enum — a
  truncated enum is _stricter_ than the binary, which is the direction that blocks
  rules that would have worked.

  The other two are honest about their limit, and the artifact says so. `E201`
  names the key you got wrong and never the ones you could have used, and an
  unrecognized `scope` raises nothing at all — so field tables and scope operands
  are **verified, not discovered**, from a candidate list seeded from four sources
  with its provenance recorded. A scope verdict is three-valued, and a `scope: raw`
  reach probe must fire on every fixture, so an operand cannot be dropped because
  its fixture was never linted.

  Where the binary and Vale's documentation disagree, `vale-vocabulary-report.md`
  records it rather than either side being quietly dropped: `meta` and
  `meta.class.<kind>` are documented and never fire; `frontmatter` and
  `frontmatter.<key>` fire and are documented nowhere; `consistency` and `spelling`
  validate no keys at all.

- 520a382: Validate an sg rule's `language:` field in `verify`, instead of leaving it to
  ast-grep at `check` time.

  Nothing local had an opinion on the field. The vendored rule schema types it as
  a bare string with no enum, so `verify` returned `ok: true` for any spelling and
  the binary was the first thing to object — in the two ways it objects, both of
  them late:
  - A name ast-grep does not recognize fails `SgLang` deserialization, which
    aborts parsing of the single config Taskless assembles per run. One typo takes
    every _other_ sg rule down with it. `verify` now fails that rule by name,
    prints the accepted spellings, and suggests the obvious canonical one where
    there is one (`C#` → `CSharp`).
  - A recognized name pointing at the wrong parser reports nothing and reads as a
    clean codebase. `Tsx` and `TypeScript` are two parsers, not aliases, so a
    `TypeScript` rule scoped to `**/*.tsx` matches nothing and exits zero.
    `verify` fails that rule, and notices the half-dead case where a `{ts,tsx}`
    glob reaches both.

  Case variants and ast-grep's extension aliases are accepted rather than
  rejected, since ast-grep accepts them itself: `typescript`, `TYPESCRIPT` and
  `ts` all reach TypeScript. They get a notice naming the canonical spelling, so
  rules already written the lowercase way — including the ones in this
  repository — keep passing.

  The `files:` scan reads both shapes ast-grep allows for a glob entry, the plain
  string and the `{ glob, caseInsensitive }` object, so the wrong-parser check is
  not silently skipped for rules written the second way.

- db8adfa: Resolve the ast-grep binary without relying on an install-time step, and drop
  the `@ast-grep/cli` wrapper from what consumers install.
  - **The wrapper moves to `devDependencies`.** The seven `@ast-grep/cli-<platform>`
    packages were already declared in `optionalDependencies`, and the CLI already
    resolved them by path — the wrapper was a leftover whose only job is a
    `postinstall` that hardlinks the binary into itself so its `bin` entries work.
    Nothing here invoked those entries. Consumers now install only the platform
    package matching their host, and the wrapper's `postinstall` — which leaves a
    placeholder text file where the binary should be under `pnpm dlx`'s strict
    isolation — is out of the shipped product entirely. It stays as a
    `devDependency` because `fetch-ast-grep-schema` reads its version.
  - **Platform packages are pinned exactly.** They were carets, and the wrapper
    had been enforcing alignment implicitly by pinning its own
    `optionalDependencies`; without it, two hosts could resolve different ast-grep
    versions against the same rules and disagree about findings. This change makes
    the pin explicit without moving the version; the upgrade itself is a separate
    change.
  - **Binary resolution exhausts every candidate before failing.** It now searches
    the platform package, `node_modules/.bin`, then `sg` and `ast-grep` on `PATH`,
    and throws naming what it tried. Previously it returned a bare `"sg"` and let
    `spawn`'s `ENOENT` be the error, from a caller that could not say where it had
    looked.

  Alpine improves as a side effect: upstream publishes no musl build and marks its
  Linux packages `libc: ["glibc"]`, so today the wrapper's `postinstall` resolves a
  package that does not exist and exits 1, failing the install wherever dependency
  scripts run. Installing now succeeds and resolution falls through to `PATH`.

## 0.10.2

[Compare with v0.10.1](https://github.com/taskless/cli/compare/v0.10.1...v0.10.2)

### Patch Changes

- 1cd0f89: Treat the Taskless organization UUID as the one canonical identity, and become
  forward-compatible with the server's coming identity cleanup.
  - **Stop consuming `installationId`.** It is dropped from the `WhoamiOrg` type
    and from the `taskless rule meta --json` output (it was already optional and
    absent for public repos). The CLI never used it and it should not round-trip
    through us.
  - **Namespace the GitHub org id.** `WhoamiOrg.orgId` is now optional and a new
    `githubOrgId?: number` is added, so a consumer reads `githubOrgId ?? orgId`
    and keeps working across the server's rename. It is a convenience id, never an
    identity.
  - **Identify on the canonical id.** `decodeOrgId` validates the token's `id`
    claim (a UUID string) and the legacy `orgId` claim (numeric, or a numeric
    string) independently: a valid `id` wins, an invalid `id` still lets a valid
    `orgId` through, and a non-numeric `orgId` is rejected rather than smuggled in
    as an identity. PostHog then groups organizations on that canonical id. Tokens
    that don't yet carry an `id` claim fall back to the numeric claim, so grouping
    is unchanged until the server starts sending it.
  - **Always have a known org id.** When neither a matched org nor a token claim
    resolves, the canonical id falls back to the nil UUID
    (`00000000-0000-0000-0000-000000000000`) instead of being absent — so the org
    subject and telemetry group are always a stable, known value and unattributed
    usage lands in one bucket. As a result, a write from a token missing org info
    now sends the nil-UUID subject rather than failing with a re-authenticate
    error.
  - **Tolerate `number | string` on the legacy path.** The canonical `id` stays a
    UUID `string`, but `decodeOrgId` accepts either type since we can't promise
    what a legacy claim carries.

## 0.10.1

[Compare with v0.10.0](https://github.com/taskless/cli/compare/v0.10.0...v0.10.1)

### Patch Changes

- 53b2d30: Add a help recipe for the `detect` command.

  `detect` is a registered subcommand, so it appeared in the `taskless help`
  topic index — but `taskless help detect` had no backing `detect.txt` and fell
  through to "Unknown command", exiting 1. Every other registered command already
  had a matching help file; `detect` was the lone gap. The new recipe documents
  the `--json` output shape (linters, languages, ruleStyles) and cross-links to
  the `route`/`existing` authoring flow that consumes it.

## 0.10.0

[Compare with v0.9.0](https://github.com/taskless/cli/compare/v0.9.0...v0.10.0)

### Minor Changes

- da74920: Send an `x-taskless-cli-version` header on every request to the Taskless service (rule generation, reconcile, `whoami`, and the device-auth flow) declaring the CLI's version. The service uses this to gate capability-dependent responses — notably runtime rules — on the CLI being new enough to handle them; a request without the header is treated as a pre-runtime CLI. The version is also emitted with the CLI's telemetry so usage is recorded client-side rather than inferred server-side.
- 19f4327: Send the acting organization's identity on every write request. The CLI now resolves which Taskless org owns the current repository by matching the repo's git remotes (`origin` → `upstream` → rest) against the canonical owner URLs returned by `whoami`, and sends that org's Taskless UUID as the subject on rule generation, iterate, and reconcile calls. This fixes multi-org users being routed to whichever org their token happened to pin; the server authorizes the chosen org per request. When no remote matches a known org, the CLI falls back to the token's numeric `orgId` claim, so single-org behavior is unchanged.

  The client-side owner-URL canonicalizer is a verbatim port of the server's shared implementation, so both sides compare by exact string equality across SSH, `ssh://`/`git://`, port, and `www.` remote forms.

  `rule create`/`rule improve` now handle two additional generation states: `classifying` (a transient pre-build phase) and `unsupported`, a terminal state emitted when the request needs a capability the organization's plan doesn't include (for example, runtime rules) — surfaced with a clear message and the new `RULE_UNSUPPORTED` error code. When the server can't act on a repository for the selected org (its GitHub App installation doesn't cover the repo, or membership changed), the CLI now explains the coverage cause rather than only suggesting re-authentication.

- f392880: Add server-owned rule reconciliation and runtime rules to `taskless check`. Authenticated runs reconcile the repo's rules against the Taskless service and execute only the server-blessed set. A new class of **runtime rules** (`.taskless/runtime-rules/` — one or more ast-grep capture rules plus a `check.ts` assertion) runs through a local harness: the capture rules narrow with ast-grep, and only on a match is `check.ts` invoked via a bundled `tsx`. Because `check.ts` is arbitrary code, it runs only when its signature is validated by the server; otherwise it is skipped and reported. Adds the `--dangerously-run-scripts` (run runtime rules unverified) and `--timeout` flags.

  (Backfills the changeset that was missed when this work landed across #47, #49, and #50.)

## 0.9.0

### Minor Changes

- 9be2000: Require Node.js 22+ and make `taskless detect` monorepo-aware.
  - **Node floor raised to 22+.** Node 20 reached end-of-life, and detect now uses
    the built-in `fs.glob` walker (Node 22+). This is a breaking engine change,
    which pre-1.0 is a minor bump.
  - **`detect` is monorepo-aware.** A single bounded tree walk (curated ignore
    list + depth cap) finds linter configs and language manifests anywhere in the
    repo, not just the root, so a linter configured in a sub-package is detected
    with its path as evidence.
  - **languages → linters flow.** A linter's dependency evidence is read only from
    its own language's manifest (`package.json` for node, `pyproject.toml` /
    `requirements.txt` for Python), parsed with real parsers (`smol-toml`,
    `yaml`), instead of conflating ecosystems. A malformed manifest drops only its
    own signal.
  - **Dropped the `frameworks` field** from `detect` output. The routing recipe
    never consumed it; the contract now matches its sole consumer.
  - **Filled obvious linter gaps** for languages detect already recognizes:
    golangci-lint (Go), Clippy (Rust), and PHPStan / PHP_CodeSniffer / Psalm
    (PHP).

- 7a29587: Add a local-first rule-routing layer. A new deterministic `taskless detect`
  command plus `route`/`existing`/`static`/`remote` recipes let the agent author
  rules in an existing linter or as a local ast-grep rule on-device, only
  escalating to the login-gated service (with confirmation) when a rule cannot be
  built locally. The skill now engages this routing flow when a user names a
  linter instead of suppressing itself.

### Patch Changes

- a668855: Drop the unused `installedAt` timestamp from the install manifest.

  The timestamp was written into `.taskless/taskless.json` on every install but
  never read, so it only produced spurious diffs in committed manifests (e.g.
  after `pnpm build:self`). A new schema migration (v3) strips it from existing
  manifests, and install output is now deterministic. No user-facing behavior
  changes.

## 0.8.1

### Patch Changes

- b2fd824: Stop stamping a version into reference stubs to keep the footprint outside `.taskless/` stable across releases.
  - **Version-free stubs**: `buildSkillStub` / `buildCommandStub` no longer write `metadata.version` into the reference stubs installed into tool directories. Previously every release that bumped the bundled version counted as drift, so `update` rewrote every stub even when its `name`/`description` were unchanged — pure churn in projects that consume Taskless.
  - **Drift is name/description only, going forward**: `stubFrontmatterDrifted` regenerates a stub when its discoverable `name`/`description` changes — not on every version bump. The canonical version still lives in `.taskless/` (the skill `SKILL.md` frontmatter), which is where staleness checks already read it from.
  - **One-time migration**: `stubFrontmatterDrifted` also treats the presence of a `metadata.version` field as drift, so the next `init` / `update` rewrites each already-installed stub once to strip the obsolete line. After that pass the stub footprint is byte-stable across releases and only changes when the shim's `name`/`description` does.
  - **Command shim cleanup**: removed the stale `metadata.version` from the `/tskl` command source. It had been pinned at `0.6.0` while its body last changed in `0.7.0`; the field was only ever consumed to stamp stubs, so it is now dead.

  No functional change between 0.8.0 and this release — stub frontmatter was never a documented public API. Expect a single one-time rewrite of existing stubs (to drop the version line); thereafter installs and `update` runs no longer report or rewrite stubs purely because of a version bump.

- 48506ff: Make the wizard's tool-selection step manifest-aware so unchecking a location removes Taskless from it.
  - **Manifest-driven pre-check**: the `taskless init` tool-selection multiselect now pre-checks the union of directories recorded in the install manifest and detected tool directories — previously it pre-checked detected tools only. A location Taskless already installed into (notably `.agents/`, which has no detection signal of its own) now shows checked, so it can be unchecked to remove the stubs. The install engine already performed manifest-diffed, target-scoped removal; this only surfaces it in the UI.
  - **Three-state hint**: each entry is hinted by origin — `installed` (recorded in the manifest, takes precedence), `detected` (tool present), or `not detected`.
  - **Itemized removal confirmation**: when unchecking a location triggers removals, the confirm prompt now names each target and its stub count (e.g. `Remove Taskless from .claude/ (2 stubs)?`) instead of a generic message.

  The non-interactive `init --no-interactive` / `update` paths are unchanged, and the canonical `.taskless/` store is never removed.

## 0.8.0

### Minor Changes

- d254b67: Install a single canonical skill/command store with thin per-tool reference stubs.
  - **Canonical store**: `taskless init`/`update` now writes the skill and command content exactly once, to `.taskless/skills/<name>/SKILL.md` and `.taskless/commands/tskl/<name>.md`. This Taskless-owned directory is never a tool install target, so no install or cleanup step can ever delete it.
  - **Reference stubs**: each enabled tool directory (`.claude/`, `.cursor/`, `.opencode/`, `.agents/`) receives a thin reference stub instead of a full copy — an ordinary file (never a symlink) carrying `name`/`description` frontmatter, a `metadata.type: shim` marker, and a body that delegates to the canonical file. This ends the N-identical-copies drift of the previous per-tool full-copy model. `.claude/` and `.cursor/` also receive a `tskl` command stub; `.opencode/` and `.agents/` receive skills only.
  - **Per-target install mode**: `.taskless/taskless.json` records a `mode` (`canonical` | `reference`) per target. The field is additive and backward-compatible — a manifest written before this change reads its entries as `canonical`, so no schema migration is needed.
  - **Self-healing convergence**: `applyInstallPlan` rewrites a reference file unless it is already a current, non-drifted shim stub. Full per-tool copies left by older installs, manually-created symlinks, and stubs whose frontmatter has drifted are all converged into stubs on the next `init`/`update`. The destructive `rm -rf` glob cleanup is removed; cleanup is now driven solely by the recorded-manifest diff and scoped to each target's own directory.
  - **Wizard tool selection**: the wizard's location step is reframed as "which tools do you want to enable Taskless for?" — a fixed multiselect of `.claude/`, `.cursor/`, `.opencode/`, `.agents/`, with detected entries pre-checked and `.agents/` the default when nothing is detected. The canonical `.taskless/` store is always written and is not a selectable entry.
  - **No symlinks**: the CLI never creates symlinks for skills or commands. Symlink-based skill discovery is unreliable across Cursor, OpenCode, and Codex, and breaks on Windows checkout.

- f6fbaba: Add `taskless onboard` post-install discovery flow and migrate recipe rendering to sprintf-js.
  - **`taskless onboard` subcommand**: a thin gate that prints an agent-facing recipe walking the host AI tool through mining the codebase, agent-memory files (CLAUDE.md / AGENTS.md / .cursorrules), recent PR review comments (via `gh`), and issue-tracker tickets (via MCP) for high-signal rule candidates. Output is a bullet list the user can materialize via `taskless rule create`. Three modes: default prints the recipe (refused if already complete), `--force` re-runs regardless of state, `--mark-complete` writes `install.onboarded: true` (invoked only by the agent after explicit user confirmation). `--force` and `--mark-complete` are mutually exclusive.
  - **`install.onboarded` manifest field**: optional 3-state boolean (absent / `false` / `true`) added to `.taskless/taskless.json`. `taskless init` never writes it; only `taskless onboard --mark-complete` does. Re-installs preserve the existing value.
  - **Post-install onboarding trailer**: after a successful `taskless init` (both wizard and `--no-interactive` paths), the CLI prints a one-line trailer pointing the user at the new flow. Wording adapts to the install plan: when commands were installed (Claude Code, Cursor), the trailer mentions `/tskl onboard`, the Taskless skill, and `taskless onboard`; when no commands were installed (OpenCode, Codex, `.agents/` fallback), it mentions the skill and the CLI only. `taskless update` does not print the trailer.
  - **Skill description trigger expanded**: the consolidated `taskless` skill now also volunteers Taskless when the user asks to add/write/create a rule and has NOT named a specific lint/format/static-analysis tool. Suppressing examples (illustrative — any named tool of this kind suppresses): `eslint`, `ruff`, `biome`, `ast-grep`. Behavior on this trigger is a quiet single-line offer, not a full recipe; declines are sticky within the conversation only and never written to disk. Replaces the prior blanket "do NOT trigger on generic ESLint/linting" carve-out.
  - **Recipe substitution refactor**: recipe rendering switched from ad-hoc `{{KEY}}` `replaceAll` calls to `sprintf-js` named arguments. All recipes now use `%(KEY)s` placeholders. `CLI_VERSION` and `INPUT_SCHEMA` continue to resolve to system-rendered values; `PACKAGE_MANAGER_DLX` joins them as an "agent-fill" marker rendered as `<package-manager-dlx>`. Recipes that contain literal `%` characters must escape as `%%` per sprintf-js conventions.

## 0.7.0

### Minor Changes

- 33010d4: Add Codex support and expand Cursor with slash commands.
  - **Codex detection**: `taskless init` now detects OpenAI Codex via `.codex/` directory or `.codex/config.toml` and labels the install as Codex in the summary. Skills are written to `.agents/skills/<name>/SKILL.md` — Codex's documented read path, which happens to match our existing fallback location, so users with `.codex/` previously fell into the generic fallback path silently. Codex receives no command files: custom slash commands are deprecated upstream and skills are the official replacement.
  - **Cursor commands**: the Cursor descriptor now ships our `tskl` slash commands to `.cursor/commands/tskl/<name>.md`, mirroring what Claude Code receives. Cursor 1.6 added commands as a real authored surface; previously Cursor users only got skills.
  - **Wizard label**: detected-tool hints in the install location prompt now name the tool (e.g. `detected (Codex)`) instead of just "detected".

- f11cb5f: Consolidate the 10 per-task Taskless skills into one. The `taskless` skill is now a small router whose body tells the agent to fetch the canonical recipe via `npx @taskless/cli help <topic>` rather than carrying full per-task instructions inline. Recipes live in the CLI bundle so the agent always reads the version current to the installed CLI. This addresses customer reports of the Taskless plugin causing other skills to be evicted from the working set.

  **Breaking changes:**
  - **Skill names removed.** `taskless-check`, `taskless-ci`, `taskless-create-rule`, `taskless-create-rule-anonymous`, `taskless-delete-rule`, `taskless-improve-rule`, `taskless-improve-rule-anonymous`, `taskless-info`, `taskless-login`, `taskless-logout` no longer exist. The single `taskless` skill replaces them. Existing v0.6 installs auto-migrate when the user runs `npx @taskless/cli` (the install plumbing reads the manifest, deletes obsolete files, writes the consolidated skill).
  - **Slash commands collapsed.** The 6 commands under `commands/tskl/` are replaced by a single `/tskl` router that accepts a free-form `$ARGUMENTS` ask.
  - **CLI verb renamed: `rules` → `rule` (singular).** `taskless rule create`, `taskless rule improve`, `taskless rule delete`, `taskless rule verify`, `taskless rule meta`. The plural form is no longer recognized — there is no compatibility alias. Pipelines and scripts must update.
  - **`--schema` flag removed.** Schemas are now embedded inline in `taskless help <topic>` output via `z.toJSONSchema()` (zod 4 built-in). Agents that previously parsed `--schema` output should fetch the relevant `help` topic and read the embedded code-fenced JSON Schema block.
  - **Telemetry rename (hard cut, no dual-emit).** `cli_help_*` events are renamed to `help_<topic>` (intent), `help_index` (no-args fetch), and `help_unknown` (unrecognized topic). Action commands now emit `cli_<action>` (start) and `cli_<action>_completed` (with `success`, `durationMs`, `errorCode?` properties). PostHog dashboards keyed on the old names will need updates.

  **New features:**
  - **Global `--anonymous` flag.** Recognized on every command. Per-command behavior: `info` skips the API/auth probe; `auth login` errors with "auth commands cannot be anonymous"; `rule create`/`rule improve` exit with a pointer to `taskless help <topic> --anonymous` (the local-only flow runs in the agent per the architecture decision in the OpenSpec change).
  - **`taskless help <topic> --anonymous`.** Variant lookup serves `<topic>.anonymous.txt` when present and falls back to the canonical recipe otherwise. Build-time map keeps lookup O(1).
  - **Standardized JSON error envelope.** When `--json` is set, failures emit `{ ok: false, code: "<CODE>", message: "<...>" }` with stable codes (`AUTH_REQUIRED`, `NO_GITHUB_REMOTE`, `RULE_GENERATION_FAILED`, `RULE_NOT_FOUND`, `INVALID_INPUT`, `NETWORK_ERROR`, `SCAN_FAILED`, `INTERNAL_ERROR`). Recipes reference these codes by name in their `## Errors` sections.
  - **Recipe template.** Every help text follows the same shape: Goal / Preconditions / Steps / Input schema (where applicable) / Errors / See Also. Header line includes the CLI version and a topic version. `{{INPUT_SCHEMA}}` and `{{CLI_VERSION}}` placeholders are interpolated at runtime.
  - **Bare `taskless` non-TTY routing.** Without a TTY, bare `taskless` now prints a short context preamble followed by the topic index (instead of citty's default usage screen). TTY behavior unchanged — still launches the wizard.

  **Migration:**

  Run `npx @taskless/cli` after upgrading. The wizard reads your existing manifest, computes the diff (10 obsolete skills + 6 obsolete commands removed, 1 new skill + 1 new command added), confirms with you, then applies.

## 0.6.0

### Minor Changes

- 64f2c4f: Add interactive `init` wizard. Running `taskless` in a terminal (or `taskless init`) now launches a `@clack/prompts` wizard that lets you pick install locations, choose optional skills (currently `taskless-ci`), and walks through the auth tradeoff before writing anything.

  **Breaking:** bare `taskless` (no subcommand) now delegates to `init` when stdout is a TTY. Non-TTY invocations still print top-level help. For scripted installs, pass `--no-interactive` to `taskless init` to preserve the previous behavior (install mandatory skills to every detected tool location, no prompts).

  Also adds:
  - `install` field in `.taskless/taskless.json` (migration 2) tracking per-target skills and commands, used by the wizard to compute a diff and surgically remove files on re-run
  - `taskless-ci` skill in the bundle as an optional opt-in, with agent-facing instructions that cover CI discovery, full-scan/diff-scan patterns, and non-destructive config generation for any CI system the agent recognizes
  - `taskless check <paths...>` for diff-only scanning in CI (silently filters missing paths so `git diff` output can be piped in directly)
  - `cliVersion` and `scaffoldVersion` attached to every PostHog telemetry event, for deprecation tracking

## 0.5.4

### Patch Changes

- 60f8dba: Show auth status when running `taskless auth` without a subcommand, with a hint to run `auth login` if not authenticated.

## 0.5.3

### Patch Changes

- cf813da: Add multi-tool detection for `taskless init`. The CLI now detects and installs skills for OpenCode (`.opencode/`, `opencode.jsonc`, `opencode.json`), Cursor (`.cursor/`, `.cursorrules`), and Claude Code (now also via `CLAUDE.md`). When no tools are detected, skills are installed to `.agents/skills/` as a fallback.

## 0.5.2

### Patch Changes

- 64b836f: Add explicit `commandName: "-"` to anonymous skill frontmatter

  The anonymous skills (`taskless-create-rule-anonymous` and `taskless-improve-rule-anonymous`) were missing the `metadata.commandName` field. Added `commandName: "-"` for consistency with all other skills that don't expose a slash command.

- a4c78fb: Fix "auth login" to use the correct CLI command

  Replaced bare `taskless auth login` references with the proper `npx @taskless/cli@latest auth login` invocation in skills, generated commands, CLI error messages, and rules help text. CLI error messages now dynamically detect the invoking package manager via `npm_config_user_agent`. Skills default to `npx` with a note to prefer the project's package manager.

- 321d285: Fix crash during init when `.taskless/taskless.json` contains corrupt or unparseable JSON. The CLI now treats a corrupt manifest the same as a missing one, allowing migrations to re-run and rewrite it.

  Add `module` and `exports` fields to package.json to ensure ESM resolution works correctly on older Node versions or when package.json resolution is incomplete.

## 0.5.1

### Patch Changes

- 57ccac7: Add anonymous telemetry via PostHog to track CLI command usage

## 0.5.0

### Minor Changes

- 75f3b80: Remove global XDG auth token storage (`~/.config/taskless/auth.json`) in favor of per-repo tokens only. Authentication is now scoped to each repository via `.taskless/.env.local.json`. A deprecation notice is shown when a legacy global token file is detected. The device flow now sends a repository URL hint to the auth server.
- 75f3b80: Reorganize CLI internals into domain directories (`auth/`, `api/`, `rules/`, `filesystem/`, `install/`, `util/`), add a migration-based `.taskless/` bootstrap system, and upgrade from Zod 3 to Zod 4. The filesystem layer introduces numbered migrations with idempotent re-runs, version tracking in `taskless.json`, and automatic v0-to-v1 migration for existing installations. Zod 4 enables native `z.fromJSONSchema()` and `z.toJSONSchema()`, replacing the `zod-to-json-schema` dependency.

### Patch Changes

- 75f3b80: Add anonymous rule creation and improvement skills that work without API authentication. The existing `/tskl:rule` and `/tskl:improve` commands now check auth status via `taskless info --json` and transparently delegate to anonymous variants when not logged in. Anonymous skills use the `rules verify` feedback loop to iteratively validate agent-generated rules against the ast-grep schema.
- 75f3b80: Add `rules verify` command with three-layer validation: Layer 1 validates rule YAML against the official ast-grep JSON schema (fetched at build time via codegen), Layer 2 checks Taskless-specific requirements (required fields, regex-requires-kind, test file existence), and Layer 3 runs `sg test` for the specified rule. Includes `--schema --json` mode that outputs the ast-grep schema, Taskless requirements, and curated examples for agent consumption.
- 75f3b80: Harden CLI security: remove `shell: true` from `spawn` calls to eliminate shell injection surface, add rule ID validation (`/^[a-z0-9][a-z0-9-]*$/`) to prevent path traversal in file operations, escape regex metacharacters in `sg test --filter` arguments, and replace fragile string-based error parsing with structured return types.

## 0.4.0

### Minor Changes

- Remove scaffold dependency from CLI. Identity is now resolved from JWT (`orgId`) and git remote (`repositoryUrl`) instead of `taskless.json`. Add per-repo token storage in `.taskless/.env.local.json`, ephemeral `sgconfig.yml` generation for check command, and fetch OpenAPI schema from live URL.

### Patch Changes

- 48991e6: Fix CLI auth to check token expiry instead of just token existence, preventing commands from reporting a logged-in state with an expired JWT
- 7397516: Write sidecar metadata files from generator API response to `.taskless/rule-metadata/`, fixing metadata not being persisted during rule create and improve flows
- 7397516: Add `rules meta` CLI subcommand to read sidecar metadata for a rule. Update create-rule skill to check for similar existing rules before creating, and improve-rule skill to use `ticketId` from metadata for the iterate API. Fix test directory references and skill-to-skill handoff in both skills.

## 0.3.0

### Minor Changes

- 771a13b: Add `--schema` flag to CLI commands with `--json` support. When passed, prints Input Schema, Output Schema, and Error Schema as JSON Schema objects and exits. Introduces Zod as the single source of truth for CLI I/O validation and schema generation.

## 0.2.1

### Patch Changes

- 230091e: Fix `init` to clean up stale skills and commands from previous naming conventions before installing. Removes all `taskless-*` and `use-taskless-*` skill directories and both `taskless/` and `tskl/` command directories, then installs a fresh set. Also fixes the embedded command glob and tool registry to use the current `tskl` path.

## 0.2.0

### Minor Changes

- ecf338d: Add `rules improve` CLI subcommand and `taskless-improve-rule` skill for iterating on existing rules via the new `/cli/api/rule/{ruleId}/iterate` endpoint. The skill guides agents through a decision tree: iterate on a single rule, replace it entirely, or expand into multiple rules. Also updates `rules create` to accept `successCases`/`failureCases` as arrays (matching the updated API schema).
- ecf338d: Rename skills from `use-taskless-*` to `taskless-*` and commands from `taskless:*` to `tskl:*`. Skill directories now follow the `taskless-<verb>-<noun>` convention (e.g., `taskless-create-rule`, `taskless-improve-rule`). Cross-references in skill instructions now use skill names instead of command names for compatibility with non-command agentic systems.
- ecf338d: Replace hand-written fetch calls with a typed API client powered by `openapi-fetch` and `openapi-typescript`. Request and response types are now generated from the OpenAPI schema at `.generated/schema.json`, removing manual type definitions for API interactions. Rule file types (`GeneratedRule`, etc.) are now derived from the schema.

## 0.1.5

### Patch Changes

- 87d5644: Fixes command in info skill

## 0.1.4

### Patch Changes

- f9d7ac6: Updates skills to collect additional information

## 0.1.3

### Patch Changes

- 914dc37: Fix ast-grep binary not found when CLI installed via pnpm dlx. The strict dependency isolation prevents @ast-grep/cli's postinstall from resolving platform-specific binary packages, leaving a placeholder text file instead of the real binary. Now resolves the platform binary directly from our own module context.

## 0.1.2

### Patch Changes

- fe18d42: Fix `rules create` requiring scaffold version 2026-03-03 which doesn't exist yet, causing users on the latest scaffold (2026-03-02) to be told to update when they're already current

## 0.1.1

### Patch Changes

- 5e0864a: Use default API URL for rule and update-engine providers instead of requiring env var

## 0.1.0

### Minor Changes

- 00320f6: Replace stdin JSON input with --from file flag for rules create

### Patch Changes

- 00320f6: Add update-engine command for requesting scaffold upgrades
- 00320f6: Replace version compatibility ranges with per-subcommand minimum scaffold versions

## 0.0.7

### Patch Changes

- 1f96316: chore: Modernize build tooling and version syncing
  - Replaced link-skills.sh with TypeScript for consistency across all build scripts
  - Refactored package.json scripts to use npm-run-all2 (run-s) for cross-platform sequential execution, removing all && chains
  - Simplified turbo.json by removing root tasks in favor of explicit run-s orchestration via namespaced sub-scripts (build:_, bump:_)
  - Fixed link-skills to also symlink commands/ into .claude/commands/ (was a broken symlink)
  - Version syncing (bump:sync) now also updates .claude-plugin/plugin.json and root package.json to stay in sync with CLI version
  - Disabled unicorn/no-null eslint rule globally, removing inline overrides

## 0.0.6

### Patch Changes

- 872d378: Add `taskless help <command>` subcommand with rich help text for all commands. Help files are plain .txt embedded at build time via import.meta.glob. Supports nested commands (e.g., `taskless help auth login`).
- 382ddfa: Fix YAML frontmatter line wrapping that broke skill installation. The `yaml` library's default 80-character line width was folding long strings (like `description`) across multiple lines, which broke frontmatter parsers expecting single-line values. Disabled line wrapping with `lineWidth: 0` for all YAML serialization (frontmatter, rule files, and test files).
- 9734356: Restructure skills distribution and CLI commands. Move skills from plugins/ to skills/ at repo root. Add multi-channel distribution (CLI init, Claude Code Plugin Marketplace, Vercel skills CLI). Add generate-commands and sync-skill-versions scripts. Restructure CLI with auth and rules subcommand groups, check command with JSON output, and init with org/repo config.
- cd4a671: Skills now invoke `taskless help <command>` as their first step instead of hardcoding CLI documentation. Commands with JSON support (check, rules create) use --json flag. Add link-skills to build graph.

## 0.0.4

### Patch Changes

- Add `taskless rules create` and `taskless rules delete` commands for generating and managing ast-grep rules via the taskless.io API. Includes whoami integration for `taskless info`, a new minimum spec version (2026-03-03) requiring `orgId` and `repositoryUrl` in project config, and executable permissions on the built CLI output.

## 0.0.3

### Patch Changes

- Add check command with ast-grep scanning, version compatibility, and formatting support
- 82ad614: Add init/update command with skill installation and staleness detection

## 0.0.2

### Patch Changes

- Add `taskless info` subcommand that outputs CLI version as JSON. Replace stub entry point with citty-based subcommand structure. Version is injected at build time via Vite define.
