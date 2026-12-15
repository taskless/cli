<!-- Layer 1 (consume upstream): groups 1–5. Layer 2 (retire our binary pipeline): groups 6–8. -->

## 1. Confirm upstream 3.29.0 is a drop-in

- [x] 1.1 For each of the six platforms, `npm pack` `@vale-cli/vale-<platform>@3.29.0` and `@taskless/vale-<platform>@3.29.0-20261202070856`, and compare the executable SHA256. Record the six results in design.md Context. Verified when all six match, or when any mismatch is written up as a finding before going on.
- [x] 1.2 Confirm every upstream platform package declares `os`/`cpu`, no `bin`, no `scripts`, and ships `vale` (`vale.exe` on win32). Verified with `npm view <pkg>@3.29.0 os cpu bin scripts` for each.

## 2. Switch the CLI's pins and resolver (layer 1)

- [x] 2.1 In `packages/cli/package.json`, replace the six `@taskless/vale-<platform>` optional dependencies with `@vale-cli/vale-<platform>` at exactly `3.29.0`, and leave `@taskless/vale-grammars` at `3.29.0-20261202070856`. Run `pnpm install` and verify `pnpm-lock.yaml` resolves the six upstream names and none of ours.
- [x] 2.2 Set `VALE_BINARY.packagePrefix` to `@vale-cli/vale` in `src/rules/vale/binary.ts`, and rewrite its docblock to say why the naming already fits. Verify `pnpm build && pnpm cli check` runs the Vale engine on this repo with no "Vale binary not found" notice.
- [x] 2.3 Add a `platform-binary.test.ts` case that pins the candidate package names for Linux and win32 under the new prefix, with no `-gnu`/`-msvc` suffix. Verified by the test passing, and failing when `toolchainSuffix` is flipped.
- [x] 2.4 Update comments that name `@taskless/vale-*` as the binary's source in `capabilities.ts`, `constraints.ts`, `platform-binary.ts`, `vale/formats.ts`, `vale/grammars.ts`, `node/runtimes/index.ts` and `install/pinned-cli.ts`. Verify with `git grep -n "@taskless/vale-" packages/cli/src`, which should show only grammar references.

## 3. Pin alignment and tests (layer 1)

- [x] 3.1 Rewrite the Vale case in `engine-version-consistency.test.ts` per design D4: upstream pins equal `VALE_VERSION`, the grammar pin is `VALE_VERSION` or a stamp of it, and no `@taskless/vale-<platform>` pin remains. Verify the test passes, then fails when one upstream pin is hand-edited to `3.30.0`.
- [x] 3.2 Update `vale-vendor-contract.test.ts`, `vale-grammars.test.ts`, `vale-run.test.ts`, `vale-verify.test.ts` and `vale-orchestration.test.ts` wherever they name the platform packages. Verified by `pnpm --filter @taskless/cli test` passing with the vendor contract block for 3.29.0 unchanged.
- [x] 3.3 Update the `update` recipe (`src/agent/update.md`) where it describes where Vale comes from, and regenerate `assets/reference.json` (`pnpm --filter @taskless/cli reference`). Verified by `reference.test.ts` passing.

## 4. Upgrade workflow reads upstream (layer 1)

- [x] 4.1 Change `vale-upgrade-detect.cjs` per design D5. The candidate release comes from the newest `@taskless/vale-grammars` stamp. It requires all six `@vale-cli/vale-<platform>` at that plain version, and `--write` moves the six upstream pins, the grammar pin and `VALE_VERSION`. Extend `vale-upgrade-detect.test.cjs` with cases for grammars ahead with upstream missing a platform, upstream ahead with no grammars, and both present. Verified with `node --test .github/scripts/vale-upgrade-detect.test.cjs`.
- [x] 4.2 Have `vale-upgrade-wait.cjs` wait only for the grammar package of the merged manifest, and update its test. Verified with `node --test .github/scripts/vale-upgrade-wait.test.cjs`.
- [x] 4.3 Update `vale-upgrade.yml` (header and any step naming `@taskless/vale-*` pins) and `vale-upgrade-report.cjs` wording. Keep the workflow edits in their own commit, because the bot cannot push `.github/workflows/`. Verified by `pnpm lint`, which runs the workflow style rules, and by the file parsing as YAML.
- [x] 4.4 Update `nightly-pack.cjs` and `pin-bump.test.cjs` where they assume `@taskless/vale-*` platform pins. Verified with `node --test .github/scripts/*.test.cjs`.

## 5. Layer 1 end-to-end and changeset

- [x] 5.1 Write the changeset on this bottom branch: `patch` for `@taskless/cli`, saying the Vale binary now comes from `@vale-cli/vale-<platform>` and that the Vale release is unchanged.
- [x] 5.2 `pnpm build:next`, `npm pack` the CLI, install the tarball into a scratch directory with `pnpm` (isolated, `--ignore-scripts`), and run `taskless check` against a fixture with a Vale rule over a `.ts` file. Verified when a comment is reported, the same word in code is not, and no grammar-missing notice appears. Task 1.1 already shows the engine is the same bytes `main` runs.
- [x] 5.3 Run `pnpm typecheck`, `pnpm lint` and `pnpm test`, all passing. Push layer 1 and open its PR.

## 6. Make the grammar release unattended (layer 2)

- [x] 6.1 Remove `.github/scripts/vale-manifest.json`, `vale-detect.cjs` and its test, and `vale-upgrade-wait.cjs` and its test. Trim `vale-release.cjs` to version comparison and stamping, removing the platform table, checksums-file parsing, binary asset templating and `planManifestUpdate`. Delete their binary-only test cases. Verified with `node --test .github/scripts/vale-*.test.cjs`.
- [x] 6.2 Have `vale-gate.cjs` decide "already published" from upstream's latest release against `@taskless/vale-grammars` on npm. Have it list every `grammar-*.zip` asset with its recorded digest, and refuse a release with no grammar assets or any asset without a digest. Cover published, unpublished, missing-digest and no-assets cases in its test. Verified with `node --test .github/scripts/vale-gate.test.cjs`.
- [x] 6.3 Have `vale-prepare.cjs` take the asset list from 6.2, verify each download before unpacking, and pack only `@taskless/vale-grammars`. Verified by a test that feeds a tampered archive and expects a refusal before unpack.
- [x] 6.4 Add the grammar smoke test (design D6, test job). Install `@vale-cli/vale-linux-x64` at the release, run it with `VALE_GRAMMARS_PATH` over one fixture per comment-tier extension the CLI lists, and fail on any "grammar … is not installed" warning or a non-zero exit. The job runs with `contents: read` only, `persist-credentials: false`, no environment and no id-token, and passes nothing to the publish job, which takes the tarball from the prepare job. Verified by running it locally against 3.29.0 grammars (passes) and against a directory with one `.wasm` removed (fails).
- [x] 6.5 Rewrite `release-vale.yml` as resolve → prepare → test → publish per design D6. It runs on a daily schedule plus `workflow_dispatch`, with no `push` trigger and no `phase` input. The publish job's `main` check stays, and the header is rewritten. Keep this in its own commit for a maintainer push. Verified by parsing the YAML and `pnpm lint` (no actionlint here).
- [x] 6.6 Have `vale-upgrade.yml` run on `workflow_run` of Release Vale (completed, success) plus its daily schedule and dispatch, and drop the manifest `push` trigger and the wait step. Same commit as 6.5. Verified by parsing the YAML and `pnpm lint` (no actionlint here).
- [x] 6.7 Update comments in `release-cli.yml`, `release-cli-nightly.yml` and `ast-grep-upgrade.yml` that describe Vale as repackaged by us or that name the republish branch. Verify with `git grep -n -E "@taskless/vale-(darwin|linux|win32)|vendor/vale/republish|vale-manifest" .github`, which should return nothing.

## 7. Remove the platform packages from the repository (layer 2)

- [x] 7.1 Delete `packages/vale-{darwin,linux,win32}-{x64,arm64}/`. Drop their names from `.changeset/config.json` `ignore` and from `scripts/next-version.ts`'s comment. Keep the `.vale-dist/` ignore, which grammars still use. Verified by `pnpm install`, with `pnpm -r ls --depth -1` showing no `@taskless/vale-<platform>` workspace package.
- [x] 7.2 Rewrite the README's package list. The binary comes from `@vale-cli/vale-<platform>`, and `@taskless/vale-grammars` is the only Vale package this repo publishes. Verified by reading `README.md` and finding no stale table.
- [x] 7.3 Run `pnpm typecheck`, `pnpm lint` and `pnpm test`, all passing.

## 8. Archive and land (layer 2)

- [ ] 8.1 Run the pre-archive scenario check from AGENTS.md on `openspec/specs/vale-binary-packages/spec.md`. Every requirement the delta does not remove must keep every scenario, and the MODIFIED grammar-package requirement must keep its three original scenarios plus "Republishing the same Vale release is always possible". Then `pnpm openspec archive vale-upstream-binaries -y` on this tip, rewrite the `## Purpose` of `openspec/specs/vale-binary-packages/spec.md` by hand (it still describes per-platform packages we build), and verify `pnpm openspec validate --strict` passes. Expect 4 added, 1 modified and 9 removed requirements. The grammar scenarios "Grammar checksum mismatch aborts the release" and "A clean checkout contains no grammar modules" move into the new digest requirement, and only "A new upstream release proposes grammar digests for review" is dropped on purpose.
- [ ] 8.2 Push layer 2, open its PR stacked on layer 1, request `@claude /review` on each PR, and land the stack with `gh stack merge <tip> --yes` once every check and review finding is resolved.
- [ ] 8.3 In the final PR body, list the optional maintainer follow-up from design Migration Plan step 3: npm-deprecate the six `@taskless/vale-<platform>` packages and remove their trusted-publisher bindings. Also delete the stale `vendor/vale/republish` branch if it exists.
- [ ] 8.4 After landing, `aibexd agent broadcast` that Vale binaries now come from `@vale-cli/*` and grammar digests are no longer reviewed, pointing at the archived change.
