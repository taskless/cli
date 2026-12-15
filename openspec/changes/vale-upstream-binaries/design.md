## Context

Vale is vendored in two halves (see `release-vale.yml` and `vale-upgrade.yml` headers):

- **republish** (`release-vale.yml`, `vendor/vale/republish`): `vale-detect.cjs` rewrites `.github/scripts/vale-manifest.json` with six binary-archive digests plus one per grammar archive. On merge, `vale-gate.cjs` → `vale-prepare.cjs` (download, verify, unpack, stamp, `npm pack`) → a credentialed publish of seven packages at one `<valeVersion>-<stamp>`. `vale-release.cjs` holds the pure logic for all of it.
- **upgrade** (`vale-upgrade.yml`, `vendor/vale/upgrade`): `vale-upgrade-wait.cjs` waits out the publish race. Then `vale-upgrade-detect.cjs` reads all seven `@taskless/vale-*` from npm, moves every pin plus `VALE_VERSION`, and regenerates `src/generated/vale-vocabulary.ts`. `vale-upgrade-report.cjs` writes the contract-suite verdict into the PR body.

ast-grep has only an upgrade half, and its pins are upstream versions verbatim. `engine-version-consistency.test.ts` already asserts both shapes: equality for ast-grep, and "`VALE_VERSION` or a stamp of it" for one shared Vale pin.

Measured on 2026-12-14:

- `@vale-cli/vale-{darwin,linux,win32}-{x64,arm64}` exist at 3.29.0, 3.30.0 and 3.31.0. Each contains `vale` (`vale.exe` on win32), `package.json`, `README.md` and `LICENSE`. They have `os`/`cpu` fields, no `bin` and no `scripts`, and `preferUnplugged: true`.
- For every platform, the executable in `@vale-cli/vale-<platform>@3.29.0` and in `@taskless/vale-<platform>@3.29.0-20261202070856` has the same SHA256, so the switch is packaging-only:

  | Platform     | SHA256 of both executables                                         |
  | ------------ | ------------------------------------------------------------------ |
  | darwin-arm64 | `00fe73746bcb439962f2d85064621861b6131a6a3a6d10e03ece9abf4fac609c` |
  | darwin-x64   | `be3bf0ab7f4239759d66a54ec4cef0f2550bfeca240d4e0c4fb17d6bb17c07e5` |
  | linux-arm64  | `fd1711cf074ae83f6841a38a366b3ac35764ea3f384080f78767c6fa263c2a9e` |
  | linux-x64    | `20acd8d863c46e8d3cc8f8270faf8f9ab3419cd67837b872a25dc2dad6e7f123` |
  | win32-arm64  | `bd20c744fb18475513bd6019ee6002d82c936e1ac999d6d357bf335515fd6432` |
  | win32-x64    | `df31f5a66ca15fef98b4102bf480a2566d5c226fcb21e51922e548fb67bd1d10` |

- Upstream's packages carry no `dist.attestations`.

## Goals / Non-Goals

**Goals:**

- The repository stops building, checksumming and publishing Vale executables.
- Moving to a new Vale release stays one automated pull request that moves binary pins, grammar pin, `VALE_VERSION` and vocabulary together and is green by construction.
- The first switch is behavior-neutral for CLI users.

**Non-Goals:**

- Upgrading Vale past 3.29.0. The normal `vale-upgrade.yml` run does that afterwards, as its own reviewed PR with the vendor contract.
- Adopting upstream's JS API (`lint`, `lintText`, `fixFiles`).
- Deprecating or unpublishing `@taskless/vale-<platform>` on npm. That is a maintainer action with npm credentials, listed in the Migration Plan.
- Asking upstream for grammar packages or provenance.

## Decisions

### D1. Depend on the six platform packages directly, not on `@vale-cli/vale`

The CLI lists `@vale-cli/vale-<os>-<cpu>` in `optionalDependencies`, the way it lists `@ast-grep/cli-*` today.

- **Why:** `resolvePlatformBinary` calls `require.resolve` from `@taskless/cli`. Under pnpm's isolated `node_modules` (and `pnpm dlx`), a transitive optional dependency of `@vale-cli/vale` cannot be resolved from our package. ast-grep hit exactly this, which is why its platform packages are direct dependencies.
- **Alternative: depend on `@vale-cli/vale` and call its exported `binaryPath()`.** Rejected. It adds a dependency whose only use would be one function, and it brings the wrapper's `VALE_BINARY` env override into the CLI's resolution order, which `check` and `verify` have never honored. The resolver's tiers (platform package, then PATH, each identity-checked) stay ours.
- **Alternative: a caret range.** Rejected by the spec. The CLI pins every engine exactly.

### D2. `VALE_BINARY.packagePrefix` becomes `@vale-cli/vale`, and nothing else in the resolver moves

Upstream's names are `<prefix>-<os>-<cpu>` with no libc suffix, and the file is `vale` / `vale.exe`, the same as ours. So `toolchainSuffix: false` and `binaryNames: ["vale"]` stand. `platform-binary.test.ts` gains a case that pins the expected candidate list for Linux and win32 under the new prefix, so a future prefix change cannot silently add a `-gnu` suffix.

### D3. Switch at 3.29.0, the release already pinned

The first layer pins `@vale-cli/*@3.29.0` and leaves `VALE_VERSION`, the grammar pin `3.29.0-20261202070856`, the vocabulary and the vendor contract alone. Upstream's 3.29.0 linux-x64 binary is byte-identical to ours. Task 1 confirms this for every platform, so the switch is packaging-only. That keeps the contract tests meaningful: a failure in this change is a packaging fault, not a Vale behavior change.

### D4. The pin-alignment test asserts the new relationship

`engine-version-consistency.test.ts`'s Vale case becomes:

- every `@vale-cli/vale-*` pin equals `VALE_VERSION` verbatim (ast-grep's shape), and
- `@taskless/vale-grammars` is `VALE_VERSION` itself or `VALE_VERSION-<stamp>` (today's prefix-with-dash relationship, now applied to the grammars only), and
- no `@taskless/vale-<platform>` pin remains, so a half-migrated manifest fails.

### D5. The upgrade detector reads two registries' worth of packages and requires both

`vale-upgrade-detect.cjs` today reads seven `@taskless/vale-*` names and compares stamps. It becomes:

1. Read the newest `@taskless/vale-grammars` stamp. Its Vale component is the candidate release.
2. Require all six `@vale-cli/vale-<platform>` at exactly that plain version. Any missing package fails the run (today's "partial set" rule).
3. With `--write`, set the six upstream pins to `<v>`, the grammar pin to the stamp, and `VALE_VERSION` to `<v>`, then let the existing vocabulary and consistency steps run.

The grammar package drives the candidate because it is the later of the two: our release workflow publishes it only after upstream's GitHub release exists and its grammars pass verification, while upstream publishes its binaries to npm as part of its own release. Step 2 still checks them rather than assuming they exist.

- **Alternative: drive from upstream's `@vale-cli/vale` `latest`.** Rejected. It would find a release before its grammars exist, and then have to do nothing anyway.

In layer 1, `vale-upgrade-wait.cjs` keeps waiting for the grammar publish of a merged manifest, now for one package instead of seven. Layer 2 deletes it (D6): once there is no manifest merge to race against, `vale-upgrade.yml` runs on the grammar publish's success instead.

### D6. `release-vale.yml` becomes an unattended grammar release

The digest pull request existed because every other part of vendoring Vale went through a person. A reviewer can't judge a digest GitHub recorded for an upstream asset any better than one in upstream's checksums file. So the review is dropped, and integrity comes from checking the download against GitHub's recorded digest at download time. Fitness comes from a test, and the person reviews behavior where it matters: the pin bump.

The workflow runs daily and on `workflow_dispatch`, and publishes from `main` only, as four jobs:

1. **resolve** (`contents: read`, no environment, no id-token). Reads upstream's latest release. If `@taskless/vale-grammars` already has a version whose Vale component is that release or a newer one, it stops. "Or newer" matters if upstream withdraws a release: its `latest` falls back, and publishing that would move npm's `latest` tag backwards. A dispatch with `republish` skips this check, for a packaging fix. Upstream unchanged publishes nothing, as `vale-gate.cjs` decides today, but keyed on upstream's latest rather than a committed manifest. Otherwise it lists every `grammar-*.zip` asset with GitHub's recorded `digest`. It refuses a release with no grammar assets, or any asset without a digest.
2. **prepare** (same permissions). Downloads each archive and verifies it against the digest from step 1 before unpacking, then stamps and `npm pack`s the package. It runs nothing it downloaded.
3. **test** (same permissions). Installs `@vale-cli/vale-linux-x64` at that release, and runs it with `VALE_GRAMMARS_PATH` set to the packed grammars over one fixture per comment-tier extension the CLI lists. It fails if Vale warns that any grammar is not installed, exits non-zero, or misses a word planted in the comment. This is the "passes tests" gate. It is a job of its own so that the binary never shares a machine with the tarball that gets published: `publish` takes the one `prepare` uploaded. If upstream has not published that release to npm yet, the job fails and the next day's run tries again.
4. **publish** (`npm-autopublish`, id-token). Publishes the one tarball. The branch check stays in the workflow and in the environment, as the spec requires.

On success, `vale-upgrade.yml` runs through `workflow_run`, and its daily schedule stays as a backstop. The upgrade PR is where a human reviews: it carries upstream's changelog, the contract-suite verdict and Validate.

What goes:

- `.github/scripts/vale-manifest.json` and `vale-detect.cjs`, the `vendor/vale/republish` branch, the `phase` dispatch input, and the `push` trigger on the manifest, in both workflows.
- `vale-upgrade-wait.cjs`: `workflow_run` removes the race it existed for.
- From `vale-release.cjs`: the platform table, checksums-file parsing, binary-asset templating and `planManifestUpdate`. What stays is version comparison and stamping, now fed by the resolve job.
- The trusted-publisher bindings for the six platform names become unused. Nothing in the workflow refers to them.

`vale-gate.cjs` and `vale-prepare.cjs` are trimmed in place, so their tests keep covering the paths that remain. A test case for removed code is deleted with that code.

- **Alternative: keep the detect PR but let it auto-merge when green.** Rejected. It keeps the manifest, the branch and `vendor-pr.cjs`'s force-push guards, all to record a digest nobody reads. The npm registry already records what was published.

### D7. Two stacked layers, forward-merged

As in the proposal: layer 1 switches the consumer and the upgrade detector (D1–D5). Layer 2 deletes `packages/vale-<platform>/`, the changesets ignore entries for them, and the binary half of the republish pipeline (D6). Layer 1 is green without layer 2. The republish workflow can still publish platform packages nobody pins, which is harmless because they are inert by the existing "publishing changes no consumer" property. The detector moved in layer 1 no longer reads them.

## Risks / Trade-offs

- **Upstream account compromise ships a malicious Vale.** → Exact pins, so a new upstream version reaches users only through a reviewed upgrade PR. The lockfile integrity hash pins the tarball bytes. This is the same exposure the CLI has to `@ast-grep/cli-*`. The maintainer chose this trade on purpose when the change was proposed: reviewing digests by hand gave little real assurance.
- **The grammar smoke test runs an upstream binary unattended in CI.** The test job (D6) executes `@vale-cli/vale-linux-x64` on a schedule, before any person has looked at that release. That code-execution surface is new: the old digest review gated every download. → The job holds no publish credential and no id-token, and no environment, so it can reach no secret. Its `GITHUB_TOKEN` is scoped to `contents: read` and is not persisted into the checkout (`persist-credentials: false`). It hands the publish job nothing but its verdict: the tarball comes from the prepare job, which runs no downloaded code. A compromised binary could therefore at worst fail the run, or pass grammars that the upgrade PR's Validate and vendor contract then test again before any user gets them.
- **Upstream skips a platform or renames a package.** → The detector requires all six names at one version and fails the run otherwise, so the PR is never proposed. The install itself fails loudly at `pnpm install --lockfile-only` in the upgrade job.
- **Upstream stops publishing to npm.** → The pinned versions stay installable. `release-vale.yml`'s git history holds the binary path for revival.
- **Upstream's binary differs from its GitHub release build.** → Tolerable, since we trust the npm publish either way. Measured identical for 3.29.0 linux-x64. Task 1 checks the remaining platforms once.
- **Grammars and binaries drift apart.** For example, upstream publishes 3.32.0 binaries and we never publish its grammars. → Upgrade proposals wait (D5). The CLI stays on a consistent pair. A failed grammar release run, for example over a missing digest or a smoke-test failure, shows up as a failed workflow on `main`.
- **`.github/workflows/` edits need a maintainer push.** The bot token cannot write workflows. → Workflow edits are kept in their own commits so a maintainer can push just those.

## Migration Plan

1. Layer 1 merges with layer 2 via `gh stack merge`. The CLI's next nightly and release resolve `@vale-cli/vale-<platform>@3.29.0`.
2. Before that release ships, `pnpm cli check` on this repo's own Vale rules reports the same findings as `main`. Task 5 does this on the built tarball under `pnpm dlx`-style isolation.
3. After the release ships, a maintainer may `npm deprecate '@taskless/vale-<platform>@*' "Use @vale-cli/vale-<platform>"` for the six names, and remove their trusted-publisher bindings. This is optional and outside this change: deprecation warns installs of older CLIs, which may not be wanted.
4. The next daily grammar release publishes `@taskless/vale-grammars@3.31.0-<stamp>` unattended. `vale-upgrade.yml` then proposes `@vale-cli/*@3.31.0` + grammars + `VALE_VERSION`, with the vendor contract report, as usual.

**Rollback:** revert layer 1. The `@taskless/vale-<platform>@3.29.0-20261202070856` packages remain on npm. If layer 2 already landed, revert both. The republish pipeline then works again from the restored manifest. A grammar package published unattended in the meantime is inert, because no CLI pins it.
