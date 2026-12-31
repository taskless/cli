import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findValeBinary } from "../src/rules/vale/binary";
import { cliRejectionToResult } from "./support/spawn-cli";
import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();

const withVale = findValeBinary().path === undefined ? describe.skip : describe;

let cwd: string;

async function runCli(args: string[]) {
  try {
    const { stdout, stderr } = await execFileAsync("node", [binPath, ...args]);
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    // Throws when the CLI never ran, rather than reporting a spawn failure as
    // a non-zero exit with empty stdout. See ./support/spawn-cli.ts.
    return cliRejectionToResult(error, [binPath, ...args]);
  }
}

interface Report {
  ok: boolean;
  rules: {
    engine: string;
    ruleId: string;
    status?: "passed" | "failed" | "not-run" | "refused";
    ok: boolean;
    errors: string[];
    violations: { constraintId: string; message: string }[];
    notices: string[];
    cases: {
      name: string;
      expected: "pass" | "fail";
      ok: boolean;
      message?: string;
      files?: { path: string; content: string }[];
    }[];
  }[];
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), "tskl-verify-cmd-"));
  await runCli(["init", `--dir=${cwd}`]);
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

async function valeRule(
  id: string,
  options: { config?: string; style?: string; fixtures?: boolean } = {}
): Promise<string> {
  const directory = join(cwd, ".taskless", "rules", "vale", id);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, `${id}.yml`),
    options.style ??
      `extends: existence\nmessage: "Avoid %s"\nlevel: warning\ntokens:\n  - simply\n`
  );
  if (options.config !== undefined) {
    await writeFile(join(directory, ".vale.ini"), options.config);
  }
  if (options.fixtures ?? false) {
    await mkdir(join(directory, "tests", "pass", "plain"), { recursive: true });
    await mkdir(join(directory, "tests", "fail", "simply"), {
      recursive: true,
    });
    await writeFile(
      join(directory, "tests", "fail", "simply", "bad.md"),
      "You simply do it.\n"
    );
    await writeFile(
      join(directory, "tests", "pass", "plain", "ok.md"),
      "You do it.\n"
    );
  }
  return directory;
}

/** One sg rule, written whole, with its `id:` under the caller's control. */
async function sgRule(directoryName: string, declaredId: string) {
  const directory = join(cwd, ".taskless", "rules", "sg", directoryName);
  await mkdir(join(directory, "tests", "pass", "plain"), { recursive: true });
  await mkdir(join(directory, "tests", "fail", "eval-call"), {
    recursive: true,
  });
  await writeFile(
    join(directory, `${directoryName}.yml`),
    `id: ${declaredId}\nlanguage: TypeScript\nseverity: error\n` +
      `message: no eval\nrule:\n  pattern: eval($ARG)\n`
  );
  await writeFile(
    join(directory, "tests", "pass", "plain", "sample.ts"),
    "const a = 1;\n"
  );
  await writeFile(
    join(directory, "tests", "fail", "eval-call", "sample.ts"),
    "eval(x);\n"
  );
}

/** The notices `validate` puts on a valid sg rule whose text fields are `text`. */
async function sgNotices(text: string): Promise<string[] | undefined> {
  await sgRule("no-eval", "no-eval");
  await writeFile(
    join(cwd, ".taskless", "rules", "sg", "no-eval", "no-eval.yml"),
    `id: no-eval\nlanguage: TypeScript\nseverity: error\n${text}` +
      `rule:\n  pattern: eval($ARG)\n`
  );
  const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
  expect(result.exitCode).toBe(0);
  const rule = (JSON.parse(result.stdout) as Report).rules[0];
  expect(rule?.ok).toBe(true);
  return rule?.notices;
}

const SCOPED = `[*.md]\ntskl) rule = no-simply\nno-simply.no-simply = YES\n`;

describe("validate addresses rules by path", () => {
  it("resolves the engine from the path, not the file", async () => {
    await valeRule("no-simply", { config: SCOPED });
    const result = await runCli([
      "validate",
      ".taskless/rules/vale/no-simply",
      `--dir=${cwd}`,
      "--json",
    ]);
    const report = JSON.parse(result.stdout) as Report;
    expect(report.rules[0]?.engine).toBe("vale");
  });

  // The same id under two engines was the reason the id-addressed command
  // needed an ambiguity error at all. A path has no such case.
  it("keeps two engines' rules of the same id apart", async () => {
    await valeRule("shared", {
      config: SCOPED.replaceAll("no-simply", "shared"),
    });
    const sg = join(cwd, ".taskless", "rules", "sg", "shared");
    await mkdir(sg, { recursive: true });
    await writeFile(
      join(sg, "shared.yml"),
      "id: shared\nlanguage: TypeScript\nseverity: error\nmessage: x\nrule:\n  pattern: eval($A)\n"
    );

    const valeResult = await runCli([
      "validate",
      ".taskless/rules/vale/shared",
      `--dir=${cwd}`,
      "--json",
    ]);
    const vale = JSON.parse(valeResult.stdout) as Report;
    expect(vale.rules).toHaveLength(1);
    expect(vale.rules[0]?.engine).toBe("vale");

    const bothResult = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    const both = JSON.parse(bothResult.stdout) as Report;
    expect(both.rules.map((rule) => rule.engine).toSorted()).toEqual([
      "sg",
      "vale",
    ]);
  });

  it("rejects a path outside the rules tree by name", async () => {
    const result = await runCli(["validate", "src", `--dir=${cwd}`]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("not inside .taskless/rules/");
  });

  // A fresh install has no rules. Failing here would make `validate` unusable in
  // CI until someone writes the first one.
  it("succeeds with no rules present", async () => {
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(0);
    expect((JSON.parse(result.stdout) as Report).rules).toEqual([]);
  });
});

describe("validate checks components without requiring tests", () => {
  it("passes a rule that has no fixtures yet", async () => {
    await valeRule("no-simply", { config: SCOPED });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(0);
  });

  // A Vale rule with no config declares no scope: it validates, runs, and
  // reports nothing. That is the silent disable the layout exists to prevent.
  it("fails a Vale rule that nothing scopes", async () => {
    await valeRule("no-simply");
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const report = JSON.parse(result.stdout) as Report;
    expect(report.rules[0]?.errors.join(" ")).toContain("never run");
  });

  it("fails a Vale rule whose config never enables it", async () => {
    await valeRule("no-simply", {
      config: "[*.md]\ntskl) rule = no-simply\n",
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    expect(rule?.errors.join(" ")).toContain("present but off");
    expect(rule?.violations.map((violation) => violation.constraintId)).toEqual(
      ["vale-config-enabled-somewhere"]
    );
  });

  // The config schema, through the real CLI. `vale-config-schema.test.ts`
  // holds every rejection and advisory to its fixture; this says the schema is
  // wired into `validate`, and that a rejection reaches `--json` attributed to
  // its constraint, the way an sg rejection already does.
  it("attributes a foreign key in a Vale config to its constraint", async () => {
    await valeRule("no-simply", {
      config: `${SCOPED}no-hedging.no-hedging = NO\n`,
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    expect(rule?.violations).toHaveLength(1);
    expect(rule?.violations[0]?.constraintId).toBe("vale-config-own-key-only");
    expect(rule?.violations[0]?.message).toMatch(
      /line 4: matcher \[\*\.md\] assigns "no-hedging\.no-hedging", which names another rule/
    );
    // Repeated verbatim in `errors`, so a consumer reading only that sees it.
    expect(rule?.errors).toContain(rule?.violations[0]?.message);
  });

  it("accepts a Vale config with a repeated key, and says so on notices", async () => {
    // The repeat is in a matcher that ends NO, but [docs/**] before it keeps
    // the rule enabled somewhere, so the config is accepted with a notice.
    await valeRule("no-simply", {
      config:
        "[docs/**]\ntskl) rule = no-simply\nno-simply.no-simply = YES\n\n" +
        `${SCOPED}no-simply.no-simply = NO\n`,
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    expect(rule?.ok).toBe(true);
    expect(rule?.violations).toEqual([]);
    expect(rule?.notices).toEqual([
      expect.stringMatching(/assigns no-simply\.no-simply again/),
    ]);
  });

  // Vale reads a grammar from its StylesPath before the pinned grammars, and
  // the rules tree is every assembled config's StylesPath. Presence is what is
  // refused, so an empty directory fails exactly as a populated one does.
  it.each([
    ["holds a grammar", true],
    ["is empty", false],
  ])(
    "refuses every Vale rule when the rules tree's config/grammars %s",
    async (_label, populated) => {
      await valeRule("no-simply", { config: SCOPED });
      const grammars = join(
        cwd,
        ".taskless",
        "rules",
        "vale",
        "config",
        "grammars"
      );
      await mkdir(grammars, { recursive: true });
      if (populated) await writeFile(join(grammars, "go.wasm"), "\0asm");
      const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
      expect(result.exitCode).not.toBe(0);
      const rule = (JSON.parse(result.stdout) as Report).rules.find(
        (entry) => entry.ruleId === "no-simply"
      );
      expect(rule?.ok).toBe(false);
      expect(
        rule?.violations.map((violation) => violation.constraintId)
      ).toEqual(["vale-tree-no-grammars"]);
      expect(rule?.violations[0]?.message).toContain(
        ".taskless/rules/vale/config/grammars exists. Vale would read any grammar placed there"
      );
    }
  );

  // With no Vale rule left, `check` still refuses a stale grammar directory,
  // so `validate` must fail too rather than pass a tree `check` rejects. It
  // does through `config/` itself, which is listed like any rule directory.
  it("refuses a grammar directory when no Vale rule is left", async () => {
    await mkdir(join(cwd, ".taskless", "rules", "vale", "config", "grammars"), {
      recursive: true,
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const violations = (JSON.parse(result.stdout) as Report).rules.flatMap(
      (rule) => rule.violations.map((violation) => violation.constraintId)
    );
    expect(violations).toContain("vale-tree-no-grammars");
  });

  // The style schema's own advisory, through the real CLI.
  // `vale-schema-contract.test.ts` holds the advisory to its rule; this says
  // it reaches `notices` on `validate` output and `--json`, beside whatever the
  // config layer had to say, and that a one-entry list draws nothing.
  it("accepts a Vale rule whose raw has two entries, and says so on notices", async () => {
    await valeRule("no-twist", {
      config: "[*.md]\ntskl) rule = no-twist\nno-twist.no-twist = YES\n",
      style:
        'extends: existence\nmessage: "Avoid the twist"\nlevel: warning\nraw:\n' +
        '  - "\\\\bstops being\\\\b"\n  - "\\\\band becomes\\\\b"\n',
    });
    const json = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(json.exitCode).toBe(0);
    const rule = (JSON.parse(json.stdout) as Report).rules[0];
    expect(rule?.ok).toBe(true);
    expect(rule?.errors).toEqual([]);
    expect(rule?.notices).toEqual([
      "no-twist: raw has 2 entries; Vale joins them into one pattern with no separator, so the second never matches on its own. Write one entry with (a|b) unless the join is intended.",
    ]);

    const text = await runCli(["validate", `--dir=${cwd}`]);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain("notice: no-twist: raw has 2 entries");
  });

  it("says nothing about a one-entry raw list", async () => {
    await valeRule("no-twist", {
      config: "[*.md]\ntskl) rule = no-twist\nno-twist.no-twist = YES\n",
      style:
        'extends: existence\nmessage: "Avoid the twist"\nlevel: warning\nraw:\n' +
        '  - "(\\\\bstops being\\\\b|\\\\band becomes\\\\b)"\n',
    });
    const json = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(json.exitCode).toBe(0);
    const rule = (JSON.parse(json.stdout) as Report).rules[0];
    expect(rule?.ok).toBe(true);
    expect(rule?.notices).toEqual([]);

    const text = await runCli(["validate", `--dir=${cwd}`]);
    expect(text.stdout).not.toContain("notice:");
  });

  it("carries a raw advisory and a config advisory as two notices", async () => {
    await valeRule("no-twist", {
      config:
        "[docs/**]\ntskl) rule = no-twist\nno-twist.no-twist = YES\n\n" +
        "[*.md]\ntskl) rule = no-twist\nno-twist.no-twist = YES\nno-twist.no-twist = NO\n",
      style:
        'extends: existence\nmessage: "Avoid the twist"\nlevel: warning\nraw:\n' +
        "  - a\n  - b\n",
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    // Two elements, not one string a consumer has to split on a separator
    // nothing published. `--json` is the shape an agent reads, so the split
    // has to have happened before it gets there.
    expect(rule?.notices).toEqual([
      expect.stringContaining("raw has 2 entries"),
      expect.stringContaining("assigns no-twist.no-twist again"),
    ]);
    for (const notice of rule?.notices ?? []) {
      expect(notice).not.toContain("\n");
    }

    // Text mode prefixes every line, so the second advisory is labelled too
    // rather than trailing the first as an unindented stray.
    const text = await runCli(["validate", `--dir=${cwd}`]);
    const noticeLines = text.stdout
      .split("\n")
      .filter((line) => line.startsWith("    notice: "));
    expect(noticeLines).toEqual([
      expect.stringContaining("notice: no-twist: raw has 2 entries"),
      expect.stringContaining("notice: no-twist/.vale.ini"),
    ]);
    expect(noticeLines[1]).toContain("assigns no-twist.no-twist again");
  });

  // YAML starts a comment at ` #`, so an unquoted value keeps only what comes
  // before it. Legal, so never a failure; silent, so always said.
  describe("text YAML drops from an unquoted value as a comment", () => {
    it("notices an sg message cut short, naming what was kept", async () => {
      expect(
        await sgNotices("message: Do not add #private fields here\n")
      ).toEqual([
        'message: is cut short at an unquoted ` #`, which starts a YAML comment. Only "Do not add" is kept, and "#private fields here" is dropped. Quote the whole value to keep it.',
      ]);
      const text = await runCli(["validate", `--dir=${cwd}`]);
      expect(text.exitCode).toBe(0);
      expect(text.stdout).toContain("notice: message: is cut short");
    });

    it("notices an sg note, apart from the message", async () => {
      expect(
        await sgNotices("message: No eval # one\nnote: Use\n  JSON # two\n")
      ).toEqual([
        expect.stringContaining('Only "No eval" is kept'),
        expect.stringContaining('Only "Use JSON" is kept'),
      ]);
    });

    it.each([
      ["a double-quoted value", 'message: "Do not add #private fields"\n'],
      ["a comment after a quoted value", "message: 'No eval' # why\n"],
      ["a block scalar", "message: No eval\nnote: | # why\n  Use #private\n"],
      ["a # with no space before it", "message: Avoid C#here\n"],
      ["a comment on the next line", "message: No eval\n# why\n"],
    ])("says nothing about %s", async (_name, text) => {
      expect(await sgNotices(text)).toEqual([]);
    });

    it("notices a Vale message and description", async () => {
      await valeRule("no-simply", {
        config: SCOPED,
        style:
          "extends: existence\nmessage: Avoid #hashtags\n" +
          "description: See #style\nlevel: warning\ntokens:\n  - simply\n",
      });
      const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
      expect(result.exitCode).toBe(0);
      expect((JSON.parse(result.stdout) as Report).rules[0]?.notices).toEqual([
        expect.stringContaining('Only "Avoid" is kept'),
        expect.stringContaining('Only "See" is kept'),
      ]);
    });

    // `verify` runs `validate` first, so what it said is on that answer too.
    it("carries the notice on verify, for both engines", async () => {
      await sgNotices("message: Do not add #private fields here\n");
      await valeRule("no-simply", {
        config: `${SCOPED}no-simply.no-simply = YES\n`,
        style:
          "extends: existence\nmessage: Avoid #hashtags\nlevel: warning\n" +
          "tokens:\n  - simply\n",
        fixtures: true,
      });
      const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
      expect(result.exitCode).toBe(0);
      const { rules } = JSON.parse(result.stdout) as Report;
      const noticesOf = (id: string) =>
        rules.find((rule) => rule.ruleId === id)?.notices;
      expect(noticesOf("no-eval")).toEqual([
        expect.stringContaining('Only "Do not add" is kept'),
      ]);
      expect(noticesOf("no-simply")).toEqual([
        expect.stringContaining('Only "Avoid" is kept'),
        expect.stringContaining("assigns no-simply.no-simply again"),
      ]);
    });
  });

  it("rejects a Vale config whose only YES a later NO overrides", async () => {
    await valeRule("no-simply", {
      config: `${SCOPED}no-simply.no-simply = NO\n`,
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    expect(rule?.violations.map((violation) => violation.constraintId)).toEqual(
      ["vale-config-enabled-somewhere"]
    );
    expect(rule?.notices).toEqual([
      expect.stringMatching(/assigns no-simply\.no-simply again/),
    ]);
  });

  // Found by running the recipe's own worked `consistency` rule under the
  // rule-directory layout. Vale compiles a consistency rule's name into its
  // pattern as an RE2 group name, so a hyphen fails the file with E201 — and
  // since Vale reads one config for the whole run, that one rule silences
  // every Vale rule in the project. Caught at authoring time instead.
  it("rejects a hyphenated id on a consistency rule", async () => {
    await valeRule("ize-ise", {
      config: SCOPED.replaceAll("no-simply", "ize-ise"),
      style: `extends: consistency\nmessage: "Use '%s' consistently"\nlevel: warning\nnonword: true\neither:\n  organize: organise\n`,
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    expect(
      (JSON.parse(result.stdout) as Report).rules[0]?.errors.join(" ")
    ).toContain("group name");
  });

  it("accepts a hyphenated id on every other extension point", async () => {
    await valeRule("no-simply", { config: SCOPED });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(0);
  });

  it("names a bad level rather than leaving it to an engine failure", async () => {
    await valeRule("no-simply", {
      config: SCOPED,
      style: `extends: existence\nmessage: "x"\nlevel: catastrophic\ntokens:\n  - simply\n`,
    });
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    expect(
      (JSON.parse(result.stdout) as Report).rules[0]?.errors.join(" ")
    ).toContain("level");
  });
});

withVale("verify runs validate first", () => {
  it("passes a rule that fires on fail/ and stays quiet on pass/", async () => {
    await valeRule("no-simply", { config: SCOPED, fixtures: true });
    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(0);
  });

  // The ordering property: when a rule is both malformed and under-fixtured,
  // the malformation is the error the author needs, and it is the one that
  // gets buried if the fixture check runs first.
  it("reports the malformation, not the missing fixtures", async () => {
    await valeRule("no-simply", {
      config: SCOPED,
      style: `extends: existence\nlevel: warning\ntokens:\n  - simply\n`,
    });
    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const errors =
      (JSON.parse(result.stdout) as Report).rules[0]?.errors.join(" ") ?? "";
    expect(errors).toContain("message");
    expect(errors).not.toContain("fixtures");
  });

  it("fails a one-sided fixture set", async () => {
    const directory = await valeRule("no-simply", {
      config: SCOPED,
      fixtures: true,
    });
    await rm(join(directory, "tests", "pass"), {
      recursive: true,
      force: true,
    });
    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    expect(
      (JSON.parse(result.stdout) as Report).rules[0]?.errors.join(" ")
    ).toContain("half a claim");
  });
});

/**
 * `cases` on `verify --json`: one entry per fixture case, built from the
 * outcome the runner judged. The failing case's `message` is the line `errors`
 * carries for it, so a consumer never has to parse `errors` to name the case.
 */
describe("verify reports every sg case", () => {
  it("names the failing case, why, and what it held", async () => {
    await sgRule("no-eval", "no-eval");
    const directory = join(cwd, ".taskless", "rules", "sg", "no-eval");
    await writeFile(
      join(directory, "tests", "fail", "eval-call", "sample.ts"),
      "evaluate(x);\n"
    );

    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    expect(rule?.status).toBe("failed");
    const path = ".taskless/rules/sg/no-eval/tests/fail/eval-call";
    expect(rule?.cases).toEqual([
      {
        name: "fail/eval-call",
        expected: "fail",
        ok: false,
        message: `fail case did not fire: ${path}/ (the rule did not match it)`,
        files: [{ path: `${path}/sample.ts`, content: "evaluate(x);\n" }],
      },
      { name: "pass/plain", expected: "pass", ok: true },
    ]);
    expect(rule?.errors).toContain(rule?.cases[0]?.message);
  });

  it("reports passing cases on a passing rule", async () => {
    await sgRule("no-eval", "no-eval");
    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(0);
    expect((JSON.parse(result.stdout) as Report).rules[0]?.status).toBe(
      "passed"
    );
    expect((JSON.parse(result.stdout) as Report).rules[0]?.cases).toEqual([
      { name: "fail/eval-call", expected: "fail", ok: true },
      { name: "pass/plain", expected: "pass", ok: true },
    ]);
  });

  it("carries an empty list from validate, which runs no cases", async () => {
    await sgRule("no-eval", "no-eval");
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    expect((JSON.parse(result.stdout) as Report).rules[0]?.cases).toEqual([]);
  });

  it("reports no status from validate, which runs no tests", async () => {
    await sgRule("no-eval", "no-eval");
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    expect(rule?.ok).toBe(true);
    expect(rule).not.toHaveProperty("status");
  });

  it("reports not-run for a rule validate rejected", async () => {
    // Directory and `id:` disagree, which `validate` refuses, so `verify`
    // stops before its cases run.
    await sgRule("no-eval", "something-else");
    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).toBe(1);
    const rule = (
      JSON.parse(result.stdout) as {
        rules: { status?: string; ok: boolean; ran?: boolean }[];
      }
    ).rules[0];
    expect(rule?.status).toBe("not-run");
    expect(rule?.ok).toBe(false);
    expect(rule?.ran).toBe(false);
  });
});

withVale("verify reports every Vale case", () => {
  it("names the pass case that fired, why, and what it held", async () => {
    const directory = await valeRule("no-simply", {
      config: SCOPED,
      fixtures: true,
    });
    await writeFile(
      join(directory, "tests", "pass", "plain", "ok.md"),
      "You simply do it.\n"
    );

    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    const path = ".taskless/rules/vale/no-simply/tests/pass/plain";
    expect(rule?.cases).toEqual([
      { name: "fail/simply", expected: "fail", ok: true },
      {
        name: "pass/plain",
        expected: "pass",
        ok: false,
        message: `pass case wrongly fired: ${path}/`,
        files: [{ path: `${path}/ok.md`, content: "You simply do it.\n" }],
      },
    ]);
    expect(rule?.errors).toContain(rule?.cases[1]?.message);
  });
});

/**
 * The schema layer, through the real CLI.
 *
 * `vale-schema-contract.test.ts` holds the schema to the binary. These say the
 * layer is actually wired into `validate` — that an author running the command
 * hears about the defect, and hears it in words that name the field.
 *
 * Every rule here is one Vale would have accepted into its config and then
 * failed to honor. Two of the three take the *whole run* down when they reach
 * the binary, so catching them at `validate` is not a convenience.
 */
/** Verify one style file, assert it failed, and hand back what it said. */
async function verifyErrors(style: string): Promise<string> {
  await valeRule("no-simply", { config: SCOPED, style });
  const result = await runCli([
    "validate",
    ".taskless/rules/vale/no-simply",
    `--dir=${cwd}`,
    "--json",
  ]);
  const report = JSON.parse(result.stdout) as Report;
  expect(report.ok).toBe(false);
  expect(result.exitCode).not.toBe(0);
  return report.rules[0]?.errors.join("\n") ?? "";
}

withVale("validate schema-checks a Vale rule", () => {
  it("rejects an extends that is not a check type, naming the accepted set", async () => {
    const errors = await verifyErrors(
      `extends: nonsense\nmessage: "x"\nlevel: warning\ntokens:\n  - simply\n`
    );
    expect(errors).toContain("extends");
    expect(errors).toContain("nonsense");
    // The value of naming them: an author who skipped `readability` after
    // reading the docs' eleven needs to see that it is a real check type.
    expect(errors).toContain("readability");
    expect(errors).toContain("existence");
  });

  it("rejects an unrecognized scope", async () => {
    // The one defect nothing downstream catches: Vale loads this rule, runs
    // it, and matches nothing, with no error at any layer.
    const errors = await verifyErrors(
      `extends: existence\nmessage: "x"\nlevel: warning\nscope: fenced\ntokens:\n  - simply\n`
    );
    expect(errors).toContain("scope");
    expect(errors).toContain("fenced");
  });

  it("accepts ~ negation and & chaining over recognized operands", async () => {
    await valeRule("no-simply", {
      config: SCOPED,
      style: `extends: existence\nmessage: "x"\nlevel: warning\nscope: text & ~code\ntokens:\n  - simply\n`,
    });
    const result = await runCli([
      "validate",
      ".taskless/rules/vale/no-simply",
      `--dir=${cwd}`,
      "--json",
    ]);
    expect((JSON.parse(result.stdout) as Report).ok).toBe(true);
    expect(result.exitCode).toBe(0);
  });

  it("rejects a field belonging to another check type", async () => {
    const errors = await verifyErrors(
      `extends: occurrence\nmessage: "x"\nlevel: warning\nscope: sentence\ntoken: very\nmax: 1\ntokens:\n  - simply\n`
    );
    expect(errors).toContain("tokens");
    expect(errors).toContain("occurrence");
    // The blast radius is the reason this one is worth catching early, so the
    // message has to carry it.
    expect(errors).toContain("E201");
  });

  it("still validates a rule with no fixtures", async () => {
    // The split between `validate` and `verify` exists for the agent part-way
    // through authoring. Adding a schema layer must not quietly close it.
    await valeRule("no-simply", { config: SCOPED });
    const result = await runCli([
      "validate",
      ".taskless/rules/vale/no-simply",
      `--dir=${cwd}`,
      "--json",
    ]);
    expect((JSON.parse(result.stdout) as Report).ok).toBe(true);
    expect(result.exitCode).toBe(0);
  });

  it("validates the rule shapes the recipe teaches", async () => {
    // The regression guard for "no rule that works today starts failing".
    // Each of these is a worked example from `create-vale-rule`.
    const recipeRules: Record<string, string> = {
      hedging: `extends: existence\nmessage: "Avoid hedging: '%s'"\nlevel: warning\nignorecase: true\ntokens:\n  - we think\n`,
      products: `extends: substitution\nmessage: "Use '%s' instead of '%s'"\nlevel: error\nignorecase: true\nswap:\n  github: GitHub\n`,
      headings: `extends: capitalization\nmessage: "'%s' should be in sentence case"\nlevel: warning\nscope: heading\nmatch: $sentence\nexceptions:\n  - Taskless\n`,
      linktext: `extends: existence\nmessage: "Link text '%s' says nothing"\nlevel: warning\nscope: link\nignorecase: true\ntokens:\n  - click here\n`,
      bangs: `extends: occurrence\nmessage: "Too many exclamation marks"\nlevel: warning\nscope: paragraph\ntoken: "!"\nmax: 1\n`,
      doubled: `extends: repetition\nmessage: "'%s' is repeated"\nlevel: warning\nalpha: true\ntokens:\n  - '[^\\s]+'\n`,
      izeise: `extends: consistency\nmessage: "Use '%s' consistently"\nlevel: warning\nnonword: true\neither:\n  organize: organise\n`,
      acronyms: `extends: conditional\nmessage: "'%s' has no definition"\nlevel: warning\nscope: text\nignorecase: false\nfirst: '\\b([A-Z]{3,5})\\b'\nsecond: '(?:\\b[A-Z][a-z]+ )+\\(([A-Z]{3,5})\\)'\n`,
      emdash: `extends: existence\nmessage: "Use a comma, not an em dash"\nlevel: warning\nnonword: true\ntokens:\n  - '—'\n`,
    };
    for (const [id, style] of Object.entries(recipeRules)) {
      await valeRule(id, {
        style,
        config: `[*.md]\ntskl) rule = ${id}\n${id}.${id} = YES\n`,
      });
    }

    const result = await runCli([
      "validate",
      ".taskless/rules/vale",
      `--dir=${cwd}`,
      "--json",
    ]);
    const report = JSON.parse(result.stdout) as Report;
    const failed = report.rules.filter((rule) => !rule.ok);
    expect(
      failed.map((rule) => `${rule.ruleId}: ${rule.errors.join("; ")}`)
    ).toEqual([]);
    expect(report.rules).toHaveLength(Object.keys(recipeRules).length);
  });
});

/**
 * The ordering property, for the defects that are not local.
 *
 * A foreign field is `E201` and an unknown `extends` fails the config outright.
 * Vale reads one assembled config per run, so either one reaching the binary
 * takes down every Vale rule in the project. `validate` is a pure read of the
 * rule's own files, and `verify` runs it first and stops — so neither defect can
 * get as far as a Vale invocation.
 */
withVale("a rule Vale would choke on never reaches Vale", () => {
  it("stops `verify` at validate for a foreign field, without running the fixtures", async () => {
    await valeRule("no-simply", {
      config: SCOPED,
      fixtures: true,
      style: `extends: occurrence\nmessage: "x"\nlevel: warning\nscope: sentence\ntoken: very\nmax: 1\ntokens:\n  - simply\n`,
    });
    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    expect(result.exitCode).not.toBe(0);
    const rule = (
      JSON.parse(result.stdout) as {
        rules: {
          status?: string;
          ok: boolean;
          ran: boolean;
          errors: string[];
        }[];
      }
    ).rules[0];
    // `ran: false` is the assertion that matters: the fixtures were never
    // linted, so Vale was never asked to load this config.
    expect(rule?.status).toBe("not-run");
    expect(rule?.ran).toBe(false);
    expect(rule?.errors.join(" ")).toContain("occurrence");
    // And the fixture complaint does not crowd out the real one.
    expect(rule?.errors.join(" ")).not.toContain("did not fire");
  });

  it("stops `verify` at validate for an unknown extends", async () => {
    await valeRule("no-simply", {
      config: SCOPED,
      fixtures: true,
      style: `extends: nonsense\nmessage: "x"\nlevel: warning\ntokens:\n  - simply\n`,
    });
    const result = await runCli(["verify", `--dir=${cwd}`, "--json"]);
    const rule = (
      JSON.parse(result.stdout) as {
        rules: { ran: boolean; errors: string[] }[];
      }
    ).rules[0];
    expect(rule?.ran).toBe(false);
    expect(rule?.errors.join(" ")).toContain("nonsense");
  });
});

describe("a rejection names the constraint it violated", () => {
  it("carries the constraint id through --json, beside the message", async () => {
    // End to end through the built CLI, because the envelope is the contract
    // another team consumes. A unit test over `validateOneRule` would prove the
    // field is produced and not that it is published.
    await sgRule("probe-rule", "mismatched");
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);

    expect(result.exitCode).not.toBe(0);
    const rule = (JSON.parse(result.stdout) as Report).rules[0];
    expect(rule?.violations.map((one) => one.constraintId)).toContain(
      "sg-id-matches-directory"
    );

    // Repeated verbatim rather than joined to `errors` by index, so a consumer
    // can read `violations` alone. `errors` is unchanged and still complete,
    // which is what makes this additive.
    for (const violation of rule?.violations ?? []) {
      expect(rule?.errors).toContain(violation.message);
    }
  });

  it("reports an empty list on a rule that passed", async () => {
    await sgRule("probe-rule", "probe-rule");
    const result = await runCli(["validate", `--dir=${cwd}`, "--json"]);

    expect(result.exitCode).toBe(0);
    // Empty, never absent. A consumer must be able to tell "no constraint was
    // broken" from "this CLI does not report violations".
    expect((JSON.parse(result.stdout) as Report).rules[0]?.violations).toEqual(
      []
    );
  });
});

/**
 * An sg rule with both fixture buckets populated, and `scope` written verbatim
 * between `message:` and `rule:`.
 *
 * Fixtures are scanned under the rule's scope, so each case holds its file at
 * `fixture`, a path inside the case that the scope admits. That is what lets
 * `verify` pass the rule; whether the scope reaches any file in the PROJECT is
 * the separate question every test below asks.
 */
async function scopedSgRule(id: string, scope = "", fixture = "sample.ts") {
  const directory = join(cwd, ".taskless", "rules", "sg", id);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, `${id}.yml`),
    `id: ${id}\nlanguage: TypeScript\nseverity: error\nmessage: no log\n` +
      `${scope}rule:\n  pattern: console.log($$$)\n`
  );
  for (const [bucket, name, source] of [
    ["pass", "error-call", "console.error(x);\n"],
    ["fail", "log-call", "console.log(x);\n"],
  ] as const) {
    const file = join(directory, "tests", bucket, name, fixture);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, source);
  }
  return `.taskless/rules/sg/${id}`;
}

/**
 * The notices `verify --json` attached to the one rule, asserting it passed
 * unless `passes` says the fixtures cannot.
 */
async function noticesFor(
  path: string,
  passes = true
): Promise<string[] | undefined> {
  const result = await runCli(["verify", path, `--dir=${cwd}`, "--json"]);
  const rule = (JSON.parse(result.stdout) as Report).rules[0];
  // A notice, never a failure: a narrow glob can be deliberate.
  expect(result.exitCode === 0).toBe(passes);
  expect(rule?.ok).toBe(passes);
  return rule?.notices;
}

// #486. An sg fixture used to have no path, so `files:` never applied to it,
// and a glob that selected nothing passed `verify` while `check` never ran the
// rule. Fixtures now sit at paths the scope admits, which shows the globs reach
// the fixture; whether they reach anything in the project is still asked here.
//
// Every case here is one a glob matcher of our own would get wrong in at least
// one direction, which is why the scope is asked of ast-grep's walk instead.
describe("verify says when an sg rule's globs reach no file", () => {
  beforeEach(async () => {
    await mkdir(join(cwd, "src"), { recursive: true });
    await writeFile(join(cwd, "src", "app.ts"), "console.log('hi');\n");
  });

  it("notices a files: glob that matches nothing", async () => {
    const path = await scopedSgRule(
      "no-log",
      `files:\n  - "lib/**/*.ts"\n`,
      "lib/sample.ts"
    );
    const notices = await noticesFor(path);
    expect(notices).toHaveLength(1);
    expect(notices?.[0]).toContain("no-log's files: globs match no file");
  });

  it("is silent when the glob reaches a file", async () => {
    const path = await scopedSgRule(
      "no-log",
      `files:\n  - "src/**/*.ts"\n`,
      "src/sample.ts"
    );
    expect(await noticesFor(path)).toEqual([]);
  });

  // The glob matches a real file, but not one in the rule's language, so
  // ast-grep never applies the rule to it. Matching the glob alone would call
  // this in scope. No fixture can fire either, for the same reason, so the
  // rule fails its cases and carries the notice that explains why.
  it("notices a glob that only reaches files in another language", async () => {
    await writeFile(join(cwd, "src", "notes.md"), "console.log('hi')\n");
    const path = await scopedSgRule(
      "no-log",
      `files:\n  - "src/**/*.md"\n`,
      "src/sample.md"
    );
    expect(await noticesFor(path, false)).toHaveLength(1);
  });

  // An `ignores:` that swallows every file empties the scope as surely as a
  // mistyped `files:`, and the notice has to name the key that did it.
  it("notices an ignores: glob that excludes every file", async () => {
    // `.mts` is TypeScript to ast-grep and outside `**/*.ts`, so the fixture
    // still fires while every file in the project is ignored.
    const path = await scopedSgRule(
      "no-log",
      `ignores:\n  - "**/*.ts"\n`,
      "sample.mts"
    );
    const notices = await noticesFor(path);
    expect(notices).toHaveLength(1);
    expect(notices?.[0]).toContain("no-log's ignores: globs match no file");
  });

  // `check` honours `.gitignore`, so a glob reaching only ignored files is a
  // rule `check` never runs, however many files the glob matches on disk.
  it("does not count a gitignored file as in scope", async () => {
    await execFileAsync("git", ["init", "-q"], { cwd });
    await mkdir(join(cwd, "dist"), { recursive: true });
    await writeFile(join(cwd, "dist", "app.ts"), "console.log('hi');\n");
    // Anchored, so it ignores the project's `dist/` and not the fixture's:
    // a case is scanned inside this repository, and an unanchored `dist/`
    // would hide the fixture from its own scan.
    await writeFile(join(cwd, ".gitignore"), "/dist/\n");
    const path = await scopedSgRule(
      "no-log",
      `files:\n  - "dist/**/*.ts"\n`,
      "dist/sample.ts"
    );
    expect(await noticesFor(path)).toHaveLength(1);
  });

  // `check` never walks into `.taskless/`, so a file there must not count
  // either, even though the glob and the language both admit it.
  it("does not count the CLI's own directory as in scope", async () => {
    await rm(join(cwd, "src"), { recursive: true });
    await writeFile(join(cwd, ".taskless", "probe.ts"), "console.log(1);\n");
    const path = await scopedSgRule("no-log", `files:\n  - "**/*.ts"\n`);
    expect(await noticesFor(path)).toHaveLength(1);
  });

  // No glob means the scope is the language alone, and a project with no code
  // in it is honestly clean rather than mis-scoped.
  it("is silent for a rule with no files: or ignores:", async () => {
    await rm(join(cwd, "src"), { recursive: true });
    const path = await scopedSgRule("no-log");
    expect(await noticesFor(path)).toEqual([]);
  });
});
