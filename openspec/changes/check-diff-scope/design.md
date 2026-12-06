## Context

`check` takes positional paths (`classifyPaths` in `commands/check.ts`): missing paths are skipped with a notice, paths outside the project are refused, and the surviving list goes to all three engines through `scanProject`. ast-grep and Vale apply the `.taskless/**` and `.git/**` exclusions only on a whole-project walk (`isWholeProjectWalk`), on the principle that a path the caller named is a request. The runtime engine narrows with ast-grep over the same list. Engines read the working tree; the run snapshot holds only `.taskless/rules/`.

## Goals / Non-Goals

**Goals:**

- A diff in, the set of files it changes checked whole, with one exit code meaning the same as any other `check`.
- No git invocation, configuration, or repository assumption inside the CLI.
- Every way the input can fail to describe a change is an error or a named notice, never a silent clean run.

**Non-Goals:**

- Filtering findings to changed lines. Decided against: it would report a file clean that is not.
- Checking staged content when it differs from the working tree. The engines read the working tree; see Risks.
- Prefix styles other than one leading path component (`a/`, `b/`, `i/`, `w/`, `c/`). Producing a conforming diff is the integration's job, and the recipes give the canonical command.

## Decisions

**Read a diff, never run git.** The alternative, `--staged` and `--diff <ref>` flags that shell out to git, bakes one VCS's commands, configuration (`diff.external`, `color.ui`, `diff.noprefix`) and repository-shape assumptions (merge bases on shallow clones) into the deterministic side. A diff on stdin is the same text whatever produced it, and the parser is testable with fixture files and no repository. The Taskless service already holds each PR's diff, so the upkeep path needs no checkout to compute one.

**Parse file headers only.** With whole-file scope the hunks carry nothing `check` uses, so the parser reads only the per-file headers: `diff --git a/X b/Y`, `---`/`+++` lines, `rename to`, `new file mode`, `deleted file mode`, and `Binary files ... differ`. The changed path is the `+++` path with its first component stripped, falling back to the `diff --git` new-side path when there is no `+++` (binary, mode-only, pure rename). `+++ /dev/null` is a deletion and contributes no path. C-quoted paths (`"a/caf\303\251.md"`) are unquoted. A hand-written parser over a few line shapes, rather than a dependency: the existing parsers on npm parse hunks we would discard, and this repository's guidance is not to add a dependency for one call site.

**Unrecognized input is an error.** Input that is non-empty after trimming but contains no file header is refused with `INVALID_INPUT`. This is the case where a user's `diff.external` (difftastic, say) or forced color produced something that is not a unified diff; reading it as "no files changed" would be a green run that checked nothing, the defect #475 fixed for paths. Empty input is legitimate (nothing staged) and exits 0 with a notice.

**Diff paths go through the existing path pipeline, then the exclusions.** Parsed paths are classified exactly like positional paths (missing skipped and named, outside refused), then paths under `.taskless/` or `.git/` at any depth are dropped and named in one notice. The exclusion reuses the directory list ast-grep and Vale already use for a whole-project walk, so the three definitions of "not the user's code" cannot drift. Applying it here and not to positional paths keeps the existing rule intact: the caller did not name these paths, the diff did. If nothing survives, the run exits 0 like an all-missing path list does today, with the notices saying why.

**One flag whose value comes only from `=`.** `--diff` reads stdin; `--diff=<file>` reads a file. A flag with an optional value that could also take the next token would make `check --diff src/a.ts` ambiguous between a diff file and a positional path, since positional paths are how lint-staged, lefthook, pre-commit and existing CI pass files and cannot move behind a flag. Taking the value only from `=` is git's convention for optional values (`--color[=<when>]`, `--abbrev[=<n>]`) and removes the ambiguity: `--diff src/a.ts` is stdin plus a path, which is refused, so a caller who meant a file gets an error rather than a misreading. The shared argv scanner gains an optional-value class for this: it records `--diff=<file>` as a value and never consumes the token after a bare `--diff`. The alternative, two flags (`--diff` and `--diff-file <path>`), also works but spends a second name on one input. Required-value flags (`--rule`, `--timeout`, `--dir`) keep accepting both `--flag value` and `--flag=value`: they are never ambiguous, because they always take a value.

**Refuse a terminal stdin.** `--diff` with `process.stdin.isTTY` set is refused with `INVALID_INPUT` naming the piped form, instead of blocking on a read nobody will satisfy.

**Refuse `--diff` with positional paths.** Their intersection is a plausible feature, but nobody has asked for it, and silently preferring one source would check something other than what one of the two arguments said.

## Risks / Trade-offs

- [A partially staged file is checked as it is in the working tree] → The diff decides which files, the working tree decides their content, as with positional paths today. A commit can pass on an unstaged fix, or fail on an unstaged mistake. The `hooks` recipe keeps lint-staged (which hides unstaged changes) as the preferred route and states this for the piped form.
- [A monorepo diff is repo-root-relative while `check` runs in a package] → Without `--relative`, every path resolves under the package and is skipped as missing, giving exit 0 with a notice listing them. The recipes use `git diff --relative` from the package directory. The notice names every skipped path, so it is visible, but it does not fail the run, because an all-deletions diff produces the same input legitimately.
- [The upkeep PR's new rule is never exercised by its own diff check] → Intended: the PR changes no source file. The rule meets pre-existing code on the first full scan after merge, which is a policy question for upkeep itself (fix in the same PR, ship as a warning, or accept it), outside this change. The exclusion notice names the rule files, and `verify` remains the test of the rule.
- [Whole-file scope surfaces old findings in a touched file] → Intended, by decision: a changed file must be clean.
