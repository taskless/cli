## Why

Vale now publishes its own binaries to npm: `@vale-cli/vale`, plus one package per platform, `@vale-cli/vale-<os>-<cpu>`. They use the same layout we built `@taskless/vale-*` for: `os`/`cpu` fields, binary-only contents, no install script. Releases have gone out since 3.29.0 (2026-11-28; announced at <https://vale.sh/blog/npm> on 2026-12-11). That makes our republishing pipeline redundant for the binaries. Today we fetch release archives, a person reviews six SHA256 digests, a credentialed job publishes six timestamp-stamped packages, and the bootstrap needs a trusted publisher per package. Upstream's packages remove all of that, the same way ast-grep's have always worked for us.

The digest review was meant to be the trust boundary. In practice it asks a maintainer to approve hashes they have no independent way to judge. Taking Vale from its author's npm account, pinned exactly and locked by the lockfile's integrity hash, is the trust model we already accept for ast-grep. It is also where an upstream compromise would be caught: in the registry, not in our reading of a checksums file.

Upstream does not ship the tree-sitter grammars Vale 3.27+ uses to find comments. `@taskless/vale-grammars` therefore stays ours.

## What Changes

- The CLI takes its Vale binary from `@vale-cli/vale-<os>-<cpu>`, pinned exactly at a plain upstream version (`3.29.0`), in place of `@taskless/vale-<os>-<cpu>@<valeVersion>-<stamp>`. The first switch stays on Vale 3.29.0, the release the CLI already runs, so it changes packaging and nothing else. The upstream 3.29.0 linux-x64 binary is byte-identical to ours (SHA256 `20acd8d8…e7f123` in both).
- The binary resolver looks under the `@vale-cli/vale` prefix. The naming already matches ours (`<os>-<cpu>`, no libc suffix, `vale` / `vale.exe`), so the resolver logic does not change.
- `@vale-cli/vale` (the JS wrapper) is **not** a dependency. The CLI keeps running the binary through its own resolver, which needs flags and output handling the wrapper's `lint` / `lintText` / `fixFiles` do not expose.
- `vale-upgrade.yml` and its detector read upstream's platform set from npm. They propose a bump only once `@taskless/vale-grammars` has also been published for that Vale version, and they move the grammar pin in the same commit.
- `release-vale.yml` shrinks to the grammar package and **publishes it unattended**. When upstream has a release whose grammars we have not published, the workflow verifies each grammar archive against the SHA256 GitHub recorded for it, unpacks it, and checks that upstream's own Vale binary for that release loads every grammar. If all of that passes, it publishes `@taskless/vale-grammars`. There is no longer a digest pull request on `vendor/vale/republish`, and no human review of digests. Human review moves to where it already decides something: the upgrade pull request that moves the CLI's pins, which runs the full suite and the vendor contract against the new Vale.
- `vale-manifest.json`, `vale-detect.cjs` and the `vendor/vale/republish` branch are removed. Nothing pins an intended Vale version in the repository any more. The CLI's own pins are that record.
- **BREAKING (repository only, not for CLI users):** the six `packages/vale-<os>-<cpu>/` directories are removed, along with their entries in the changesets ignore list, the binary half of `vale-manifest.json`, and the binary-only scripts and tests. Their npm packages stop receiving new versions. Versions already published stay installable for any older CLI that pins them, and deprecating them on npm is a maintainer step outside this change.
- `@taskless/vale-grammars` keeps its `<valeVersion>-<stamp>` scheme. Its Vale component must equal the upstream binary version the CLI pins, replacing the "every Vale pin is one identical stamp" rule.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `vale-binary-packages`: drops every requirement about publishing, versioning and checksumming Vale **binary** packages, and the human digest review for grammars. Adds a requirement that the CLI consumes upstream's per-platform packages at an exact version. The grammar-package requirements are kept and restated for a release that no longer carries binaries, and the pin-alignment rule is rewritten to tie the grammar stamp to the upstream binary version.

## Delivery shape

**Stacked, merging forward.** It has two layers, and each is green on its own.

1. **Consume upstream.** Pins, resolver prefix, upgrade detector, version-consistency test, docs and the spec delta. On its own it leaves `release-vale.yml` still able to publish `@taskless/vale-<platform>` packages nobody pins. That is wasteful, but correct and inert.
2. **Retire our binary pipeline and the digest review.** Delete the six package directories, the binary half of the release workflow, the manifest and the detect phase. The grammar release becomes an unattended verify-test-publish run, and `vale-upgrade.yml` is triggered by its success. This layer archives the change.

Splitting it this way lets a reviewer see the consumer switch, which is behavior, apart from a large deletion, which is not. Both layers touch `.github/workflows/`, which the bot cannot push, so those commits may need a maintainer's push.

## Impact

- **Dependencies:** `packages/cli/package.json` `optionalDependencies` (six names change). `pnpm-lock.yaml` is regenerated.
- **CLI source:** `src/rules/vale/binary.ts` (prefix), plus comments naming `@taskless/vale-*` in `capabilities.ts`, `constraints.ts`, `platform-binary.ts`, `vale/formats.ts`, `vale/grammars.ts`, `node/runtimes/index.ts`, `install/pinned-cli.ts`, and the `update` recipe (`src/agent/update.md`). `packages/cli/assets/reference.json` is regenerated.
- **Tests:** `engine-version-consistency.test.ts` (pin alignment), `platform-binary.test.ts`, `vale-vendor-contract.test.ts`, `vale-grammars.test.ts`, `vale-run.test.ts`, `vale-verify.test.ts`, `vale-orchestration.test.ts`.
- **CI:** `release-vale.yml`, `vale-upgrade.yml`, `.github/scripts/vale-{detect,gate,prepare,release,upgrade-detect,upgrade-report,upgrade-wait}.cjs` and their tests, `vale-manifest.json`, `nightly-pack.cjs`, comments in `release-cli*.yml` and `ast-grep-upgrade.yml`.
- **Repo:** `packages/vale-<os>-<cpu>/` (removed), `.changeset/config.json`, `.gitignore` (`.vale-dist/` stays for grammars), `scripts/next-version.ts`, `README.md`.
- **CLI users:** none on the first switch: same Vale release, same bytes. A `pnpm dlx @taskless/cli` install fetches `@vale-cli/vale-<platform>` instead of `@taskless/vale-<platform>`.
- **Supply chain:** the binary now comes from Vale's own npm publish (maintainer `jdkato`, repository `vale-cli/vale`). Upstream's 3.31.0 packages carry no npm provenance attestation, so our trust rests on their account security and our exact pin plus lockfile integrity, the same as for `@ast-grep/cli-*`.
