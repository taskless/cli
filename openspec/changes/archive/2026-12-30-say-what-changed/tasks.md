## 1. Implementation

- [x] 1.1 Read, sanitize and cap the digest, and narrow it to the skipped releases
- [x] 1.2 Print it at the end of `agent ok`, and count it in `check`'s notice
- [x] 1.3 Write each release's entry in `pnpm bump`, and backfill breaking changes to 0.11.0

## 2. Docs and tests

- [x] 2.1 Add the `**Breaking:**` convention to AGENTS.md
- [x] 2.2 Test that existing output is unchanged, and that bad, slow and hostile digests are safe

## 3. Changeset and verification

- [x] 3.1 Add the `patch` changeset
- [x] 3.2 Run `pnpm typecheck`, `pnpm lint`, and `pnpm test`
- [x] 3.3 Archive the change
