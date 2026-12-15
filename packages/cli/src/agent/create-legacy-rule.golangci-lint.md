# Topic: create-legacy-rule (golangci-lint)     (CLI v%(CLI_VERSION)s / topic v1)

<!-- include: commandRule -->

## You are here
This is `create-legacy-rule` for golangci-lint. It solves a request by
enabling or configuring a linter golangci-lint already bundles. When
nothing here fits, re-run `%(TASKLESS_CLI)s agent route` and continue from
step 3 of its legacy ladder.

## Goal
Find the bundled linter that makes the problem go away, confirm it in the
installed version, and enable it in the repository's golangci-lint
configuration, in the config version that file already uses.

## Preconditions
- `%(TASKLESS_CLI)s detect --json` reports `golangci-lint`.
- No auth required.

## Steps

1. **Always check the catch-all linters first.** They take your own list,
   and a search for the request's subject will not surface them:
   - `forbidigo`: bans identifiers matched by a regular expression, each
     with its own message, through `forbid` entries of `pattern` and
     `msg`. With `analyze-types: true`, a `pkg` pattern matches the
     import path, so `^v1\.Dump$` can mean one package's `Dump` and not
     another's. It covers most "never call X" requests.
   - `depguard`: bans imports, each with a reason, through named `rules`
     whose `deny` entries are `pkg` and `desc`, scoped with `files`.
     It covers "never import X" and "use Y instead of X".

   Neither is a no-op when left unconfigured. `forbidigo`'s default list
   bans `fmt.Print*`, `print` and `println`, so a repo that enables it with
   no `forbid` list relies on that default: keep those patterns when you
   add yours. `depguard` with no `rules` allows only the standard library,
   so never enable it without writing the rule.

2. **Otherwise, find a bundled linter.** golangci-lint bundles many
   linters, each with its own checks. `golangci-lint help linters` lists
   every linter the installed build has, and the docs describe each one's
   settings at https://golangci-lint.run/docs/linters/configuration/.
   There is no `llms.txt` index for this site.

3. **Confirm against the installed version and config.** Run
   `golangci-lint linters`, which lists the linters the current config
   enables and disables. In a v2 config, read `linters.default` before
   `linters.enable`: it sets the starting set (`standard`, `all`, `none`,
   or `fast`), so a linter can already be on without being listed.

4. **Edit the config golangci-lint actually reads, in its own version.**
   It reads `.golangci.yml`, `.golangci.yaml`, `.golangci.toml`, or
   `.golangci.json`, searching from the directory of the first analyzed
   path up to the root. `golangci-lint config path` prints the one in use.
   - **`version: "2"`:** settings go under `linters.settings.<linter>`,
     and the linter is named in `linters.enable`:
     ```yaml
     version: "2"
     linters:
       enable:
         - forbidigo
         - depguard
       settings:
         forbidigo:
           forbid:
             - pattern: ^fmt\.Print.*$
               msg: Use the logger in internal/log.
         depguard:
           rules:
             main:
               deny:
                 - pkg: github.com/pkg/errors
                   desc: Use the standard errors package.
     ```
   - **No `version` key (a v1 config):** settings go under the top-level
     `linters-settings.<linter>` instead, with the same keys below it.
     Do not migrate the file to v2 as a side effect: `golangci-lint migrate`
     rewrites the whole config and drops its comments, so it is the
     user's decision.

   Then run `golangci-lint config verify`, which checks the file against
   golangci-lint's JSON schema.

5. **No bundled linter fits: return to `route`.** `detect` does not count
   golangci-lint custom rules, so the repository's own rules can never
   reach the threshold here. Do not write a `ruleguard` rule or build a
   module plugin. Return to `%(TASKLESS_CLI)s agent route` and continue to
   step 3 of its legacy ladder, a Taskless rule.

6. **Report, and say who runs it.** Show the file you changed and the
   command that shows the linter firing, e.g. `golangci-lint run ./...`.
   `%(TASKLESS_CLI)s check` does NOT run golangci-lint.

## Important Notes

- Do not invent linter settings from memory: confirm each key against the
  linter's section of the configuration docs before writing it.
- A linter the installed build does not list is not available, however
  current the docs are. Upgrading golangci-lint is the user's decision.

## See Also

- `%(TASKLESS_CLI)s agent route`: continue down the legacy ladder when no bundled linter fits
- `%(TASKLESS_CLI)s agent create-sg-rule`: ast-grep parses Go, for the Taskless rule
