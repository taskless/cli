# Taskless

Taskless turns the corrections you give your coding agent into rules that run on every change. Correct once. Enforced forever.

## What Taskless is

When you correct your coding agent, Taskless captures that correction as a rule: a real file in your repo, enforced by [ast-grep](https://ast-grep.github.io), [Vale](https://vale.sh), or a runtime check ([which needs an account](#accounts)). The same rules run in your editor, for every agent, and in CI, with one command and one exit code. You can start without an account.

## Get started

**1. Install the skill.** In a repository with a coding agent configured (a `.claude/`, `.cursor/`, `.opencode/`, or `.agents/` directory), run the installer:

```bash
npx @taskless/cli
```

It detects your agent tools and installs the Taskless skill into each of them. `pnpm dlx`, `bun x`, and `yarn dlx` work too. If pnpm stops to ask whether to run esbuild's build script, answering no is safe: Taskless works without it. pnpm 11.0.0 to 11.0.4 and 12.0.0 to 12.4.2 fail with `ERR_PNPM_IGNORED_BUILDS` instead of asking. Upgrade pnpm, or run `pnpm dlx --allow-build=esbuild @taskless/cli`. pnpm older than 10.14 does not accept that flag and does not need it.

**2. Get onboarded.** Ask your agent to help you get started with Taskless. It reviews your codebase and history and helps you turn the strongest candidates into rules.

**3. Create a rule.** Describe it in plain language:

> Create a taskless rule that catches direct fetch() calls without error handling.

Rules are authored and validated locally, with no account and no API calls. Your agent tells you before it uses the Taskless service.

**4. Check your code.** Ask your agent to run taskless check, or run it yourself through the project launcher the installer writes:

```bash
./.taskless/bin/cli.mjs check
```

Matches are reported with file, line, severity, and message. The command exits `1` on error-severity matches, so it drops straight into CI. Ask your agent to "add taskless to CI" to wire it into the CI system you already use.

A free [Taskless account](https://docs.taskless.io/getting-started/full-setup/) adds AI-powered rule generation with validation and test cases, plus a GitHub integration that turns PR comments and issues into rules. It's also what lets runtime rules run; see [Privacy and accounts](#privacy-and-accounts). See the [Taskless docs](https://docs.taskless.io/getting-started/) for the full guide, including tips for writing better rules.

## Privacy and accounts

### Telemetry

The CLI sends usage events. They hold the CLI version, your OS, the languages your repository uses, counts (rules run, matches found, how long a command took), the GitHub owner name from your git remote, hashed workspace and repository ids, and a random id for your machine. When you're signed in, they also hold your Taskless account and organization ids. They never hold your code, your rule content, or what your rules matched.

Any one of these turns telemetry off:

- `DO_NOT_TRACK=1`
- `TASKLESS_TELEMETRY_DISABLED=1`
- `"telemetry": false` in `.taskless/taskless.json`. The file is checked in, so this turns it off for everyone working in the repository.

### The onboarding report

Onboarding shows its results in the conversation. It then asks whether you would like a webpage version. Nothing is published unless you say yes. After that it asks, separately, whether to run the rules in CI. Onboarding is complete whatever you answer.

The page is unlisted, on [tskl.es](https://tskl.es) at a random URL, and anyone with the link can read it without a login. It names your repository and holds your rules, their fixtures, and counts of what they found. It expires after 30 days. A page is a lot easier to read than terminal output, and easy to share with your team.

Before publishing, the CLI scans everything in the report for anything that looks like a secret or contact detail (API keys, tokens, private keys, email addresses, host names, IP addresses, phone numbers) and withholds whatever matches. `taskless report --delete=<record>` takes the page down, where `<record>` is its file in `.taskless/reports/`. To see a report without publishing it, add `--preview` to `taskless report --from=<file>`.

### Onboarding feedback

Your agent also sends Taskless feedback on how onboarding went. The opening question says so, and you can decline it there. The agent writes it and is told to leave out code and file names. It carries the same details as the CLI's telemetry, your GitHub owner name included, and turning telemetry off turns it off too.

### Accounts

You can start without an account, and that's the point. The CLI doesn't log in by default, and onboarding never logs in. ast-grep rules, Vale rules, rules written into your own linter, `check`, CI, and the report all work with no account.

Runtime rules, the ones that look across files, are the exception. A runtime rule is a program that runs with your permissions and lives in your repository, so anyone who can open a pull request can change it. When you're logged in, `check` hashes each rule file and runs a runtime rule only when the Taskless service confirms it issued that exact file. Logged out, `check` still runs your ast-grep and Vale rules and skips runtime rules, saying which ones and why.

When you're logged in, each `check` also reports the run to your organization, so it can see what its rules catch: how many findings each rule produced, by severity and number of files, along with the exit code, the commit and branch, and whether it ran in CI. It never sends a path, your code, or a finding's message. This is your organization's own record rather than telemetry, so the telemetry settings above don't turn it off. Logged out, or with `--local`, nothing is sent.

## What's in this repository

This repository is the source for three things that ship together:

1. **The Taskless CLI**, published to npm as [`@taskless/cli`](https://www.npmjs.com/package/@taskless/cli).
2. **The Vale grammar package**, `@taskless/vale-grammars`: the grammars [Vale](https://vale.sh) uses to read comments in source code, wrapped in an npm package so the CLI can use them with no download step.
3. **The canonical Taskless skill**, the `SKILL.md` that agents (Claude Code and others) load to work with Taskless, plus the recipes it routes to.

All of them publish from GitHub Actions through npm trusted publishing (OIDC). No npm token is stored anywhere in this repository.

```
packages/
  cli/                       # @taskless/cli
    src/agent/               # recipes served by `taskless agent <topic>`
  vale-grammars/             # @taskless/vale-grammars
skills/
  taskless/SKILL.md          # the canonical Taskless skill
.claude-plugin/              # Claude Code Plugin Marketplace manifest
.github/
  workflows/                 # release, nightly, Vale, and validation pipelines
scripts/                     # version, changelog, and skill-metadata helpers
openspec/                    # specs and in-flight change proposals
```

## 1. The Taskless CLI

`@taskless/cli` creates, checks, and manages Taskless rules in a project, for agents and for people. The installer pins the CLI version in `.taskless/taskless.json` and writes a launcher, `./.taskless/bin/cli.mjs`, that runs exactly that version. Run every command through the launcher. Any other CLI version refuses to run in the project.

See [`packages/cli/README.md`](./packages/cli/README.md) for the full command reference.

### Releases

Releases are automated with [Changesets](https://github.com/changesets/changesets):

1. A pull request that changes the CLI adds a changeset (`pnpm changeset`).
2. On merge to `main`, `release-cli-changeset.yml` maintains a **Version Packages** pull request that folds pending changesets into the version and `CHANGELOG.md`.
3. Merging that pull request triggers `release-cli.yml`, which publishes `@taskless/cli` with provenance over OIDC and tags the released commit (`vX.Y.Z`).

Tagging started at `v0.9.0`; earlier releases weren't tagged.

### Nightly builds

Everything merged to `main` publishes as **`@taskless/cli-nightly`**, so you can try unreleased changes without waiting for a release:

```bash
npx @taskless/cli-nightly@latest --version
```

The nightly's executable is also `taskless`, so it replaces the release when installed. Installing both globally collides on that binary, so install one or the other.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for how nightlies are versioned and published, and for how to test against one without disturbing a release you already have installed.

## 2. The Vale grammar package

Taskless runs prose rules with [Vale](https://vale.sh). Two kinds of package bring it in, and nothing downloads at install time:

- **The binary** is Vale's own. The CLI lists `@vale-cli/vale-<os>-<cpu>` for macOS, Linux, and Windows on x64 and ARM64 as optional dependencies, and the package manager installs only the one matching the host. This repository doesn't publish it.
- **The grammars** are `@taskless/vale-grammars`, published from here. Vale uses these tree-sitter grammars to find comments in source code, and since Vale 3.27.0 they ship apart from the binary. They are WebAssembly, the same bytes on every host, so there is one package rather than one per platform. The CLI names its directory to Vale through `VALE_GRAMMARS_PATH`.

Two workflows keep them current:

- **`release-vale.yml`** checks for a new Vale release every day. It downloads each grammar archive, verifies it against the SHA256 GitHub recorded for it, runs Vale's own binary with the packed grammars over every kind of source file the CLI lints, and publishes the package over OIDC as `<valeVersion>-<timestamp>`. Nobody has to approve it, because publishing changes nothing for a CLI user.
- **`vale-upgrade.yml`** opens a pull request that moves the CLI's pins once the binaries and the grammars are both on npm for a newer release. That pull request is where a person reviews a new Vale.

The package's [README](./packages/vale-grammars/README.md) covers versioning and provenance in detail.

## 3. The Taskless skill

[`skills/taskless/SKILL.md`](./skills/taskless/SKILL.md) is the canonical Taskless agent skill. It's a small router. For any Taskless action (create, improve, or delete a rule, run checks, authenticate, wire CI), it fetches the matching recipe with `taskless agent <topic>` and follows it. `taskless agent` with no topic lists every topic.

The recipes themselves live in [`packages/cli/src/agent/`](./packages/cli/src/agent/) and are embedded into the CLI bundle at build time, so a recipe always matches the CLI version that serves it.

The skill reaches agents through these channels:

- **The installer** (`npx @taskless/cli`) installs the skill to `.taskless/skills/taskless/` and a reference stub in each harness's skill directory, such as `.claude/skills/taskless/`.
- **Claude Code Plugin Marketplace** reads `.claude-plugin/marketplace.json` and `plugin.json`.
- **Vercel Skills CLI** (`npx skills add`) discovers skills from the `skills/` directory.

The skill's `metadata.version` tracks the CLI version. `pnpm bump` syncs it, and the CLI build fails if the two disagree.

### Adding a new topic recipe

Agent-facing instructions are **recipes** served by the one skill. To add a topic:

1. Create `packages/cli/src/agent/<topic>.md` following the template the existing recipes use (Goal / Preconditions / Steps / Input schema / Errors / See Also).
2. For a topic with a substantively different local-only flow, add `<topic>.anonymous.md`. The `agent` command looks up the variant automatically.
3. Update the topic table in `skills/taskless/SKILL.md` so agents can discover the new topic.

## Local development

See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, checks, and the pull request process.

The CLI bakes its own invocation string into the skill, command, and recipe content it installs. The build target picks that string through the `TASKLESS_BUILD_TARGET` env var and Vite `define`, from the same source files. Each target writes to its own gitignored directory, so the builds never overwrite each other:

| Command           | Output dir   | Baked invocation                       | Use for                                                                              |
| ----------------- | ------------ | -------------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm build`      | `dist/`      | `npx @taskless/cli`                    | Production / published builds (default).                                             |
| `pnpm build:self` | `dist-self/` | `node packages/cli/dist-self/index.js` | Dogfooding **in this repo** (path is repo-root-relative; run the CLI from the root). |

`pnpm build:self` builds the CLI with the relative invocation and then runs `taskless init --no-interactive` to install into this repo, so `.claude` gets real reference stubs that delegate to the canonical `.taskless/` content, exactly like any other install.

> The `self` invocation is a local path and must never be published: only `pnpm build` produces a release artifact. It's also relative to this repo root, so no build target here yields a CLI you can run from another repository. Use a published nightly for that.

### Running the local build

The root `package.json` defines a `cli` script pointing at `./packages/cli/dist/index.js`. That script runs the CLI built from this working tree instead of a published release, which is what `AGENTS.md` points contributors and agents at while they're working in this repo. Nothing rebuilds `dist/` for you, so run `pnpm build` first when you want current behavior.

## License

MIT. See [LICENSE](./LICENSE). The Vale binaries carry Vale's own MIT license, shipped unmodified in each platform package.
