# Topic: ci     (CLI v%(CLI_VERSION)s / topic v16)

<!-- include: commandRule -->

## Goal
Wire `%(TASKLESS_CLI)s check` into the user's existing CI so rules run
automatically on pushes and pull requests. Integrate with what they
already have, never replace or edit their main pipeline.

This recipe teaches two patterns (full scan and diff scan) that
translate to any CI system. Common systems are listed as hints; if
you recognize one not on the list, apply the same patterns.

## Preconditions
- `.taskless/` directory exists and contains at least one rule. (If
  no rules exist, instruct the user to fetch
  `%(TASKLESS_CLI)s agent route` first, wiring CI with zero rules
  produces an always-green check that gives false confidence.)
- A local `%(TASKLESS_CLI)s check` succeeds (or fails with real findings the
  user is OK with seeing in CI's first run).
- `.taskless/bin/cli.mjs` exists and is committed. It is the project
  launcher `init` writes, and it runs the CLI version recorded in
  `.taskless/taskless.json`, so CI runs the same version the project
  was installed with and an upgrade reaches CI in the same commit that
  updates `.taskless/`. If it is missing, the project was installed by
  an older CLI: tell the user to run `%(TASKLESS_CLI)s init` and commit
  the result first. If only `.taskless/bin/cli-nightly.mjs` exists, the
  project runs a nightly; ask whether CI should run that nightly, and if
  so use `cli-nightly.mjs` wherever this recipe says `cli.mjs`.
- No auth required for CI: `check` is unauthenticated by default.
  (Optionally tokenized as a server-enforced backstop; see
  [Authentication in CI](#authentication-in-ci).)

## Steps

### 1. Discover the user's CI system

Start from `%(TASKLESS_CLI)s detect --json`: its `ci` field names the CI
systems configured at the repository root, with the files that matched.
If it reports none, or you recognize a system it does not, look at the
repo root yourself, using [CI systems](#ci-systems) for the files each
system keeps there.

Sum up what you found and confirm with the user. If zero match, ask
which CI they use. If multiple match, ask which should run Taskless.

### 2. Agree on the scan pattern

- **Full scan**: `%(TASKLESS_CLI)s check`. Scans everything. Best for runs
  on the main/default branch.
- **Diff scan**: pipe the pull request's diff into
  `%(TASKLESS_CLI)s check --diff`. Checks every file the PR changes,
  whole: a changed file must be clean, including lines the PR did not
  touch. Faster for PR builds. When changed files already hold many
  findings, `--changes-only` narrows the report to the lines the PR
  changed; see [Changed lines only](#changed-lines-only) for what it
  misses.

**Recommended default:** diff scan on PRs, full scan on pushes to
main. Read [Scan patterns](#scan-patterns) for each CI's target branch
variable and how `check` treats the diff's paths.

### 3. Verify locally first

Run `%(TASKLESS_CLI)s check`:
- Clean pass → proceed.
- "No rules configured" → stop. Fetch `%(TASKLESS_CLI)s agent route`.
- Findings → tell the user CI will fail; ask whether to fix,
  suppress, or proceed knowing the first CI run will be red. To
  suppress one, see [Suppressing a finding](#suppressing-a-finding).
- Anything else in `failures`, a withheld-rules notice, or an edited
  rule → read [Local check outcomes](#local-check-outcomes) before
  going on. Never add a flag to the CI command to get green.

### 4. Generate the config

Rules:
1. Write a NEW standalone file. Never modify the user's existing
   CI config.
2. Prefer the CI's native include mechanism. Tell the user the one
   line they need to add to their main config.
3. If the file you'd write already exists, ask before overwriting.

[Config paths](#config-paths) names the file to write for each CI.

### 5. Write the job

For GitHub Actions, start from [GitHub Actions template](#github-actions-template).
For any other CI, translate it with [Other CI systems](#other-ci-systems).
Either way the job runs `node .taskless/bin/cli.mjs check` from the
repository root, never through `npx` or another download-and-run
launcher, and caches `.taskless/.cache`. When the main pipeline's image
has no Node, read [Repositories that are not Node projects](#repositories-that-are-not-node-projects).

### 6. Offer authentication only when asked

The job needs no secrets. Read [Authentication in CI](#authentication-in-ci)
only when the user wants server-enforced rules or runtime rules in CI, or
asks to run authenticated commands there.

### 7. Report back

Show:
1. The path written and a 10-15 line excerpt.
2. For CIs needing manual wiring, the exact `include:` / reference
   line for their main config.
3. `git status` so they can review before committing.
4. A note that the first CI run exercises rules, if existing
   matches exist, CI will fail until fixed or suppressed
   ([Suppressing a finding](#suppressing-a-finding)).

<!-- on-demand -->
## Suppressing a finding

A suppression is a comment in the code, so it travels with the commit
and CI needs no configuration for it. The form depends on the finding's
`source`:

- `ast-grep`: `// ast-grep-ignore: <rule-id>` on the line above, in the
  file's comment syntax.
- `vale`: `<!-- vale <id>.<id> = NO -->` before the prose and
  `<!-- vale <id>.<id> = YES -->` after it, each on its own line.
- `taskless-runtime`: no comment suppresses it.

Read `%(TASKLESS_CLI)s agent check --section=suppressing-a-finding`
before writing one, for placement and the file types where neither
works. Suppress only what the user agrees is an exception.

<!-- on-demand -->
## CI systems

| File / directory          | CI system           |
|---------------------------|---------------------|
| `.github/workflows/*.yml` | GitHub Actions      |
| `.gitlab-ci.yml`          | GitLab CI           |
| `.circleci/config.yml`    | CircleCI            |
| `Jenkinsfile`             | Jenkins             |
| `azure-pipelines.yml`     | Azure Pipelines     |
| `bitbucket-pipelines.yml` | Bitbucket Pipelines |
| `.buildkite/`             | Buildkite           |
| `.drone.yml`              | Drone               |
| `.travis.yml`             | Travis CI           |

<!-- on-demand -->
## Scan patterns

A diff scan pipes the diff against the pull request's target branch
into `check --diff`:

```
git diff --no-ext-diff --no-color --relative "origin/<target>...HEAD" | %(TASKLESS_CLI)s check --diff
```

Per-CI diff target var:

| CI                  | Target branch variable                        |
|---------------------|-----------------------------------------------|
| GitHub Actions      | `github.base_ref`                             |
| GitLab CI           | `CI_MERGE_REQUEST_TARGET_BRANCH_NAME`         |
| CircleCI            | `CIRCLE_BRANCH` (fetch main and diff against) |
| Jenkins             | `env.CHANGE_TARGET`                           |
| Azure Pipelines     | `System.PullRequest.TargetBranch`             |
| Bitbucket Pipelines | `BITBUCKET_PR_DESTINATION_BRANCH`             |

`check --diff` reads the diff's file headers and checks each file the
diff adds or modifies, in full. Deleted files are skipped. Files under
`.taskless/` or `.git/` are never checked from a diff, and are named in
a notice, so a PR that only adds a rule checks no code and passes; the
rule meets existing code on the next full scan. An empty diff exits 0
having checked nothing, so the job needs no empty-diff guard. Input
that is not a unified diff is refused rather than read as "no
changes", which is why the command carries `--no-ext-diff` and
`--no-color`: either setting in a user's git config would otherwise
change what git prints.

Run it from the directory that contains `.taskless/`. `--relative`
makes git print paths relative to that directory and leaves out files
outside it, which matters when `.taskless/` belongs to one package of a
monorepo.

<!-- on-demand -->
## Changed lines only

`check --diff` fails a PR for every error in a file it touches, old
ones included. Where a project adopts rules over code that already
breaks them, offer `--changes-only`:

```
git diff --no-ext-diff --no-color --relative "origin/<target>...HEAD" | %(TASKLESS_CLI)s check --diff --changes-only
```

Changed files are still scanned whole, but only findings that overlap a
line the PR added or modified are reported, and the exit code follows
those. A notice says how many findings were left out.

**Its limit:** a change can cause a finding on a line it did not touch,
such as removing a guard that a later line relied on. `--changes-only`
leaves that out, so the PR passes. Keep the full `check` on pushes to
the main branch, where such a finding still appears, and tell the user
about this before adding the flag. Do not add it on your own just to
turn a red job green.

<!-- on-demand -->
## Local check outcomes

What the rest of a local `%(TASKLESS_CLI)s check`'s results mean for CI,
beyond a clean pass, "No rules configured", and findings (step 3):
- Runtime rules withheld for the plan (a notice with an upgrade URL,
  or `entitlement.withheld` under `--json`) → tell the user CI will
  fail until the organization's plan includes runtime rules. This is
  not a findings failure and editing the rules will not fix it. Do not
  add `--local` or `--dangerously-run-scripts` to the CI command to
  get green; both hide that the rules are not running.
- A rule reported as edited (`failures` names it; `integrity` lists it
  as `unsafe`) → CI will fail until it is put back. Run
  `%(TASKLESS_CLI)s rule restore <ruleId>`; do not edit it back by hand
  and do not add a flag to the CI command to skip verification.
- "authentication was rejected" in `failures` → CI will fail until the
  token is replaced (a revoked or mistyped `TASKLESS_TOKEN`).
- "no longer supports this version of the CLI" in `failures` → CI will
  fail until the pinned CLI is upgraded; the notice names the command.
  Retrying cannot fix it.
- A rule service that cannot be reached does not fail the run; only a
  rejected token or a retired CLI version does.

<!-- on-demand -->
## Config paths

| CI                  | File path                                                           |
|---------------------|---------------------------------------------------------------------|
| GitHub Actions      | `.github/workflows/taskless.yml` (standalone, no include needed)    |
| GitLab CI           | `.taskless/ci/gitlab.yml` (user adds `include`)                     |
| CircleCI            | `.taskless/ci/circleci-job.yml` (no include, user copies job)      |
| Jenkins             | `.taskless/ci/taskless.Jenkinsfile` (user `load()`s)                |
| Azure Pipelines     | `.taskless/ci/azure-taskless.yml` (user references via `template:`) |
| Bitbucket Pipelines | `.taskless/ci/bitbucket-pipelines.yml` (user merges manually)       |
| Other               | `.taskless/ci/<system>.<ext>` + clear wiring instructions           |

<!-- on-demand -->
## GitHub Actions template

The reference template, translate the same shape (checkout with
full history, set up Node, conditional check) for other CIs.

CI runs the launcher as `node .taskless/bin/cli.mjs`, from the
repository root, and never through `npx`, `pnpm dlx`, `yarn dlx`, or
`bunx`. `node <path>` rather than `./<path>`: a CI checkout can lose the
executable bit, and a Windows runner does not honour the launcher's
shebang. This is a different spelling from the one you run locally, on
purpose; do not copy it into your own commands.

The launcher's first run of a version installs it into
`.taskless/.cache/` with npm, from the lockfile beside it,
`.taskless/bin/cli.lock.json`. Cache that directory between runs, keyed
on the runner's operating system and that lockfile's hash: the key
changes exactly when an upgrade does, and a cache never crosses
platforms, since the install holds platform-specific binaries.

```yaml
name: Taskless

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: actions/setup-node@v4
        with:
          node-version: 22

      - uses: actions/cache@v4
        with:
          path: .taskless/.cache
          key: taskless-${{ runner.os }}-${{ hashFiles('.taskless/bin/cli.lock.json') }}

      - name: Taskless check
        run: |
          if [ "${{ github.event_name }}" = "pull_request" ]; then
            git fetch origin "${{ github.base_ref }}"
            git diff --no-ext-diff --no-color --relative "origin/${{ github.base_ref }}...HEAD" \
              | node .taskless/bin/cli.mjs check --diff
          else
            node .taskless/bin/cli.mjs check
          fi
```

Simplifications:
- Full-scan only → drop the `if`, just run `node .taskless/bin/cli.mjs check`.
- Diff-scan only → remove the `push:` trigger.

<!-- on-demand -->
## Other CI systems

The six universal steps:
1. Make Node available to the job (22.22 or later, which `22` resolves
   to; match the user's existing CI version when it is newer, and raise
   one that is older, since Taskless stops on an older Node): the CI
   system's Node setup step, or a Node container image such as
   `node:22`. The Taskless job needs nothing else from the project's own toolchain, and no
   `package.json`, so in a Python, Go, or other non-Node repository it
   still runs as its own job with its own image.
2. Fetch with full depth (or enough to reach the target branch).
   Where the CI system has a cache, cache `.taskless/.cache` with a
   key built from the runner's operating system and the hash of
   `.taskless/bin/cli.lock.json`.
3. Fetch the target branch.
4. For PR builds, pipe `git diff --no-ext-diff --no-color --relative
   "origin/<target>...HEAD"` into `node .taskless/bin/cli.mjs check --diff`.
5. For main-branch builds, run `node .taskless/bin/cli.mjs check`.
6. Let `check`'s exit code fail the job; an empty diff already exits 0.

YAML for GitHub/GitLab/Azure/Bitbucket; Groovy for Jenkins;
different structure for CircleCI. The six steps stay the same.

<!-- on-demand -->
## Repositories that are not Node projects

The job needs Node and nothing else. When the repository's main
pipeline runs in an image without Node (a `python:3.12` image, for
example), keep Taskless in its own job with a Node image or setup step,
rather than installing Node into the main job. Do not add a
`package.json`, and do not add `@taskless/cli` as a dependency: the
launcher already pins the version through `.taskless/taskless.json`.

<!-- on-demand -->
## Authentication in CI

`%(TASKLESS_CLI)s check` does NOT require authentication. The generated CI
config works out of the box with no secrets and scans all local rules.

Static ast-grep and Vale rules always run in CI with no secrets.
**Runtime rules** (`.taskless/rules/runtime/`, which execute a
`check.ts`) only run when their code is server-verified, so an
unauthenticated CI job runs the static rules and skips the runtime ones.

Exposing a `TASKLESS_TOKEN` secret turns CI into the **backstop**: an
authenticated `check` verifies every file of every rule against what
Taskless issued. Runtime rules run only when verified. An issued
ast-grep or Vale rule that was edited does not run and fails the job,
so a rule loosened to let its own violation through cannot pass CI.
Without the token neither check happens, which is why this is the
enforcement point; local developer runs skip runtime rules unless
`--dangerously-run-scripts` is passed. To wire it, set
the token as an env var on the check step (GitHub Actions):

```yaml
      - name: Taskless check
        env:
          TASKLESS_TOKEN: ${{ secrets.TASKLESS_TOKEN }}
        run: |
          ...
```

With the token wired, add `--strict` to the `check` command so the job
fails when a runtime rule did not run. Without it, a missing or empty
secret leaves the job green with those rules skipped. Two cases also
turn a `--strict` job red, so tell the user: a pull request from a fork,
where GitHub does not expose the secret, and a Taskless outage. Do not
add `--strict` to a job with no token in a project that has runtime
rules: it can never pass.

Add this only when the user wants server-enforced rules in CI; the
unauthenticated default remains fully supported. Also mention auth if
the user explicitly asks to run authenticated commands (e.g.
`rule create`/`rule improve`) in CI, uncommon.

## Errors

- **No rules** → fetch `%(TASKLESS_CLI)s agent route`. Don't write CI
  config.
- **Unrecognized CI** → produce a generic `.taskless/ci/check.sh`
  script implementing the six universal steps of
  [Other CI systems](#other-ci-systems). Be upfront it's a
  starting point.
- **Target CI file exists, user declines overwrite** → stop. Show
  what you would have written; let them reconcile manually.

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent check`: the command being wired into CI
- `%(TASKLESS_CLI)s agent route`: required if no rules exist yet
- `%(TASKLESS_CLI)s agent hooks`: run `check` on staged files before a commit, too
