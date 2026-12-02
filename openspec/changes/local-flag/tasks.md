## 1. Flag

- [x] 1.1 Add `localModeFlags` / `isLocalMode` in `src/util/local-flag.ts`, declaring `--local` and `--anonymous` as separate citty args (citty renders an `alias` with one dash)
- [x] 1.2 Use them in `agent`, `auth login`, `auth logout`, `check`, `info`, `init`, `update`, `rule create`, `rule improve`, `rule meta`, `rule delete`
- [x] 1.3 Name `--local` in the check notice, the auth rejection, the rule pointers, `info`'s auth line, the agent index and the recipe fetch line

## 2. Docs

- [x] 2.1 Recipes and `skills/taskless/SKILL.md` use `--local`; the skill notes the alias

## 3. Tests

- [x] 3.1 Rename the flag matrix to `local-flag.test.ts` and drive it with `--local`
- [x] 3.2 Cover the `--anonymous` alias for `info`, `auth login`, `rule create`, `rule improve`, `agent`, `check`, and `--help`
