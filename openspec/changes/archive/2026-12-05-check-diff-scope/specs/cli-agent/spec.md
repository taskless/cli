## MODIFIED Requirements

### Requirement: The ci recipe runs the launcher with Node supplied by the job

The `ci` recipe SHALL generate CI configuration that runs `node .taskless/bin/cli.mjs check`, for a full scan, and, for a diff scan, pipes the pull request's diff into `node .taskless/bin/cli.mjs check --diff`, from the repository root. The diff command SHALL be `git diff --no-ext-diff --no-color --relative <base>...HEAD`, and the recipe SHALL NOT expand a file list into the `check` command line. It SHALL NOT generate a `npx`, `pnpm dlx`, `yarn dlx`, or `bunx` call to the CLI, and SHALL NOT ask the reader to choose a package manager launcher. It SHALL use `node <path>` rather than `./<path>`, since a CI checkout can lose the executable bit and a Windows runner does not honour a shebang.

The recipe SHALL require that the generated job make Node available itself, through the CI system's Node setup step or a Node container image, and SHALL say that the job does not need the project's own language toolchain or a `package.json`. It SHALL name the launcher's version source, `.taskless/taskless.json`, as what decides which CLI version CI runs, so an upgrade reaches CI through the same commit that updates `.taskless/`.

The recipe SHALL have the generated job cache `.taskless/.cache` between runs where the CI system supports a cache, with a key that includes the runner's operating system and a hash of `.taskless/bin/cli.lock.json`, so a restored cache never crosses platforms and an upgrade starts a fresh one.

#### Scenario: GitHub Actions template

- **WHEN** the `ci` recipe is rendered
- **THEN** its GitHub Actions template SHALL contain `node .taskless/bin/cli.mjs check`
- **AND** SHALL contain a Node setup step
- **AND** SHALL NOT contain `%(PACKAGE_MANAGER_DLX)s`

#### Scenario: A repository without package.json

- **WHEN** the `ci` recipe is followed in a repository with no `package.json`
- **THEN** the recipe SHALL direct the job to supply Node itself, and SHALL NOT tell the reader to add a `package.json`

#### Scenario: The launcher cache is restored between runs

- **WHEN** the `ci` recipe is rendered
- **THEN** its GitHub Actions template SHALL cache the path `.taskless/.cache`
- **AND** the cache key SHALL include `runner.os` and `hashFiles('.taskless/bin/cli.lock.json')`

#### Scenario: The diff scan pipes a diff

- **WHEN** the `ci` recipe is rendered
- **THEN** its diff scan SHALL pipe `git diff --no-ext-diff --no-color --relative` into `node .taskless/bin/cli.mjs check --diff`
- **AND** SHALL NOT contain `$(git diff` inside a `check` command line

## ADDED Requirements

### Requirement: The hooks recipe pipes the staged diff where the tool supplies no file list

For hook tools that do not pass staged filenames themselves (husky or simple-git-hooks without lint-staged), the `hooks` recipe SHALL generate `git diff --staged --no-ext-diff --no-color --relative | node .taskless/bin/cli.mjs check --diff`, and SHALL NOT build a file list in a shell variable. It SHALL state that `check` reads the working tree, so a file with unstaged edits is checked as it is on disk rather than as staged, and SHALL keep lint-staged as the recommended route where that matters.

#### Scenario: husky example

- **WHEN** the `hooks` recipe is rendered
- **THEN** its husky example SHALL pipe `git diff --staged` into `node .taskless/bin/cli.mjs check --diff`
- **AND** SHALL NOT contain `FILES=$(`
