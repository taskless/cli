# Topic: hooks     (CLI v%(CLI_VERSION)s / topic v9)

<!-- include: commandRule -->

## Goal
Run `check` on the staged files before every commit, in the hook tool
the repository already uses, so a rule violation is caught before it
reaches a branch rather than after CI runs. This is the local half of
deciding when rules run. `%(TASKLESS_CLI)s agent ci` is the other half.

## Preconditions
- `.taskless/` exists and holds at least one rule. A hook with no
  rules passes every commit and says nothing, which reads as "checked
  and clean". If there are none, fetch `%(TASKLESS_CLI)s agent route`
  first.
- `%(TASKLESS_CLI)s check` succeeds locally, or fails only with
  findings the user has agreed to fix. Otherwise the hook blocks the
  very next commit.
- The user has agreed to a hook. A hook runs on every developer's
  commits, so it is a team decision, not a setup detail.
- `.taskless/bin/cli.mjs` and `.taskless/bin/cli.lock.json` exist and
  are committed. They are the project launcher `init` writes and the
  lockfile it installs from; the hook runs the launcher. If it is missing, the
  project was installed by an older CLI: tell the user to run
  `%(TASKLESS_CLI)s init` and commit the result first.

## Steps

### 1. Find the hook tool the repository already uses

```
%(TASKLESS_CLI)s detect --json
```

Read the `hooks` field. Each entry names a tool and the evidence that
matched:

| `hooks` entry      | Where the pre-commit command goes                         |
|--------------------|-----------------------------------------------------------|
| `lint-staged`      | its config: `.lintstagedrc*`, `lint-staged.config.*`, or the `lint-staged` key in `package.json` |
| `husky`            | `.husky/pre-commit`                                       |
| `lefthook`         | `lefthook.yml` (or its `.json`/`.toml` sibling), under `pre-commit` |
| `pre-commit`       | `.pre-commit-config.yaml`, as a `repo: local` hook        |
| `simple-git-hooks` | its config file or the `simple-git-hooks` key in `package.json` |

When `lint-staged` is present beside a hook manager, add the command
to lint-staged and leave the hook manager calling it as it already
does. When `hooks` is empty, ask the user which tool they want and do
not install one on your own initiative. A script placed directly in
`.git/hooks/` is not committed, so it runs only on the machine that
wrote it. Say so if the user asks for one.

### 2. Run the project launcher

The hook runs `node .taskless/bin/cli.mjs`, the project launcher. It
runs the CLI version recorded in `.taskless/taskless.json`, so the
hook, CI, and every developer run the same version, and an upgrade
reaches the hook in the same commit that updates `.taskless/`. Do not
add `@taskless/cli` as a dev dependency for the hook, and do not call
`npx`, `pnpm dlx`, `yarn dlx`, or `bunx` from it: a second pin is a
second version to keep in step.

`node <path>` rather than `./<path>`: a checkout can lose the
launcher's executable bit, and `node` runs it the same way on every
platform. Git runs hooks from the repository root, which is where the
path resolves. If `.taskless/` is not at the repository root (a
package inside a monorepo), run the command from that package's
directory, using the hook tool's own option for it, or ask the user how
their hooks reach that package. The first run of a recorded version
installs it into `.taskless/.cache/` from the lockfile beside the
launcher, `.taskless/bin/cli.lock.json`, so the first commit after an
upgrade is slower than the rest; later runs start it from there
without the network.

### 3. Write the pre-commit command

Where the hook tool passes the staged filenames itself, `check` takes
them as paths and skips any that do not exist. Where it does not,
pipe the staged diff into `check --diff`, which checks every file the
diff adds or modifies and exits 0 when nothing is staged. Either way a
staged file is checked whole: findings on lines the commit did not
touch still block it, since the file being committed has to be clean.
When existing findings make that impractical, offer
[Changed lines only](#changed-lines-only).

Copy the command for the tool from [Hook commands](#hook-commands), which
also covers paths with spaces and simple-git-hooks' installer. Tell the
user what the hook runs logged in and logged out, from
[What the hook runs](#what-the-hook-runs). Never add
`--dangerously-run-scripts` to a hook.

### 4. Rerun everything when a rule changes

A staged change under `.taskless/rules/` changes what `check` means,
and it can affect files that were not staged. In that case run the
rule tests and a full, unscoped `check`:

```
node .taskless/bin/cli.mjs verify .taskless/rules/sg
node .taskless/bin/cli.mjs verify .taskless/rules/vale
node .taskless/bin/cli.mjs check
```

Name the two engine directories rather than running a bare `verify`.
A runtime rule's fixtures run only with `--dangerously-run-scripts`,
which never belongs in a hook, and a bare `verify` exits 2 on any
runtime rule that did not run, which blocks the commit. An engine
directory with no rules passes, so keep both lines either way.

lint-staged and the other tools each express that second command
their own way: [Rule changes per tool](#rule-changes-per-tool).

### 5. Ask before adding lint-staged's `--no-stash`

If the hook tool is lint-staged, read [lint-staged and --no-stash](#lint-staged-and-no-stash)
before adding the flag. It saves a stash `check` does not need, but a
partially staged file is then checked as it is in the working tree.
Present both sides and let the user choose; do not add it silently.

### 6. Verify

Stage a change and run the hook directly rather than committing:

- lint-staged: `<package-manager> lint-staged`
- lefthook: `<package-manager> lefthook run pre-commit`
- pre-commit: `pre-commit run`
- husky or simple-git-hooks: run the hook script, `sh .husky/pre-commit`

Confirm it scans the staged files, and that it exits 0 when nothing
is staged.

### 7. Report back

Show the file you changed and the lines you added, and `git status`. Do not commit on the user's behalf.

<!-- on-demand -->
## Hook commands

**lint-staged.** lint-staged appends the staged files that match the
glob to the command:

```json
{
  "*": "node .taskless/bin/cli.mjs check"
}
```

**lefthook.** `{staged_files}` expands to the staged list, and
lefthook skips the command when it is empty:

```yaml
pre-commit:
  commands:
    taskless:
      run: node .taskless/bin/cli.mjs check {staged_files}
```

**pre-commit.** pre-commit passes the staged filenames to `entry`:

```yaml
repos:
  - repo: local
    hooks:
      - id: taskless
        name: Taskless
        entry: node .taskless/bin/cli.mjs check
        language: system
        pass_filenames: true
```

**husky or simple-git-hooks without lint-staged.** Pipe the staged
diff into `check --diff`:

```sh
git diff --staged --no-ext-diff --no-color --relative | node .taskless/bin/cli.mjs check --diff
```

Copy the git flags as they are. `--no-ext-diff` and `--no-color` keep
a user's git config from changing what git prints, which `check`
refuses rather than reading as "nothing staged". `--relative` keeps
paths relative to the directory the hook runs in. Deleted files, an
empty commit, and files under `.taskless/` or `.git/` are handled by
`check` itself.

`check` reads the files as they are on disk. A file with both staged
and unstaged edits is checked with the unstaged ones included, so a
commit can pass on a fix it does not contain. lint-staged hides
unstaged edits while it runs; if that matters to the user, prefer it.

For simple-git-hooks, rerun its installer after editing the config
(`<package-manager> simple-git-hooks`), or the change does not reach
`.git/hooks/`.

<!-- on-demand -->
## Changed lines only

Where staged files already hold many findings, a one-line commit is
blocked by all of them. `--changes-only` reports only findings on lines
the commit adds or modifies:

```sh
git diff --staged --no-ext-diff --no-color --relative | node .taskless/bin/cli.mjs check --diff --changes-only
```

It needs `--diff`, so it does not combine with the filenames that
lint-staged, lefthook and pre-commit pass. Tell the user its limits
before adding it:

- It misses a finding the commit causes on a line it did not touch. Run
  a full `check` on the main branch in CI to catch those.
- The diff's line numbers describe the staged file, and `check` reads
  the file on disk. With unstaged edits in the same file they may not
  match, and a finding can be missed.

<!-- on-demand -->
## What the hook runs

What the hook runs depends on the developer's login, as for any
`check` (see `%(TASKLESS_CLI)s agent check --section=what-runs`).
Logged in, `check` verifies the rules with the Taskless service, a network
call on every commit, and runs the runtime rules that pass. Logged
out, it runs ast-grep and Vale rules and skips runtime ones. If that
network call makes commits too slow, `--local` skips it, and with
it the runtime rules and the edited-rule check; that is the user's
call, and CI with a token stays the backstop. Never add
`--dangerously-run-scripts`: it executes rule code nobody verified,
on every commit.

<!-- on-demand -->
## Rule changes per tool

A staged change under `.taskless/rules/` calls for the rule tests and a
full, unscoped `check` (step 4). lint-staged can express that in a
JavaScript config, where a function
task receives the matched files and its returned commands are run as
written, with no files appended:

```js
export default {
  "*": "node .taskless/bin/cli.mjs check",
  ".taskless/rules/**": () => [
    "node .taskless/bin/cli.mjs verify .taskless/rules/sg",
    "node .taskless/bin/cli.mjs verify .taskless/rules/vale",
    "node .taskless/bin/cli.mjs check",
  ],
};
```

For the other tools, add a second command scoped to
`.taskless/rules/`, using the tool's own glob or file filter. Check
the tool's documentation for the exact key.

<!-- on-demand -->
## lint-staged and --no-stash

`check` edits no tracked file: its working files go under
`.taskless/.run/` and are removed when the run ends. So lint-staged's
backup stash protects nothing for a `check` task, and it goes on the
stash stack every git worktree of the repository shares, which
matters where several agents work in worktrees at once.

`--no-stash` skips that stash, but lint-staged documents that it also
implies `--no-hide-partially-staged`. A file with both staged and
unstaged edits is then checked as it is in the working tree, not as
it is staged, so a commit can pass on an edit it does not contain.
Present both sides and let the user choose. Do not add the flag
silently. If lint-staged also runs a formatter that rewrites files,
keep the stash: `--no-stash` would leave that formatter's changes
unprotected when the commit is aborted.

## Errors

- **No rules**: fetch `%(TASKLESS_CLI)s agent route`. Do not write a hook.
- **Local `check` fails**: fix, suppress, or agree with the user to
  leave it, before the hook goes in. A hook that fails on code nobody
  staged blocks every commit. To suppress an `ast-grep` finding, put
  `// ast-grep-ignore: <rule-id>` on the line above it. For a `vale`
  finding, wrap the prose in `<!-- vale <id>.<id> = NO -->` and
  `<!-- vale <id>.<id> = YES -->`. For placement and other file types:
  `%(TASKLESS_CLI)s agent check --section=suppressing-a-finding`.
- **The user declines a hook**: stop. `check` then runs only in CI, if
  wired, or when someone runs it.

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent check`: what `check` runs and what its exit codes mean
- `%(TASKLESS_CLI)s agent ci`: run `check` in CI as well
- `%(TASKLESS_CLI)s agent detect`: the `hooks` field this recipe starts from
