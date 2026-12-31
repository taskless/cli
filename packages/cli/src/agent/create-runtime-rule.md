# Topic: create-runtime-rule     (CLI v%(CLI_VERSION)s / topic v12)

<!-- include: commandRule -->

## You are here
This is `create-runtime-rule`. It helps you write a runtime rule: a
check that runs your own code, because answering it needs more than one
file, the repository graph, git metadata, build output, a resolved
config chain.
If that is not the kind of check you need, re-run `%(TASKLESS_CLI)s agent route`
and follow its decision rather than adapting this recipe.

You are reading this recipe rather than `create-remote-rule` because the
user is **not logged in**. That is the whole difference, and this recipe
explains it once.

## Goal
Explain what a runtime rule is, why this tier is gated when the static
tiers are not, and what the user has to do before one can run.

## Preconditions
- `.taskless/` directory exists.
- The user is **not** logged in. If `%(TASKLESS_CLI)s info --json` reports
  `loggedIn: true`, you are in the wrong recipe, re-run
  `%(TASKLESS_CLI)s agent route`.

## What a runtime rule is

A rule directory under `.taskless/rules/runtime/<name>/` holding two
kinds of file:

| Path             | Role                                                                      |
|------------------|---------------------------------------------------------------------------|
| `captures/*.yml` | ast-grep capture rules that narrow which files the check looks at         |
| `check.ts`       | a module whose default export receives those matches and returns findings |
| `tests/`         | fixtures, one directory per case under `pass/` and `fail/`                |

A case directory is the `root` the harness hands the check, with every
`match.file` relative to it. That matters more here than for any other
engine: a runtime rule exists because its evidence spans more than one
file, so `pass/declared/src/config.ts` alongside `pass/declared/.env` is
the ordinary shape, not the exotic one.

`validate` fails a runtime rule with no capture rule in `captures/`,
because `check.ts` would then never be invoked.

The capture rules do the cheap work, if nothing matches, `check.ts` is
never invoked. `check.ts` does the part no static engine can: hold two
files at once, read git, resolve an alias, look outside the repository.

That is also exactly why it is gated.

<!-- on-demand -->
## Why this tier is gated

**Because it executes code, not because of what it can express.**

`sg` and `vale` rules are inert data. Whatever is in them, the worst a
malicious rule achieves is a wrong finding, `%(TASKLESS_CLI)s check` runs them
with no login, no network, and nothing to verify, because there is
nothing to verify.

A runtime rule's `check.ts` is a program that runs on the developer's
machine with the developer's permissions. A rule file that arrives in a
pull request is code that arrives in a pull request. So `check`:

1. **Copies** the rules aside and **signs** every file of each rule
   (`check.ts` and every capture), a signature over the exact bytes it
   will run.
2. **Reconciles** those signatures with the Taskless service, which
   says whether each rule is exactly what it issued.
3. **Runs only what came back verified, from that copy.** Anything else
   is reported as skipped, with the reason.

Reconciliation is what makes the signature mean something: it is the
service saying "this rule, these exact bytes, for this repository."
Without a login there is nobody to ask, so there is no answer, so
nothing runs.

This is a property of executing code. It says nothing about whether a
runtime rule is more or less capable, and it is not a quality tier:
`sg` and `vale` rules are not less trusted, they are unexecuted.

## What happens today, logged out

Nothing breaks. `%(TASKLESS_CLI)s check` still runs every static rule; each
runtime rule it finds is listed as skipped with the reason
`not authenticated, runtime rules were not verified and did not run`.

So a runtime rule you write now is inert until the user logs in. Say
that plainly rather than letting them discover it from a silent check.

<!-- on-demand -->
## Testing a rule you wrote yourself needs the flag

`%(TASKLESS_CLI)s verify` runs a runtime rule's fixtures by executing its
`check.ts` against each case directory. The flag is the whole gate, for
every rule, always:

```
%(TASKLESS_CLI)s verify .taskless/rules/runtime/<name> --dangerously-run-scripts
```

**`verify` does not talk to the rule service at all**, and there is no
blessed-signature path that runs fixtures without the flag. That makes
it stricter than `check`, which will execute a blessed rule with no flag
because it runs rules as a side effect of scanning a repository. `verify`
runs them because you asked it to, so the verb is the consent and the
flag is the confirmation; nothing is asked of a server in between.

**A locally authored rule has no signature and never will**, so this was
never going to be avoidable for a rule you wrote. Blessing is recording:
a signature is blessed because a reconcile reported it and the service
recorded it, and nothing recorded a rule that has not left the working
tree. Do not send anyone to `auth login` over this. It changes nothing
here, and the message does not mention it.

The friction is the correct friction. `sg` and `vale` authors do not
face it because their rules are unexecuted. A delivered rule and one you
wrote a minute ago are indistinguishable on disk, so an exemption for
"my own rule" would be an exemption for any rule, and the warning the
flag prints is accurate in both cases.

Without the flag `verify` prints `○` for the rule, says the fixtures did
not run, names the flag, and exits 0. That is neither a pass nor a
failure, and it is deliberately not a failure: nothing the holder of an
unblessed rule can do would make a failure green.

   <!-- include: fixtureLayout -->

   <!-- include: caseSources -->

Both buckets have to be populated for the rule to pass, and every case
has to match at least one capture. A case the captures do not match
never reaches `check.ts`, and is reported as a defect in the case rather
than in the rule, in `pass/` as well as `fail/`: such a case proves the
capture did not match, which is a fact about the fixture.

<!-- on-demand -->
## Capture quirks

A capture is an ast-grep rule, so the quirks of `create-sg-rule` apply
to it as well. Print them with
`%(TASKLESS_CLI)s agent create-sg-rule --section=quirks` and
`%(TASKLESS_CLI)s agent create-sg-rule --section=pattern-quirks`. Four of them catch
captures most often. Each was measured against the ast-grep this CLI
ships (v%(AST_GREP_VERSION)s). The first two decide what a capture
matches; the last two decide where a match says it is.

- **`Tsx` and `TypeScript` are two parsers, not aliases.** A capture
  that declares `TypeScript` does not read `.tsx` files at all, so over
  a `.tsx` tree it matches nothing and `check.ts` is never invoked. A
  rule that must cover both extensions needs two captures, one per
  parser. Give them different `id`s, since ast-grep attributes a match
  by id, and the same `metadata.taskless.name`, so `check.ts` still
  branches on one name.
- **A `$$$` next to a comma does not mean "zero or more".** The comma
  is itself a node the call has to have, so `foo($VAR, $$$)` never
  matches the one-argument `foo("x")`. List both shapes:
  ```yaml
  rule:
    any:
      - pattern: foo($VAR)
      - pattern: foo($VAR, $$$)
  ```
- **A match on a chained call starts at the head of the chain.** Over
  `items` on one line and `.map(fn)` two lines below, `$OBJ.map($FN)`
  reports the line and column `items` is on, and `match.text` is the
  whole chain. To point a finding at the call itself, `check.ts` adds
  the line breaks in `match.text` before `.map` to `match.line`.
- **A `jsx_text` match starts at the end of the opening tag.** Text on
  its own line below `<p>` reports the `<p>` line, and `match.text`
  begins with that line break and the indentation. A capture on
  `kind: jsx_text` has no metavariable, so `check.ts` reads
  `match.text`: trim it before comparing, and add its leading line
  breaks to `match.line` to point at the text.

## Steps

1. **Tell the user what their rule needs, and why it is gated.** Name
   the evidence, "this has to compare two files", "this reads git
   history", and then the consequence: it has to run code, so it needs
   an account. Do not present this as a limitation of the rule.
   [Why this tier is gated](#why-this-tier-is-gated) has the detail.

2. **Point them at login.** Obtaining access is `auth`'s job, and this
   recipe deliberately does not restate it:

   ```
   %(TASKLESS_CLI)s agent auth
   ```

   Follow that recipe with the user. If they do not want an account,
   stop here, say the rule cannot run without one, and offer to
   reconsider whether a narrower version of the request could be
   answered by a static rule instead. That is a new routing decision,
   not a fallback you take on their behalf.

3. **Once they are logged in, re-route.** Run
   `%(TASKLESS_CLI)s info --json` to confirm `loggedIn: true`, then
   re-run `%(TASKLESS_CLI)s agent route` with the original request. The
   destination changes now that the gate is open.

## Important Notes

- `--dangerously-run-scripts` makes `check` and `verify` execute runtime
  rules without server verification. It exists for local iteration on a
  rule you wrote yourself and just read, which includes running its
  fixtures. On `verify` it is the only mechanism there is. It is not a way
  to ship a rule to a team, and suggesting it to work around a login
  turns a deliberate gate into an unreviewed code-execution path on
  someone else's machine.
- An exception is a comment in the code, not a branch in `check.ts`:
  `// taskless-ignore: <id>` above the line a finding names, in the file
  it names. A finding with no `line` needs `taskless-ignore-file: <id>`.
- Do not author a `check.ts` and leave it in the repository unmentioned.
  A skipped runtime rule reports nothing, which reads exactly like a
  passing one.
- If the user writes a runtime rule now anyway, read
  [Capture quirks](#capture-quirks) and
  [Testing a rule you wrote yourself needs the flag](#testing-a-rule-you-wrote-yourself-needs-the-flag)
  first.

<!-- on-demand -->
## See Also

- `%(TASKLESS_CLI)s agent auth`: log in, log out, check status
- `%(TASKLESS_CLI)s agent route`: re-decide once the login state changes
- `%(TASKLESS_CLI)s agent check`: see which rules ran and which were skipped
