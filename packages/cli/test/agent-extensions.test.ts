import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildInvocation } from "../src/util/invocation";
import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();

async function runCli(
  args: string[]
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync("node", [binPath, ...args]);
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    const execError = error as {
      stdout: string;
      stderr: string;
      code: number;
    };
    return {
      stdout: execError.stdout ?? "",
      stderr: execError.stderr ?? "",
      exitCode: execError.code,
    };
  }
}

describe("taskless agent (no args)", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-agent-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("prints the human slug", async () => {
    const result = await runCli(["agent", `--dir=${cwd}`]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("For agents:");
    expect(result.stdout).toContain("For humans:");
  });

  it("points humans at this build's own invocation", async () => {
    // The hint goes through `applyCliInvocation`, so a nightly names itself
    // rather than sending the reader to the released package. A prod build
    // rewrites to the same string, which is why the sibling ast-grep rule
    // `no-unrouted-cli-invocation` is what actually guards the routing.
    const result = await runCli(["agent", `--dir=${cwd}`]);
    expect(result.stdout).toContain(`\`${buildInvocation()}\` (no args)`);
  });

  it("prints the topic table including all expected topics", async () => {
    const result = await runCli(["agent", `--dir=${cwd}`]);
    expect(result.stdout).toContain("Topics:");
    for (const topic of ["init", "info", "check", "auth", "rule"]) {
      expect(result.stdout).toContain(topic);
    }
  });

  it("mentions the --local flag", async () => {
    const result = await runCli(["agent", `--dir=${cwd}`]);
    expect(result.stdout).toContain("--local");
  });

  it("lists the routing recipe topics under Authoring recipes", async () => {
    const result = await runCli(["agent", `--dir=${cwd}`]);
    expect(result.stdout).toContain("Authoring recipes:");
    for (const topic of [
      "route",
      "create-legacy-rule",
      "create-sg-rule",
      "create-vale-rule",
      "create-runtime-rule",
      "create-remote-rule",
    ]) {
      expect(result.stdout).toContain(topic);
    }
  });

  it("no longer advertises the removed topic names", async () => {
    const result = await runCli(["agent", `--dir=${cwd}`]);
    // `static`/`existing`/`remote` were renamed and `engine-selection` was
    // merged into `route`. Listing a name that resolves to nothing is worse
    // than not listing it — the agent spends a fetch to learn it is gone.
    for (const removed of ["engine-selection", "  existing", "  static"]) {
      expect(result.stdout).not.toContain(removed);
    }
  });
});

describe("taskless agent <routing topic>", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-agent-routing-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it.each([
    "route",
    "create-legacy-rule",
    "create-sg-rule",
    "create-vale-rule",
    "create-runtime-rule",
    "create-remote-rule",
  ])("resolves the %s recipe without an unknown-topic error", async (topic) => {
    const result = await runCli(["agent", topic, `--dir=${cwd}`]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`# Topic: ${topic}`);
    expect(result.stdout).toContain("## Goal");
    expect(result.stderr).not.toContain("Unknown command");
  });

  it("serves every recipe under the fetch-time directive, and the update command too", async () => {
    // What `agent` serves IS a fetch, so line 2 says: resolved now, fetch
    // again next task, stale skill after an install. The recipe files do
    // not carry it (see prompts.test.ts); the renderer adds it here.
    for (const args of [["agent", "check"], ["agent", "init"], ["update"]]) {
      const result = await runCli([...args, `--dir=${cwd}`]);
      const lines = result.stdout.split("\n");
      expect(lines[0], args.join(" ")).toMatch(/^# Topic:/);
      expect(lines[1], args.join(" ")).toContain("do not reuse this copy");
      expect(lines[1], args.join(" ")).toMatch(/agent <topic>`/);
      expect(lines[1], args.join(" ")).toContain("stale");
      expect(lines[2], args.join(" ")).toBe("");
    }
  });

  // D9: a reader who arrived at the wrong recipe should find that out in the
  // first line, where recovery is a re-decision, rather than after authoring
  // the wrong artifact. Fixed shape across all five so it is recognisable.
  it.each([
    "create-legacy-rule",
    "create-sg-rule",
    "create-vale-rule",
    "create-runtime-rule",
    "create-remote-rule",
  ])("opens %s with the orientation banner", async (topic) => {
    const result = await runCli(["agent", topic, `--dir=${cwd}`]);
    expect(result.stdout).toContain("## You are here");
    expect(result.stdout).toContain(`This is \`${topic}\`.`);
    // Recipes name the CLI through `%(TASKLESS_CLI)s`, which renders as the
    // agent-fill marker here: this is a prod build spawned as `node dist/…`,
    // so nothing knows which launcher the reader has.
    expect(result.stdout).toContain("`<taskless-cli> agent route`");
  });

  it.each(["existing", "static", "remote", "engine-selection", "rule-create"])(
    "no longer resolves the removed topic %s",
    async (topic) => {
      const result = await runCli(["agent", topic, `--dir=${cwd}`]);
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain("Unknown command");
    }
  );
});

describe("taskless agent <topic>", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-agent-topic-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("returns the canonical recipe for a known topic", async () => {
    const result = await runCli([
      "agent",
      "create-remote-rule",
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("# Topic: create-remote-rule");
    expect(result.stdout).toContain("## Goal");
    expect(result.stdout).toContain("## Steps");
  });

  it("interpolates %(CLI_VERSION)s in the recipe header", async () => {
    const result = await runCli([
      "agent",
      "create-remote-rule",
      `--dir=${cwd}`,
    ]);
    // Should contain a version pattern, not the literal placeholder.
    // Guard against both the legacy mustache syntax and the current
    // sprintf-js named-arg syntax leaking through.
    expect(result.stdout).not.toContain("{{CLI_VERSION}}");
    expect(result.stdout).not.toContain("%(CLI_VERSION)s");
    expect(result.stdout).toMatch(/CLI v\d+\.\d+\.\d+/);
  });

  it("interpolates %(INPUT_SCHEMA)s for topics with a Zod input", async () => {
    // The schema is served on request (taskless/cli#672).
    const result = await runCli([
      "agent",
      "create-remote-rule",
      "--section=input-schema",
      `--dir=${cwd}`,
    ]);
    expect(result.stdout).not.toContain("{{INPUT_SCHEMA}}");
    expect(result.stdout).not.toContain("%(INPUT_SCHEMA)s");
    // Embedded schema includes the JSON Schema $schema URI
    expect(result.stdout).toContain('"$schema"');
    expect(result.stdout).toContain('"prompt"');
    expect(result.stdout).toContain('"successCases"');
  });

  it("serves the ci recipe with the launcher command and no placeholders", async () => {
    const result = await runCli(["agent", "ci", `--dir=${cwd}`]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain("%(");
    expect(result.stdout).not.toContain("<package-manager-dlx>");
    expect(result.stdout).toContain("node .taskless/bin/cli.mjs check");
  });

  it("exits 1 for an unknown topic", async () => {
    const result = await runCli(["agent", "totally-unknown", `--dir=${cwd}`]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("Unknown command");
  });

  it("points an unknown topic at `agent`, not the removed command", async () => {
    const result = await runCli(["agent", "totally-unknown", `--dir=${cwd}`]);
    // Through the launcher, not a bare `taskless` that may not be on PATH.
    expect(result.stderr).toMatch(
      /Run `(?:npx|pnpm dlx) @taskless\/cli@\d[^\s`]* agent` for available/
    );
  });

  // A topic is one token. The old resolver joined positionals, so
  // `rule create` and `create rule` both reached `rule-create.md` — which
  // invited an agent to paraphrase a topic name and still get a hit. Extra
  // positionals are now an error rather than something to guess at.
  it("rejects a multi-token topic instead of joining the positionals", async () => {
    const result = await runCli(["agent", "rule", "create", `--dir=${cwd}`]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).not.toContain("# Topic:");
    expect(result.stderr).toContain("Too many arguments");
    expect(result.stderr).toContain("A topic is a single token");
  });
});

describe("taskless agent --local (variant lookup)", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-agent-anon-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it.each(["--local", "--anonymous"])(
    "returns the .anonymous variant when one exists (improve-rule, %s)",
    async (flag) => {
      const result = await runCli([
        "agent",
        "improve-rule",
        flag,
        `--dir=${cwd}`,
      ]);
      expect(result.exitCode).toBe(0);
      // The local-mode recipe declares "(local mode)" in its header
      expect(result.stdout).toContain("(local mode)");
    }
  );

  it("falls back to the canonical recipe when no variant exists (check)", async () => {
    const canonical = await runCli(["agent", "check", `--dir=${cwd}`]);
    const anonymous = await runCli([
      "agent",
      "check",
      "--local",
      `--dir=${cwd}`,
    ]);
    expect(anonymous.exitCode).toBe(0);
    // Same body — falls back to check.md since no check.anonymous.md
    expect(anonymous.stdout).toBe(canonical.stdout);
  });

  // `rule-create.anonymous.md` used to be the local-only variant of the
  // service recipe, which duplicated `static.md` outright. `create-sg-rule`
  // now *is* that path, so an `--anonymous` variant of the remote recipe would
  // be "the local version of the remote one" — the contradiction `route`
  // resolves. It falls back to the canonical text instead.
  it("has no anonymous variant of the service recipe", async () => {
    const canonical = await runCli([
      "agent",
      "create-remote-rule",
      `--dir=${cwd}`,
    ]);
    const anonymous = await runCli([
      "agent",
      "create-remote-rule",
      "--local",
      `--dir=${cwd}`,
    ]);
    expect(anonymous.exitCode).toBe(0);
    expect(anonymous.stdout).toBe(canonical.stdout);
    expect(anonymous.stdout).not.toContain("(local mode)");
  });

  it("returns the canonical recipe when --local is omitted", async () => {
    const result = await runCli(["agent", "improve-rule", `--dir=${cwd}`]);
    expect(result.stdout).toContain("# Topic: improve-rule");
    expect(result.stdout).not.toContain("(local mode)");
  });
});

describe("bare taskless (non-TTY) routes to the agent index", () => {
  it("prints the non-interactive preamble + topic index", async () => {
    // execFile gives no TTY, which triggers the routing. No flags so
    // citty doesn't try to forward them to the agent subcommand.
    const result = await runCli([]);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("non-interactive context detected");
    expect(result.stdout).toContain("Topics:");
  });
});

// D1: `engine-selection` was merged into `route`, so the engine reasoning it
// carried has to still be reachable — from one fetch instead of two. These are
// the assertions that used to guard the standalone topic, re-pointed at the
// recipe that now owns them.
describe("taskless agent route (absorbed engine reasoning)", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-agent-route-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("puts the evidence before the destination", async () => {
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("before you name a destination");
  });

  it("carries the boundary cases", async () => {
    // On request since taskless/cli#672; step 4 names the section.
    const result = await runCli([
      "agent",
      "route",
      "--section=engine-boundaries",
      `--dir=${cwd}`,
    ]);
    // Each is a wrong answer someone actually reaches for.
    expect(result.stdout).toContain("Prose about code is still prose");
    expect(result.stdout).toContain("one document at a time");
    expect(result.stdout).toContain("Trust tier is not a destination");
  });

  it("states the ambiguity default as a property, not as `sg`", async () => {
    const result = await runCli([
      "agent",
      "route",
      "--section=important-notes",
      `--dir=${cwd}`,
    ]);
    // "choose an engine whose availability you can assert" stays correct on an
    // unsupported arch and server-side alike; naming `sg` outright would be
    // false on the host where `sg` is the missing one.
    expect(result.stdout).toContain("whose availability you can");
    expect(result.stdout).toContain("There is no fixed fallback");
  });

  it("weighs the concrete form above the wording of the request", async () => {
    const result = await runCli([
      "agent",
      "route",
      "--section=important-notes",
      `--dir=${cwd}`,
    ]);
    expect(result.stdout).toContain("outranks how the request was");
  });

  it("names all five destinations", async () => {
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    for (const destination of [
      "create-legacy-rule",
      "create-sg-rule",
      "create-vale-rule",
      "create-runtime-rule",
      "create-remote-rule",
    ]) {
      expect(result.stdout).toContain(destination);
    }
  });

  it("splits the runtime destination on login state", async () => {
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    // D7: reading login state early is what makes the destination set correct.
    expect(result.stdout).toContain("info --json");
    expect(result.stdout).toContain("logged out");
  });

  it("sends the reader to a command rather than a category", async () => {
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    expect(result.stdout).toMatch(/agent create-vale-rule/);
  });

  it("follows the recipe header and section convention", async () => {
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    expect(result.stdout).toContain("# Topic: route");
    for (const section of ["## Goal", "## Preconditions", "## Steps"]) {
      expect(result.stdout).toContain(section);
    }
    // See Also is served on request (taskless/cli#672).
    expect(result.stdout).toContain("- `see-also`");
  });

  it("sends the reader to the engine reach before the decision", async () => {
    // The reach lists decide the destination and were what truncation lost,
    // so the steps name each section to print (taskless/cli#672).
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    for (const section of ["ast-grep-reach", "vale-reach", "legacy-linters"]) {
      expect(result.stdout).toContain(`section \`${section}\``);
    }
  });
});

/**
 * The two guards for #179. `route` omitting the destination is the good path;
 * the recipe's own check is what holds when an agent reaches it directly, from
 * a cached plan, or from routing guidance older than the constraint. Neither
 * is sufficient alone: the first is advisory, the second is late.
 */
describe("the GitHub-owner constraint is guarded twice", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-ghguard-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("route reads ghOwner from the info call it already makes", async () => {
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("ghOwner");
    // Read from the payload, not re-derived, so the offer matches what the
    // CLI enforces.
    expect(result.stdout).toContain("rather than running `git` yourself");
  });

  it("route drops remote generation when there is no owner", async () => {
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    expect(result.stdout).toContain("Drop remote generation");
    expect(result.stdout).toContain("[unknown]");
  });

  it("route says the omission is not fixable by logging in", async () => {
    // The failure most likely to be misread as an auth problem. An agent that
    // sends the user to `auth login` wastes a turn and lands back here.
    const result = await runCli(["agent", "route", `--dir=${cwd}`]);
    expect(result.stdout).toContain("not fixed by `auth login`");
  });

  it("the remote recipe guards the constraint itself", async () => {
    const result = await runCli([
      "agent",
      "create-remote-rule",
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Check the GitHub owner first");
    expect(result.stdout).toContain("ghOwner");
    // Stop before the expensive part, not after it.
    expect(result.stdout).toContain("stop here");
  });

  it("the remote recipe does not send the user to auth login for it", async () => {
    const result = await runCli([
      "agent",
      "create-remote-rule",
      `--dir=${cwd}`,
    ]);
    expect(result.stdout).toContain("`auth login` does not fix it");
  });

  // `rule improve` goes through the same service path and raises the same
  // three codes, so its recipe carries the same contract. The first version of
  // this change updated only `create-remote-rule`, and nothing caught it: the
  // test above names one recipe, so it could not.
  it.each(["create-remote-rule", "improve-rule"])(
    "%s documents every code the populations raise",
    async (topic) => {
      // `--full`: the Errors table may be served on request (taskless/cli#672).
      const result = await runCli(["agent", topic, "--full", `--dir=${cwd}`]);
      expect(result.exitCode).toBe(0);
      for (const code of [
        "NOT_A_GIT_REPOSITORY",
        "NO_ORIGIN_REMOTE",
        "UNSUPPORTED_REMOTE_HOST",
        // Retained for compatibility, so it must stay documented too.
        "NO_GITHUB_REMOTE",
      ]) {
        expect(result.stdout).toContain(code);
      }
    }
  );

  it.each(["create-remote-rule", "improve-rule"])(
    "%s says auth login does not fix a missing owner",
    async (topic) => {
      const result = await runCli(["agent", topic, `--dir=${cwd}`]);
      expect(result.stdout).toMatch(/`auth login` (does not|cannot) fix/);
    }
  );
});

/**
 * The two shapes that verify clean and report nothing forever. Both cost real
 * time to diagnose while building the matching-semantics differential, and
 * neither was written down anywhere.
 */
describe("create-sg-rule warns about silently inert relational rules", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-sg-inert-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("says a sibling relation needs stopBy to cross punctuation", async () => {
    const result = await runCli([
      "agent",
      "create-sg-rule",
      "--section=relational-quirks",
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("stopBy: end` to cross punctuation");
    // The reason, not just the fix: the separator is a node too.
    expect(result.stdout).toContain("the separators are nodes too");
  });

  it("says a not over the binding subtree excludes everything", async () => {
    const result = await runCli([
      "agent",
      "create-sg-rule",
      "--section=relational-quirks",
      `--dir=${cwd}`,
    ]);
    expect(result.stdout).toContain("excludes everything");
    expect(result.stdout).toContain("its own descendant");
  });

  it("frames both as reporting nothing rather than erroring", async () => {
    // The dangerous property: zero findings is what a clean codebase looks
    // like, so neither failure announces itself.
    const result = await runCli([
      "agent",
      "create-sg-rule",
      "--section=quirks",
      `--dir=${cwd}`,
    ]);
    expect(result.stdout).toContain("reads exactly like a clean codebase");
  });
});

/**
 * Two TypeScript grammar traps hit during an onboarding run (#485). The
 * vendor contract pins the binary's behavior; this pins that the recipe
 * says it, with the workaround.
 */
describe("create-sg-rule names the tree-sitter traps under Quirks", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-sg-quirks-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("says a keyword is not a kind, and where to read real kinds", async () => {
    const result = await runCli([
      "agent",
      "create-sg-rule",
      "--section=pattern-quirks",
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("### A keyword is not a valid `kind`");
    expect(result.stdout).toMatch(/read kinds off `.+ ast <file>`/);
    // An agent told to use `--debug-query` goes hunting for a binary (#673).
    expect(result.stdout).not.toContain("--debug-query");
  });

  it("says an awaited generic call hides its callee", async () => {
    const result = await runCli([
      "agent",
      "create-sg-rule",
      "--section=pattern-quirks",
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      "### An awaited generic call hides its callee"
    );
    expect(result.stdout).toContain("kind: await_expression");
  });
});

describe("taskless agent --tool (variant lookup)", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-agent-tool-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it.each([
    "ruff",
    "eslint",
    "biome",
    "oxlint",
    "pylint",
    "flake8",
    "golangci-lint",
  ])("serves the %s variant of create-legacy-rule", async (tool) => {
    const result = await runCli([
      "agent",
      "create-legacy-rule",
      `--tool=${tool}`,
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`# Topic: create-legacy-rule (${tool})`);
  });

  it("takes the value as a separate argument, not as a second topic", async () => {
    const result = await runCli([
      "agent",
      "create-legacy-rule",
      "--tool=ruff",
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("# Topic: create-legacy-rule (ruff)");
  });

  it("falls back to the generic recipe for a tool with no variant", async () => {
    const generic = await runCli([
      "agent",
      "create-legacy-rule",
      `--dir=${cwd}`,
    ]);
    const rubocop = await runCli([
      "agent",
      "create-legacy-rule",
      "--tool=rubocop",
      `--dir=${cwd}`,
    ]);
    expect(rubocop.exitCode).toBe(0);
    expect(rubocop.stdout).toBe(generic.stdout);
  });

  it.each([
    ["vale", "agent create-vale-rule"],
    ["ast-grep", "agent create-sg-rule"],
    ["prettier", "agent route"],
    ["black", "agent route"],
    ["anonymous", "--local"],
  ])("refuses --tool=%s and names what to use", async (tool, instead) => {
    const result = await runCli([
      "agent",
      "create-legacy-rule",
      `--tool=${tool}`,
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(instead);
    expect(result.stdout).toBe("");
  });

  it("refuses only on a topic that has tool variants", async () => {
    const plain = await runCli(["agent", "route", `--dir=${cwd}`]);
    const vale = await runCli([
      "agent",
      "route",
      "--tool=vale",
      `--dir=${cwd}`,
    ]);
    expect(vale.exitCode).toBe(0);
    expect(vale.stdout).toBe(plain.stdout);
  });

  it("reports an unknown topic as unknown, not as a refused tool", async () => {
    const result = await runCli([
      "agent",
      "no-such-topic",
      "--tool=vale",
      `--dir=${cwd}`,
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("Unknown command: no-such-topic");
    expect(result.stderr).not.toContain("has no legacy recipe");
  });
});
