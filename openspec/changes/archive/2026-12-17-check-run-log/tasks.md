## 1. Report

- [x] 1.1 Add `reportRun` to the v2 client, and a `signal` to `whoami` and `resolveActingOrg`
- [x] 1.2 Add `rules/run-report.ts`: build the body, resolve git state, send with a timeout and one retry
- [x] 1.3 Send it from `check` after the output is written, skipping `--local`

## 2. Tests and docs

- [x] 2.1 Test the request shape, the opt-out not applying, logged out, retries, ignored failures, and the timeout
- [x] 2.2 Test through the built CLI that a failing report changes neither output nor exit code
- [x] 2.3 Describe the report in both READMEs

## 3. Changeset and verification

- [x] 3.1 Add the `patch` changeset
- [x] 3.2 Run `pnpm typecheck`, `pnpm lint`, and `pnpm test`
- [x] 3.3 Archive the change
