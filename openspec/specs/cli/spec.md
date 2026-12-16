# CLI

## Purpose

The shape of the `@taskless/cli` package itself: what it builds, what it publishes, and which entry points consumers are allowed to depend on. It also covers the behaviour every subcommand inherits rather than defines, including how the CLI resolves identity, what `--anonymous` changes, and the stable error codes it reports under `--json`.

## Requirements

### Requirement: CLI package exists at packages/cli

The `@taskless/cli` package SHALL exist at `packages/cli/` with its own `package.json` declaring the package name `@taskless/cli`.

#### Scenario: Package is discoverable by pnpm workspace

- **WHEN** `pnpm-workspace.yaml` declares `packages/*`
- **THEN** pnpm SHALL resolve `@taskless/cli` as a workspace package at `packages/cli/`

### Requirement: CLI has a bin entry point

The package SHALL declare a `bin` field in `package.json` pointing to the built output. The built file SHALL include a Node.js shebang (`#!/usr/bin/env node`).

#### Scenario: CLI is executable via npx

- **WHEN** a user runs `npx @taskless/cli`
- **THEN** Node.js SHALL execute the bin entry point

#### Scenario: CLI is executable via pnpm dlx

- **WHEN** a user runs `pnpm dlx @taskless/cli`
- **THEN** Node.js SHALL execute the bin entry point

### Requirement: CLI builds with Vite

The CLI SHALL use Vite in library mode to produce a single bundled ESM output file. The build configuration SHALL live in `packages/cli/vite.config.ts`. The Vite build SHALL embed skills from `skills/`, commands from `commands/taskless/`, and agent recipe files from `packages/cli/src/agent/` via `import.meta.glob` with raw file imports. The build SHALL assert that every embedded skill's `metadata.version` matches the CLI's `package.json` version, failing with an error if any mismatch is detected.

#### Scenario: Build produces executable output

- **WHEN** `pnpm build` is run in `packages/cli/`
- **THEN** Vite SHALL produce a single file in `dist/` that is a valid Node.js ESM module with a shebang

#### Scenario: Build embeds skills from skills directory

- **WHEN** `pnpm build` is run in `packages/cli/`
- **THEN** every `SKILL.md` file under `skills/` at the repo root SHALL be embedded in the output bundle

#### Scenario: Build embeds commands from commands directory

- **WHEN** `pnpm build` is run in `packages/cli/`
- **THEN** every `.md` file under `commands/taskless/` at the repo root SHALL be embedded in the output bundle

#### Scenario: Build embeds agent recipe files

- **WHEN** `pnpm build` is run in `packages/cli/`
- **THEN** every `.md` file under `packages/cli/src/agent/` SHALL be embedded in the output bundle

#### Scenario: Build fails on version mismatch

- **WHEN** any embedded SKILL.md has a `metadata.version` that differs from `packages/cli/package.json` version
- **THEN** the Vite build SHALL fail with an error identifying the mismatched skill(s)

### Requirement: CLI TypeScript config extends base

The CLI SHALL have a `packages/cli/tsconfig.json` that extends `../../tsconfig.base.json`. It SHALL add any CLI-specific compiler options without duplicating base settings.

#### Scenario: Type checking passes independently

- **WHEN** `pnpm typecheck` is run in `packages/cli/`
- **THEN** `tsc` SHALL pass with no errors using the extended config

### Requirement: CLI stub entry point

The CLI entry point SHALL use citty to define a main command with subcommand support and a global `--dir` argument, given as `--dir=<path>`, that sets the working directory, a global `--json` boolean argument for machine-readable output, and a global `--schema` boolean argument for printing JSON Schema definitions. When invoked with no arguments, the CLI SHALL display help text listing available subcommands. The CLI SHALL externalize Node.js built-in modules and bundle all other dependencies. The `check` subcommand, the `auth` subcommand group, the `rules` subcommand group, and the `agent` subcommand SHALL be registered alongside existing subcommands. The `update-engine` subcommand SHALL NOT be registered.

#### Scenario: Running the CLI with no arguments shows help

- **WHEN** the CLI is executed with no arguments
- **THEN** it SHALL print help text to stdout listing available subcommands including `agent`
- **AND** the help text SHALL NOT list `update-engine`

#### Scenario: Running the CLI with an unknown subcommand shows help

- **WHEN** the CLI is executed with an unrecognized subcommand
- **THEN** it SHALL print help text to stdout

#### Scenario: Update-engine subcommand is not registered

- **WHEN** a user runs `taskless update-engine`
- **THEN** the CLI SHALL print help text (unrecognized subcommand)

#### Scenario: Init subcommand remains unchanged

- **WHEN** a user runs `taskless init`
- **THEN** the CLI SHALL route to the init subcommand handler
- **AND** the init handler SHALL NOT perform scaffold updates

#### Scenario: Update alias is removed

- **WHEN** a user runs `taskless update`
- **THEN** the CLI SHALL NOT route to the init handler
- **AND** SHALL show help text (unrecognized subcommand)

#### Scenario: Global -d flag is accepted

- **WHEN** the CLI is executed with `--dir=/some/path`
- **THEN** the specified path SHALL be available to all subcommands as the resolved working directory

#### Scenario: Working directory defaults to process.cwd()

- **WHEN** the CLI is executed without the `--dir` flag
- **THEN** the working directory SHALL default to `process.cwd()`

#### Scenario: Global --json flag is accepted

- **WHEN** the CLI is executed with `--json`
- **THEN** the flag SHALL be available to all subcommands as `args.json`

#### Scenario: --json defaults to false

- **WHEN** a user runs a subcommand without `--json`
- **THEN** `args.json` SHALL be `false`

#### Scenario: Global --schema flag is accepted

- **WHEN** the CLI is executed with `--schema`
- **THEN** the flag SHALL be available to all subcommands as `args.schema`

#### Scenario: --schema defaults to false

- **WHEN** a user runs a subcommand without `--schema`
- **THEN** `args.schema` SHALL be `false`

#### Scenario: --schema is ignored by commands without --json support

- **WHEN** a user runs `taskless auth login --schema`
- **THEN** the CLI SHALL ignore the `--schema` flag and proceed normally

#### Scenario: Check subcommand is registered

- **WHEN** a user runs `taskless check`
- **THEN** the CLI SHALL route to the check subcommand handler

#### Scenario: Auth subcommand group is registered

- **WHEN** a user runs `taskless auth`
- **THEN** the CLI SHALL route to the auth subcommand group

#### Scenario: Rule subcommand group is registered

- **WHEN** a user runs `taskless rule`
- **THEN** the CLI SHALL route to the rule subcommand group

#### Scenario: Agent subcommand is registered

- **WHEN** a user runs `taskless agent`
- **THEN** the CLI SHALL route to the `agent` subcommand handler

### Requirement: CLI manages .taskless/.gitignore

The CLI SHALL proactively create and maintain a `.taskless/.gitignore` file that ignores local-only files. The gitignore SHALL contain entries for `.env.local.json`, `sgconfig.yml`, and `/.tmp-*` (the scratch request files the agent recipes write, such as `.tmp-rule-request.json` and `.tmp-feedback.json`). Any CLI command that writes to `.taskless/` SHALL ensure the `.gitignore` file exists with these entries before writing.

#### Scenario: .gitignore is created when .taskless/ is first written to

- **WHEN** the CLI creates any file in `.taskless/` (e.g., during `auth login`, `rule create`, or `check`)
- **AND** `.taskless/.gitignore` does not exist
- **THEN** the CLI SHALL create `.taskless/.gitignore` containing `.env.local.json`, `sgconfig.yml`, and `/.tmp-*`

#### Scenario: Existing .gitignore is preserved

- **WHEN** `.taskless/.gitignore` already exists with additional user entries
- **AND** the CLI needs to ensure its entries are present
- **THEN** the CLI SHALL append any missing entries without removing existing content

#### Scenario: .gitignore entries are idempotent

- **WHEN** `.taskless/.gitignore` already contains `.env.local.json`, `sgconfig.yml`, and `/.tmp-*`
- **THEN** the CLI SHALL NOT duplicate the entries

#### Scenario: Scratch files are ignored on an existing scaffold

- **WHEN** a project scaffolded before `/.tmp-*` was an entry runs any command that bootstraps `.taskless/`
- **THEN** `.taskless/.gitignore` SHALL gain a `/.tmp-*` line
- **AND** a `.taskless/.tmp-feedback.json` left behind by an agent SHALL NOT appear in `git status`

### Requirement: CLI infers repositoryUrl from git remote

The CLI SHALL infer the repository URL by running `git remote get-url origin` and canonicalizing the result to `https://github.com/{owner}/{repo}` format. Both SSH (`git@github.com:owner/repo.git`) and HTTPS (`https://github.com/owner/repo.git`) URLs SHALL be supported.

#### Scenario: HTTPS remote URL is canonicalized

- **WHEN** `git remote get-url origin` returns `https://github.com/acme/widgets.git`
- **THEN** the CLI SHALL resolve `repositoryUrl` as `https://github.com/acme/widgets`

#### Scenario: SSH remote URL is canonicalized

- **WHEN** `git remote get-url origin` returns `git@github.com:acme/widgets.git`
- **THEN** the CLI SHALL resolve `repositoryUrl` as `https://github.com/acme/widgets`

#### Scenario: No origin remote

- **WHEN** `git remote get-url origin` fails (no remote named `origin`)
- **THEN** the CLI SHALL print an error: "Could not determine repository URL from git remote. Ensure your repository has an 'origin' remote pointing to GitHub."
- **AND** the CLI SHALL exit with a non-zero exit code

#### Scenario: Non-GitHub remote URL

- **WHEN** `git remote get-url origin` returns a URL that is not a GitHub URL
- **THEN** the CLI SHALL print an error indicating only GitHub repositories are supported
- **AND** the CLI SHALL exit with a non-zero exit code

### Requirement: CLI resolves orgId from JWT

The CLI SHALL extract the `orgId` claim from the stored JWT by decoding it with `jose`'s `decodeJwt()` function. No signature verification SHALL be performed. If the JWT does not contain an `orgId` claim, the token is stale and the CLI SHALL prompt the user to re-authenticate.

#### Scenario: JWT contains orgId claim

- **WHEN** the stored JWT contains an `orgId` claim
- **THEN** the CLI SHALL use the JWT's `orgId` value

#### Scenario: JWT lacks orgId claim (stale token)

- **WHEN** the stored JWT does not contain an `orgId` claim
- **THEN** the CLI SHALL print an error: "Your auth token is missing organization info. Run `taskless auth login` to re-authenticate."
- **AND** the CLI SHALL exit with a non-zero exit code

### Requirement: CLI identity resolution function

The CLI SHALL provide a `resolveIdentity(cwd: string)` function that returns `{ orgId: number, repositoryUrl: string }`. This function combines JWT-based `orgId` resolution with git remote-based `repositoryUrl` inference. All commands that previously read identity from `taskless.json` SHALL use this function instead.

#### Scenario: Full identity resolved from JWT and git remote

- **WHEN** the JWT contains an `orgId` claim and `git remote get-url origin` returns a valid GitHub URL
- **THEN** `resolveIdentity()` SHALL return both `orgId` and `repositoryUrl`

#### Scenario: Auth token not available

- **WHEN** no token is available (no env var, no `.env.local.json`, no global auth file)
- **THEN** `resolveIdentity()` SHALL throw an error indicating authentication is required

### Requirement: CLI info subcommand outputs version as JSON

The CLI SHALL support a `taskless info` subcommand that outputs a JSON object to stdout. The object SHALL contain the CLI `version`, a `harnesses` array, a `tools` array, a `loggedIn` boolean, a `repositoryUrl`, and a `ghOwner`. The `loggedIn` field SHALL be `true` when a token is available (via `TASKLESS_TOKEN` env var or token file) and `false` otherwise.

`harnesses` SHALL carry the detected agent harnesses — Claude Code, Codex, Cursor, OpenCode. Each entry SHALL include the harness name, a list of installed skills with their versions, and whether each skill is current or outdated compared to the CLI's bundled version. When no harness directories are detected, the `harnesses` array SHALL be empty. This array was published under the key `tools` before this change; only the key moves, and the entry shape is unchanged.

`tools` SHALL carry the command-line binaries this CLI's recipes can make use of. Each entry SHALL include the tool `name`, a `present` boolean, an `applicable` boolean, and a `path` string when and only when the tool is present. `present` SHALL be established by looking for a file of that name on `PATH` and SHALL NOT be established by executing anything: the CLI SHALL NOT spawn a detected binary, SHALL NOT read its version, and SHALL NOT hash it. `applicable` SHALL be `false` when the tool could accomplish nothing in this repository whatever is installed — `gh` in a repository with no GitHub `origin` — and `true` otherwise. The two fields SHALL remain distinct: a tool MAY be present and inapplicable, and that state SHALL NOT be reported as absence.

An inapplicable entry SHALL additionally carry a `reason` string stating why, as a fragment naming the property that makes the tool useless there. The field SHALL be optional and SHALL be absent on an applicable tool, which has nothing to explain. It exists so a consumer can tell an unfixable condition from a fixable one without inferring it from the tool's name: `applicable: false` says to drop the capability, and the reason says whether any action by the user would change that.

`repositoryUrl` SHALL be the canonical GitHub repository URL when one is resolvable from the git remote, and `null` otherwise. `ghOwner` SHALL be the owner segment of that URL when resolvable, and the literal `[unknown]` otherwise, matching the value telemetry records. The `applicable` field above SHALL be derived from that same resolution rather than from a second one, so the two cannot disagree.

These fields exist so a caller deciding whether remote generation is available reads the same resolution the CLI enforces, rather than re-deriving the remote itself. `info` carries them because it is already the command consulted for capability state, and is already JSON. No new subcommand SHALL be added for this.

Neither field SHALL make `info` fail: an unresolvable remote is an ordinary state, not an error. Neither SHALL a `PATH` that cannot be read.

#### Scenario: Running taskless info outputs version, tool status, and login status

- **WHEN** a user runs `taskless info` in a repository with Claude Code installed and taskless skills present
- **THEN** stdout SHALL contain a JSON object with `version` (string), `harnesses` (array), `tools` (array), and `loggedIn` (boolean)
- **AND** the `harnesses` array SHALL include an entry for Claude Code with installed skill versions and staleness status

#### Scenario: Info output is valid JSON

- **WHEN** a user runs `taskless info`
- **THEN** the stdout output SHALL be parseable by `JSON.parse()`
- **AND** the resulting object SHALL have a `version` property of type string, a `harnesses` property of type array, a `tools` property of type array, and a `loggedIn` property of type boolean

#### Scenario: Info with no tools detected

- **WHEN** a user runs `taskless info` in a directory with no harness directories
- **THEN** the `harnesses` array in the output SHALL be empty

#### Scenario: Info reports outdated skills

- **WHEN** an installed skill has a `metadata.version` that differs from the CLI's bundled version
- **THEN** the harness entry SHALL indicate the skill is outdated with both the installed and current versions

#### Scenario: Info reports a tool found on PATH

- **WHEN** a user runs `taskless info --json` on a host where `git` is on `PATH`
- **THEN** the `tools` array SHALL contain an entry named `git` with `present: true`
- **AND** that entry SHALL carry the `path` at which it was found

#### Scenario: Info reports a tool missing from PATH without executing anything

- **WHEN** a user runs `taskless info --json` on a host where a detected tool is not on `PATH`
- **THEN** that tool's entry SHALL report `present: false`
- **AND** SHALL carry no `path`
- **AND** the command SHALL NOT have executed any detected binary

#### Scenario: A present tool is inapplicable outside its repository shape

- **WHEN** a user runs `taskless info --json` in a repository with no GitHub `origin`, on a host where `gh` is on `PATH`
- **THEN** the `gh` entry SHALL report `present: true` and `applicable: false`
- **AND** `ghOwner` SHALL be `[unknown]`

#### Scenario: An inapplicable tool reports why

- **WHEN** a user runs `taskless info --json` in a repository with no GitHub `origin`
- **THEN** the `gh` entry SHALL carry a `reason` naming the absent GitHub origin
- **AND** an entry reporting `applicable: true` SHALL carry no `reason`

#### Scenario: Info reports logged in when token exists

- **WHEN** a token is available via `TASKLESS_TOKEN` env var or token file
- **THEN** `loggedIn` SHALL be `true`

#### Scenario: Info reports not logged in when no token

- **WHEN** no token is available
- **THEN** `loggedIn` SHALL be `false`

#### Scenario: Info reports the repository and owner when a GitHub remote is present

- **WHEN** a user runs `taskless info --json` in a repository whose `origin` is a GitHub URL
- **THEN** `repositoryUrl` SHALL be the canonical `https://github.com/{owner}/{repo}` form
- **AND** `ghOwner` SHALL be that URL's owner segment

#### Scenario: Info reports no repository in each no-remote population

- **WHEN** a user runs `taskless info --json` in a directory that is not a git repository, in a repository with no `origin`, or in a repository whose `origin` is not GitHub
- **THEN** `repositoryUrl` SHALL be `null`
- **AND** `ghOwner` SHALL be `[unknown]`
- **AND** the command SHALL exit successfully

### Requirement: CLI version is injected at build time

The CLI's `vite.config.ts` SHALL use the Vite `define` option to replace a `__VERSION__` sentinel with the version the build reports as its own, resolved at build time. For every build target but `nightly` that is the version string in `packages/cli/package.json`. A `nightly` is the exception, because its version is stamped when the publishable artifact is produced and the committed manifest is deliberately left unchanged, so `package.json` names the release the nightly anticipates rather than the nightly itself (see the `cli-nightly-builds` capability). No runtime file reads or import assertions SHALL be used for version resolution.

#### Scenario: Build replaces version sentinel

- **WHEN** `pnpm build` is run in `packages/cli/`
- **THEN** all occurrences of `__VERSION__` in source code SHALL be replaced with the literal version string from package.json

#### Scenario: A nightly build replaces the sentinel with its own stamped version

- **WHEN** a `nightly` build is run
- **THEN** `__VERSION__` SHALL be replaced with the version the nightly is published under, not the version in package.json

### Requirement: citty is the argument parser

The CLI SHALL use `citty` as its sole argument parsing dependency. Each subcommand SHALL be defined as an isolated command object and registered with the main CLI via `defineCommand` and `runMain`.

#### Scenario: citty is declared as a dependency

- **WHEN** inspecting `packages/cli/package.json`
- **THEN** `citty` SHALL be listed in `dependencies`

### Requirement: Error output uses stable codes when --json is set

When any CLI command exits with an error AND `--json` was passed, the command SHALL output a JSON envelope with the shape:

```json
{
  "ok": false,
  "code": "<STABLE_CODE>",
  "message": "<human-readable message>"
}
```

The `code` field SHALL be drawn from a stable enum defined in `packages/cli/src/types/errors.ts`. The enum SHALL include at minimum: `AUTH_REQUIRED`, `NO_GITHUB_REMOTE`, `RULE_GENERATION_FAILED`, `RULE_NOT_FOUND`, `INVALID_INPUT`, `NETWORK_ERROR`. New codes MAY be added but existing codes SHALL NOT be renamed without a major version bump. Recipes reference these codes by name in their `## Errors` section, so stability is required.

#### Scenario: Auth-required error in JSON mode

- **WHEN** a user runs `taskless rule create --from=req.json --json` while logged out
- **THEN** stdout SHALL contain `{ "ok": false, "code": "AUTH_REQUIRED", "message": "..." }`
- **AND** the exit code SHALL be non-zero

#### Scenario: Error code stability is enforced by tests

- **WHEN** the test suite runs
- **THEN** there SHALL be tests verifying the exact `code` strings emitted for each error path
- **AND** renaming a code in the enum without updating both the implementation and the tests SHALL break the build

### Requirement: ast-grep is declared as platform packages, not a wrapper

`packages/cli` SHALL declare the ast-grep platform packages in `optionalDependencies` and SHALL NOT declare the `@ast-grep/cli` wrapper package as a runtime dependency. Every platform package SHALL be pinned to the same exact ast-grep version.

The wrapper MAY be declared as a `devDependency` where a build-time script needs its version, since a devDependency is not installed for consumers and therefore cannot affect the shipped product.

`optionalDependencies` specifically: a `devDependency` is not installed for consumers of the CLI, and a hard `dependency` would fail the install on every host the package does not match. `optional` is what allows `os`/`cpu` filtering to install exactly one package and skip the rest without error, so an unsupported host SHALL install the CLI successfully with no platform package present.

#### Scenario: Only the host-matching package installs

- **WHEN** the CLI is installed on a supported platform
- **THEN** only the ast-grep platform package matching the host's `os` and `cpu` is installed, and the binary is resolvable from the CLI's module context

#### Scenario: The wrapper is absent from what consumers install

- **WHEN** a published CLI tarball's `dependencies` and `optionalDependencies` are inspected
- **THEN** `@ast-grep/cli` is not among them, so no consumer installs it or runs its install script

#### Scenario: Platform packages stay in lockstep

- **WHEN** the declared ast-grep platform packages are inspected
- **THEN** every one is pinned to the same exact version, so no two hosts run different ast-grep versions against the same rules

#### Scenario: Unsupported platform still installs

- **WHEN** the CLI is installed on a platform with no published ast-grep package
- **THEN** the install succeeds with no platform package present and no install-time error

### Requirement: The ast-grep binary requires no install-time step

The ast-grep binary SHALL be usable purely by dependency resolution. Its availability SHALL NOT depend on a dependency lifecycle script having run, and SHALL NOT depend on any file having been copied or linked into another package at install time.

#### Scenario: Binary is available with lifecycle scripts disabled

- **WHEN** the CLI is installed with dependency lifecycle scripts disabled
- **THEN** the ast-grep binary is present and executable, and every ast-grep-backed command runs

#### Scenario: Isolated installs resolve the real binary

- **WHEN** the CLI is executed from an install with strict dependency isolation, such as `pnpm dlx`
- **THEN** the resolved path is the real executable, never a placeholder file

### Requirement: Binary resolution searches all known locations before failing

Resolution SHALL search candidate locations in descending order of confidence — the host's platform package, then `node_modules/.bin`, then `sg` and `ast-grep` on `PATH` — and SHALL return the first that is an executable file. All ast-grep invocations SHALL use this single resolution path.

When no candidate yields an executable, resolution SHALL fail with an error naming the locations it tried. It SHALL NOT return a bare command name and leave the failure to surface as a spawn error.

#### Scenario: Platform package wins over a host install

- **WHEN** the platform package resolves and an unrelated ast-grep is also present on `PATH`
- **THEN** the platform package's binary is executed, because it is the version the CLI pinned

#### Scenario: A host install is used when no platform package resolves

- **WHEN** no platform package is installed for the host but ast-grep is available on `PATH`
- **THEN** resolution returns that binary and ast-grep-backed commands run normally

#### Scenario: Exhausted search fails with a useful message

- **WHEN** no candidate location yields an executable
- **THEN** resolution fails with an error naming the locations that were tried, rather than deferring to a spawn failure

### Requirement: The CLI declares Vale platform packages as optional dependencies

`packages/cli` SHALL declare every supported Vale platform package in `optionalDependencies`, so that installing the CLI also installs the Vale binary matching the host. Each SHALL be pinned to a literal exact version rather than a range or a workspace protocol, so that a newly published platform package reaches the CLI only through a deliberate change.

The declaration SHALL NOT be a `devDependency`, which would not be installed for consumers of the CLI. `optionalDependencies` is required so an unsupported host installs the CLI successfully with no platform package present.

#### Scenario: Installing the CLI brings the host's Vale binary

- **WHEN** the CLI is installed on a supported platform
- **THEN** the matching Vale platform package is installed alongside it and the binary is resolvable from the CLI's module context

#### Scenario: Unsupported platform still installs

- **WHEN** the CLI is installed on a platform with no published Vale package
- **THEN** the install succeeds with no platform package present, and no error is raised at install time

#### Scenario: Versions are pinned exactly

- **WHEN** the CLI's `optionalDependencies` are inspected in a published tarball
- **THEN** each Vale platform package is pinned to a single exact version, not a range or workspace protocol

#### Scenario: A newer platform package does not change the CLI

- **WHEN** a platform package is published for a newer upstream Vale release and the CLI's pin is unchanged
- **THEN** the CLI continues to resolve the pinned version

### Requirement: The CLI determines how it was launched from the path it was launched from

The CLI SHALL determine the command a user would type to reach it again from the shape of `process.argv[1]` together with the process environment, and SHALL expose that determination as a function that is pure over an injected context — an environment record and an argv array — so every launcher case is testable without spawning a process. This mirrors `resolveBuildTarget`, which is pure over an injected `BuildEnvironment` for the same reason.

The detection SHALL recognize two launchers:

- **npx**, identified by an `_npx` cache path segment in `argv[1]`, or by the environment reporting an `exec` command whose lifecycle event is `npx`.
- **pnpm dlx**, identified by a `pnpm/` user agent together with a `dlx` cache path segment in `argv[1]`.

The detection SHALL return "unknown" for everything else, and "unknown" SHALL be a first-class answer rather than a fallback to npx. In particular, `pnpm run`, `pnpm exec`, and pnpm lifecycle scripts all set a `pnpm/` user agent while running the CLI out of the repository's own `node_modules`; they SHALL NOT be reported as `pnpm dlx`. A bare `node` invocation, a `node_modules/.bin` shim, and a global install set no distinguishing signal and SHALL all be reported as unknown.

Yarn and bun are deliberately not detected. They are distinguishable only by the user agent, which the pnpm case demonstrates is not evidence of how the user invoked anything.

#### Scenario: An npx launch is recognized

- **WHEN** the CLI is launched by `npx` and `argv[1]` lies under the npx cache
- **THEN** detection SHALL report an npx launch

#### Scenario: A pnpm dlx launch is recognized

- **WHEN** the CLI is launched by `pnpm dlx` and `argv[1]` lies under pnpm's dlx cache
- **THEN** detection SHALL report a pnpm dlx launch

#### Scenario: A pnpm script is not mistaken for pnpm dlx

- **WHEN** the CLI runs from a `package.json` script under pnpm, with a `pnpm/` user agent and an `argv[1]` inside the repository's `node_modules`
- **THEN** detection SHALL report unknown, not pnpm dlx

#### Scenario: A bare launch is unknown

- **WHEN** the CLI is launched with no package-manager environment at all
- **THEN** detection SHALL report unknown

### Requirement: User-facing CLI invocations name the package the reader is running

Wherever the CLI prints a command for the user to run — an authentication prompt, a re-authentication hint, an error remedy — it SHALL compose that command from the detected launcher and from the package specifier of the build in hand, not from a hardcoded string.

The package specifier SHALL come from the build-target invocation, so a nightly build names `@taskless/cli-nightly` at its published version and a prod build names `@taskless/cli` at its released version. Neither SHALL be handed to a launcher as `@latest` or unpinned: the printed command runs the version the project installed, which is also the version its permission rules allow. A build whose invocation is a filesystem path (`dev`, `self`) SHALL be printed verbatim, since no launcher applies to it.

Where detection reports unknown, the printed command SHALL name `npx` with the correct package specifier. That is a display default for a human reader who needs something runnable, and it is distinct from the recipe renderer's marker, which is read by an agent that can be asked to supply the right answer.

#### Scenario: A nightly names itself in an error message

- **WHEN** a nightly build prints an authentication remedy
- **THEN** the printed command SHALL name `@taskless/cli-nightly` at the nightly's own version, not `@taskless/cli`

#### Scenario: A release names its own version

- **WHEN** a prod build prints an authentication remedy
- **THEN** the printed command SHALL name `@taskless/cli@<version>` at the build's own version
- **AND** SHALL NOT name `@taskless/cli@latest`

#### Scenario: A pnpm script no longer suggests pnpm dlx

- **WHEN** the CLI runs from a `package.json` script under pnpm and prints an authentication remedy
- **THEN** the printed command SHALL NOT suggest `pnpm dlx`, because that is not how the reader reached the CLI

### Requirement: Info reports stale CLI pins

`taskless info` SHALL report the same entries `taskless init` reports under "Init raises Taskless CLI pins", judged against the running version, read from the working directory, its declared workspace packages, and its CI and hook files by the same rules. `info` runs no migration, so it SHALL never report reason `unreleased`. Under `--json` the payload SHALL carry `pinnedCli` in the shape `init --json` uses, `{ manifest, location, name, spec, installed, reason }`, present on every successful run and empty when nothing is raised. Without `--json`, when at least one entry is reported, the output SHALL list each entry with its manifest, location, spec, installed version when known, and what to do with it.

`info` is read-only: it SHALL NOT modify any `package.json`, CI file, or hook, and an unreadable file SHALL NOT make it fail. `--anonymous` SHALL NOT suppress the entries, since they are local state.

The `update` recipe SHALL read the entries from `info --json`, the read-only command it already runs, rather than directing an agent to re-run `init`.

#### Scenario: info --json carries a workspace package's stale pin

- **WHEN** `taskless info --json` runs in a project whose root `package.json` declares `workspaces: ["packages/*"]` and `packages/app/package.json` has `devDependencies["@taskless/cli"]`
- **THEN** `pinnedCli` SHALL contain `{ manifest: "packages/app/package.json", location: "devDependencies", name: "@taskless/cli", spec, installed: null, reason: "dependency" }`

#### Scenario: info --json reports no pins as an empty list

- **WHEN** `taskless info --json` runs where nothing is raised
- **THEN** `pinnedCli` SHALL be an empty array

#### Scenario: Plain info lists the pins

- **WHEN** `taskless info` runs without `--json` and an entry is raised
- **THEN** stdout SHALL name the entry's manifest, location, and spec, and what to do with it

### Requirement: The CLI runs only as the version the project recorded

When `.taskless/taskless.json` records a version for the package the running CLI belongs to, the CLI SHALL refuse to run any subcommand other than `init`, `info`, `auth`, and `feedback` unless its own version equals that recorded version. The recorded version for a package SHALL be the version that package's project launcher runs: its `install.launchers` entry. `install.cliVersion` records only the build that last installed, for display, and SHALL NOT be read as any package's version; scaffold migration 13 moves a legacy one into `install.launchers`. The package the running CLI belongs to SHALL be taken from its build target, not read from its version.

`init` is exempt because it is the command that moves the recorded version. `info`, `auth`, and `feedback` are exempt because they read no rules and serve no recipes, and `info` is where a reader diagnoses the refusal. A bare invocation with no subcommand, `--help`, and `--version` SHALL NOT be refused.

The refusal SHALL apply however the CLI was started, including npx, `pnpm dlx`, a package installed under `node_modules`, and a project launcher. It SHALL exit non-zero with the error code `CLI_VERSION_MISMATCH`, SHALL name the running version and the recorded version, and SHALL name the remedy: running the project launcher, which runs the recorded version, or, when the running CLI is newer, running `init` with it to move the project to it. With `--json` set, the refusal SHALL be printed as the standard error envelope on stdout.

The CLI SHALL NOT refuse when the project has no readable `taskless.json`, when the manifest records no version at all, or when the running build is a development (`self`) build, which has no published version to match. A manifest that records a version only for the other package (a release CLI in a project that recorded only a nightly, or the reverse) SHALL be refused.

#### Scenario: A newer CLI started through npx is refused

- **WHEN** a project's manifest records `install.launchers["@taskless/cli"]` as `0.13.2`
- **AND** a user runs `npx @taskless/cli@0.14.0 check` in that project
- **THEN** the CLI SHALL exit non-zero with `CLI_VERSION_MISMATCH` without scanning
- **AND** the message SHALL name `0.14.0`, `0.13.2`, the project launcher, and `init`

#### Scenario: An older pinned CLI is refused

- **WHEN** the manifest records `0.14.0` for `@taskless/cli`
- **AND** CI runs `@taskless/cli` `0.13.2` from `node_modules`
- **THEN** any gated subcommand SHALL exit non-zero with `CLI_VERSION_MISMATCH`

#### Scenario: init moves the pin

- **WHEN** the manifest records `0.13.2` and a user runs `npx @taskless/cli@0.14.0 init --no-interactive`
- **THEN** `init` SHALL run
- **AND** a following `check` through the project launcher SHALL NOT be refused by this gate

#### Scenario: Exempt subcommands run on any version

- **WHEN** the running version does not match the recorded version
- **THEN** `info`, `auth status`, `feedback`, `--help`, and `--version` SHALL run normally

#### Scenario: A project with no recorded version is not gated

- **WHEN** the project has no `.taskless/taskless.json`, or its manifest records no version under `install.launchers`
- **THEN** every subcommand SHALL run on any version

#### Scenario: A self install does not gate the published builds

- **WHEN** the manifest records `install.cliVersion` as `0.13.0-self` and no `install.launchers`, as a self install over a legacy manifest leaves it
- **THEN** a nightly CLI and a release CLI SHALL each run gated subcommands without `CLI_VERSION_MISMATCH`

#### Scenario: A JSON caller gets the envelope

- **WHEN** a gated subcommand is refused with `--json` set
- **THEN** stdout SHALL hold `{"ok": false, "code": "CLI_VERSION_MISMATCH", "message": ...}`

#### Scenario: A cliVersion with no launchers record is not read

- **WHEN** the manifest records `install.cliVersion` as `0.13.2` and no `install.launchers`
- **THEN** `npx @taskless/cli@0.14.0 check` SHALL NOT be refused with `CLI_VERSION_MISMATCH`

### Requirement: Rule-running commands refuse rules reconciled against other engine versions

`check` and `verify` SHALL refuse to run when `rules.engines` in `taskless.json` records a version for an engine that differs from the version of that engine this CLI bundles, and the project has at least one rule for that engine. They SHALL exit non-zero with the error code `RULES_ENGINE_MISMATCH` before running any engine, and the message SHALL name each differing engine with its recorded and bundled versions.

When a recorded engine is older than the bundled one, the message SHALL direct the reader to the ledger walk (`update`) followed by `update --rules`, which applies any rule migrations and records the bundled engines. When a recorded engine is newer, the message SHALL direct the reader to the CLI the project recorded, since the rules were reconciled by a newer CLI than this one.

An engine the manifest does not record, and an engine with no rules in the project, SHALL NOT cause a refusal: a project that never recorded a reconciliation has no claim to compare against, and an engine with no rules has nothing that could run wrongly.

#### Scenario: Rules behind the bundled engine are refused

- **WHEN** `rules.engines.sg` is `0.45.3`, this CLI bundles ast-grep `0.51.0`, and the project has an ast-grep rule
- **THEN** `check` SHALL exit non-zero with `RULES_ENGINE_MISMATCH` and run no engine
- **AND** the message SHALL name ast-grep `0.45.3` and `0.51.0` and `update --rules`

#### Scenario: Rules ahead of the bundled engine are refused

- **WHEN** `rules.engines.vale` is newer than the Vale this CLI bundles and the project has a Vale rule
- **THEN** `verify` SHALL exit non-zero with `RULES_ENGINE_MISMATCH`
- **AND** the message SHALL say the rules were reconciled by a newer CLI

#### Scenario: An engine without rules is not compared

- **WHEN** `rules.engines.vale` differs from the bundled Vale and the project has no Vale rules
- **THEN** `check` SHALL NOT refuse on account of Vale

#### Scenario: A project that never recorded engines is not gated

- **WHEN** the manifest has no `rules.engines`
- **THEN** `check` and `verify` SHALL run as before

#### Scenario: Reconciling clears the refusal

- **WHEN** `check` was refused because the rules were behind
- **AND** the user runs `update --rules`
- **THEN** a following `check` SHALL NOT be refused by this gate

### Requirement: The version mismatch override has an environment form

`--allow-version-mismatches` SHALL skip the version-pin gate and the engine-version gate as well as the scaffold-version refusal it already skips. The environment variable `TASKLESS_ALLOW_VERSION_MISMATCHES`, set to `1` or `true`, SHALL have the same effect as the flag, so a script that runs a deliberately unpinned build can set it once.

#### Scenario: The flag skips both new gates

- **WHEN** the running version does not match the recorded version, the recorded engines differ from the bundled ones, and the user runs `check --allow-version-mismatches`
- **THEN** `check` SHALL run

#### Scenario: The environment variable is equivalent

- **WHEN** `TASKLESS_ALLOW_VERSION_MISMATCHES=1` is set and the versions do not match
- **THEN** the CLI SHALL behave as though `--allow-version-mismatches` were passed

### Requirement: Follow-up commands after an install name the project launcher

When the CLI prints a command for its reader to run next in an installed project, other than `init`, it SHALL name the project launcher (`./.taskless/bin/cli.mjs`, or `cli-nightly.mjs` for the nightly) rather than an npx or `pnpm dlx` invocation. npx is for installing and upgrading only. A build with no launcher SHALL name its own invocation.

#### Scenario: The upgrade trailer names the launcher

- **WHEN** `npx @taskless/cli@0.14.0 init` runs in a project that recorded `0.13.0`
- **THEN** the trailer SHALL say to run `./.taskless/bin/cli.mjs update`
- **AND** it SHALL NOT say to run `npx @taskless/cli@0.14.0 update`

#### Scenario: The bare notice sends recipes to the launcher

- **WHEN** the CLI runs with no subcommand, outside a terminal, in a project that has `.taskless/bin/cli.mjs`
- **THEN** the notice SHALL say to run `./.taskless/bin/cli.mjs agent` for recipes
- **AND** the scripted-install line SHALL still name the invocation that ran it, followed by `init`

#### Scenario: A directory with no launcher keeps the running invocation

- **WHEN** the CLI runs with no subcommand, outside a terminal, in a directory with no launcher
- **THEN** the notice SHALL name the running invocation for both `init` and `agent`

### Requirement: The bin checks the Node version before loading the CLI

The package `bin` SHALL be a separate built file from the CLI entry. It SHALL compare the running Node version against the package's `engines.node` before it loads any of the CLI, and SHALL load the CLI with a dynamic `import()` only when the version satisfies it, so that an older Node never links the CLI's module graph. When the version does not satisfy it, the `bin` SHALL write one line to standard error naming the required range and the running version, write nothing to standard output, and exit with code 1. A range other than a `>=` lower bound SHALL NOT stop the CLI.

#### Scenario: npx on Node 20

- **WHEN** a user runs `npx @taskless/cli init` on Node 20.19.0 and `engines.node` is `>=22.22.0`
- **THEN** standard error SHALL be `taskless: Taskless needs Node >=22.22.0, you have 20.19.0. Install a newer Node and run it again.`
- **AND** the process SHALL exit with code 1 without loading the CLI

#### Scenario: A satisfying Node runs the CLI

- **WHEN** the running Node satisfies `engines.node`
- **THEN** the `bin` SHALL run the CLI with every argument unchanged

### Requirement: CLI accepts global --local flag with --anonymous as its alias

The CLI SHALL accept a top-level boolean flag `--local` on every subcommand. The flag's behavior SHALL vary by command:

- `rule create`, `rule improve`: switch to local-only flow (no API calls); SHALL be the only way to reach the local-only path
- `rule delete`, `rule verify`, `rule meta`, `check`, `auth logout`, `init`, `update`: accepted as no-op; SHALL succeed without changing behavior
- `info`: skip the API/auth probe; report local state only (CLI version, skills installed, no auth call)
- `auth login`: SHALL exit with code 1 and an error message stating "auth commands cannot run in local mode"

The CLI SHALL also accept `--anonymous`, the flag's original name, as an alias of `--local` on every subcommand that accepts `--local`. Passing either spelling, or both, SHALL select exactly the same behavior. Wherever a requirement in any capability names `--anonymous`, it SHALL apply identically when `--local` is passed.

Text the CLI prints that names the flag (notices, errors, pointers to a recipe, the `agent` topic index) SHALL name `--local`, whichever spelling was passed. `--help` SHALL list both flags, and SHALL NOT render the alias with a single dash.

The `info --json` `authState` value for a skipped probe SHALL remain `"anonymous"`, since it is a machine contract and not a flag name.

The flag SHALL be recognized whether placed before or after positional arguments (per `citty` parsing).

#### Scenario: --local on rule create switches to local flow

- **WHEN** a user runs `taskless rule create --from=req.json --local`
- **THEN** the CLI SHALL execute the local-only branch (no API calls)
- **AND** SHALL produce the same output shape as the API-backed branch

#### Scenario: --local on check is a no-op

- **WHEN** a user runs `taskless check --local`
- **THEN** the CLI SHALL execute identically to `taskless check` (no warning, no error)

#### Scenario: --local on info skips API probe

- **WHEN** a user runs `taskless info --local`
- **THEN** the CLI SHALL report local state only (CLI version, installed skills, scaffold version)
- **AND** SHALL NOT make any HTTP request to verify auth state

#### Scenario: --local on auth login is rejected

- **WHEN** a user runs `taskless auth login --local`
- **THEN** the CLI SHALL exit with code 1
- **AND** SHALL print an error message stating "auth commands cannot run in local mode"

#### Scenario: --anonymous still selects local mode

- **WHEN** a user runs any subcommand with `--anonymous` in place of `--local`
- **THEN** the CLI SHALL behave exactly as it does with `--local`

#### Scenario: Printed text names --local

- **WHEN** a user runs `taskless rule improve --anonymous`
- **THEN** the pointer the CLI prints SHALL name `agent improve-rule --local`

### Requirement: Value flags take their value only after =

Every flag that takes a value SHALL take it only within its own token, as `--flag=value`. A token that is exactly the name of a value-taking flag of the command being run, or of one of its parent commands, appearing before the `--` end-of-options marker, SHALL be refused with `INVALID_INPUT` before the command runs, with a message naming the `--flag=<value>` spelling. This SHALL hold whether or not a token follows the flag. The set of value-taking flags SHALL be read from the command definitions, so a flag declared later is covered without a separate list.

No flag SHALL consume the token after it. A token beginning with `-` SHALL be a flag and any other token SHALL be a positional argument, and every token after `--` SHALL be a positional argument.

The short flag `-d` SHALL NOT exist. A `-d` token before `--` SHALL be refused with `INVALID_INPUT` naming `--dir=<path>`. No other short flag SHALL take a value.

`--help` and `--version` SHALL be answered before this check, so `taskless check --rule --help` prints usage.

#### Scenario: The space spelling is refused with the fix

- **WHEN** a user runs `taskless check --rule no-eval`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT`
- **AND** the message SHALL name `--rule=<value>`
- **AND** nothing SHALL be scanned

#### Scenario: The = spelling runs

- **WHEN** a user runs `taskless check --rule=no-eval`
- **THEN** the check SHALL run only the rule `no-eval`

#### Scenario: A parent's value flag is covered

- **WHEN** a user runs `taskless --dir /tmp/project check`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` naming `--dir=<value>`
- **AND** SHALL NOT try to run a command named `/tmp/project`

#### Scenario: -d is refused

- **WHEN** a user runs `taskless check -d .`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` naming `--dir=<path>`

#### Scenario: A value beginning with - is carried in its token

- **WHEN** a user runs `taskless check --rule=-odd-id`
- **THEN** `-odd-id` SHALL be read as the value of `--rule`

#### Scenario: Under --json the refusal is an envelope

- **WHEN** a user runs `taskless check --json --rule no-eval`
- **THEN** stdout SHALL hold one error envelope with code `INVALID_INPUT`

#### Scenario: Help still answers

- **WHEN** a user runs `taskless check --rule --help`
- **THEN** the CLI SHALL print the usage for `check` and exit 0

### Requirement: An unknown or missing command is a usage error

When the positional arguments name a command or subcommand the CLI does not have, or name a command group that does nothing without a subcommand, the CLI SHALL refuse with `INVALID_INPUT` and exit 1, and SHALL NOT report an internal error. The message SHALL name the commands that exist at the level that was reached, read from the command definitions. Without `--json`, the message SHALL go to stderr and the usage of the command that was reached SHALL go to stdout. The version-pin gate SHALL be answered before this check.

A word after a command that has no subcommands SHALL be read as that command's argument.

#### Scenario: An unknown subcommand names the ones that exist

- **WHEN** a user runs `taskless rule bogus`
- **THEN** the CLI SHALL exit 1 with a message naming `rule bogus` and the subcommands of `rule`
- **AND** stdout SHALL hold the usage for `rule`

#### Scenario: Under --json the refusal is an envelope

- **WHEN** a user runs `taskless rule bogus --json`
- **THEN** stdout SHALL hold one error envelope with code `INVALID_INPUT` and nothing else

#### Scenario: A command group without a command is refused

- **WHEN** a user runs `taskless rule`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` naming the subcommands of `rule`

#### Scenario: A command that runs on its own is unaffected

- **WHEN** a user runs `taskless auth`
- **THEN** the CLI SHALL print the authentication status

#### Scenario: Telemetry records a usage error

- **WHEN** an unknown command is refused and telemetry is enabled
- **THEN** `cli_error` SHALL carry the code `INVALID_INPUT`
