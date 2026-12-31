import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findValeBinary } from "../src/rules/vale/binary";
import { builtCli } from "./support/built-cli";
import { migrateFixture } from "./support/current-project";

const execFileAsync = promisify(execFile);

/**
 * `taskless-ignore` through the built `check`, against a rule of each engine
 * (taskless/cli#772).
 */

const SG_RULES = {
  ".taskless/rules/sg/no-eval/no-eval.yml":
    "id: no-eval\nlanguage: TypeScript\nseverity: error\nmessage: no-eval\nrule:\n  pattern: eval($$$)\n",
};

const VALE_RULES = {
  ".taskless/rules/vale/no-filler/no-filler.yml":
    "extends: existence\nmessage: no-filler\nlevel: error\ntokens: [simply]\n",
  ".taskless/rules/vale/no-filler/.vale.ini":
    "[*.{md,ts,txt}]\ntskl) rule = no-filler\nno-filler.no-filler = YES\n",
};

/** Reports each `secret(...)` call where its first argument says. */
const RUNTIME_RULES = {
  ".taskless/rules/runtime/no-secret/captures/calls.yml":
    "id: calls-abc12345\nlanguage: typescript\nrule:\n  pattern: secret($A)\nmetadata:\n  taskless:\n    version: 1\n    kind: runtime\n    name: calls\n    check: check.ts\n    match: anchor\n",
  ".taskless/rules/runtime/no-secret/check.ts": `export default async function (root, matches) {
  return matches.map((match) => {
    const at = match.captures.A.slice(1, -1);
    if (at === "throw") throw new Error("boom");
    const [file, line] = at.split(":");
    return {
      file: file === "" ? match.file : file,
      ...(line === "" ? {} : { line: line === undefined ? match.line : Number(line) }),
      message: "saw " + matches.length,
      severity: "error",
    };
  });
}
`,
};

interface Output {
  success: boolean;
  results?: Array<{
    source: string;
    ruleId: string;
    severity: string;
    message: string;
    file: string;
    range: { start: { line: number } };
  }>;
  summary: { total: number };
  suppressed?: Array<Record<string, unknown>>;
  notices?: string[];
}

/** `<file>:<line> <rule id>` for each result. */
const places = (output: Output) =>
  (output.results ?? [])
    .map(
      ({ file, range, ruleId }) =>
        `${file}:${String(range.start.line + 1)} ${ruleId}`
    )
    .toSorted();

describe("taskless-ignore", () => {
  let project: string;

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), "taskless-ignore-"));
  });
  afterEach(async () => {
    await rm(project, { recursive: true, force: true });
  });

  async function check(
    files: Record<string, string | string[]>,
    flags: string[] = ["--local"]
  ): Promise<{ output: Output; exitCode: number }> {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(project, path)), { recursive: true });
      await writeFile(
        join(project, path),
        typeof content === "string" ? content : `${content.join("\n")}\n`
      );
    }
    const arguments_ = ["check", `--dir=${project}`, "--json", ...flags];
    await migrateFixture(arguments_);
    const { stdout, code } = await execFileAsync("node", [
      builtCli(),
      ...arguments_,
    ])
      .then(({ stdout }) => ({ stdout, code: 0 }))
      .catch((error: unknown) => error as { stdout: string; code: number });
    return { output: JSON.parse(stdout) as Output, exitCode: code };
  }

  const RUN_SCRIPTS = ["--dangerously-run-scripts"];

  it.skipIf(findValeBinary().path === undefined)(
    "is one comment for every engine",
    async () => {
      const { output, exitCode } = await check(
        {
          ...SG_RULES,
          ...VALE_RULES,
          ...RUNTIME_RULES,
          "a.ts": [
            "// taskless-ignore: no-eval -- a constant",
            'eval("1");',
            "// taskless-ignore: no-secret",
            'secret("");',
            "// taskless-ignore: no-filler",
            "// simply prose in a comment",
          ],
          "a.md": [
            "- simply <!-- taskless-ignore: no-filler -->",
            "- item",
            "  <!-- taskless-ignore: no-filler -->",
            "  simply",
          ],
        },
        RUN_SCRIPTS
      );
      expect(places(output)).toEqual([]);
      expect(exitCode).toBe(0);
      expect(output.suppressed).toHaveLength(5);
      expect(output.suppressed).toContainEqual({
        source: "ast-grep",
        ruleId: "no-eval",
        file: "a.ts",
        line: 2,
        reason: "a constant",
      });
      expect(output.notices?.join("\n")).toContain("5 findings are ignored");
    }
  );

  const EVAL = 'eval("1");';

  it("sits above another tool's directive and a JSX element", async () => {
    const { output } = await check({
      ".taskless/rules/sg/no-b/no-b.yml":
        "id: no-b\nlanguage: Tsx\nseverity: error\nmessage: no-b\nrule:\n  pattern: <b>$$$</b>\n",
      ...SG_RULES,
      "a.ts": ["// taskless-ignore: no-eval", "// @ts-expect-error", EVAL],
      "b.tsx": [
        "const b = (",
        "  <div>",
        "    {/* taskless-ignore: no-b */}",
        "    <b>text</b>",
        "  </div>",
        ");",
      ],
    });
    expect(places(output)).toEqual([]);
    expect(output.suppressed).toHaveLength(2);
  });

  it("covers a whole file, below a license header", async () => {
    const { output } = await check({
      ...SG_RULES,
      "a.ts": [
        "// License",
        "",
        "// taskless-ignore-file: no-eval",
        "",
        EVAL,
        "",
        EVAL,
      ],
    });
    expect(places(output)).toEqual([]);
    expect(output.suppressed).toHaveLength(2);
  });

  it("reports a comment that does nothing, as a hint", async () => {
    const { output, exitCode } = await check({
      ...SG_RULES,
      "a.ts": [
        "// taskless-ignore: no-eval",
        "",
        "safe();",
        "// taskless-ignore: no-evil",
        "safe();",
        "// taskless-ignore",
        "safe();",
        'const text = "// taskless-ignore: no-eval";',
      ],
    });
    expect(exitCode).toBe(0);
    expect(output.results).toMatchObject([
      {
        source: "taskless",
        ruleId: "unused-suppression",
        severity: "hint",
        range: { start: { line: 0 } },
        message: expect.stringContaining("has no finding here") as string,
      },
      {
        range: { start: { line: 3 } },
        message: expect.stringContaining("no rule has the id") as string,
      },
      {
        range: { start: { line: 5 } },
        message: expect.stringContaining("names no rule") as string,
      },
    ]);
  });

  it("reports the finding when the comment names no rule or another one", async () => {
    const { output, exitCode } = await check({
      ...SG_RULES,
      "a.ts": [
        "// taskless-ignore",
        EVAL,
        "// taskless-ignore: other",
        EVAL,
        "// taskless-ignore: no-eval",
        "",
        EVAL,
      ],
    });
    expect(exitCode).toBe(1);
    expect(places(output).filter((at) => at.endsWith("no-eval"))).toEqual([
      "a.ts:2 no-eval",
      "a.ts:4 no-eval",
      "a.ts:7 no-eval",
    ]);
  });

  it("does not call a comment unused when its rule did not run", async () => {
    const files = {
      ...SG_RULES,
      ...RUNTIME_RULES,
      "a.ts": [
        "// taskless-ignore: no-secret",
        "safe();",
        "// taskless-ignore: no-eval",
        "safe();",
      ],
    };
    // `--local` skips the runtime rule.
    const local = await check(files);
    expect(places(local.output)).toEqual(["a.ts:3 unused-suppression"]);
    // `--rule` leaves the ast-grep one out.
    const filtered = await check(files, [...RUN_SCRIPTS, "--rule=no-secret"]);
    expect(places(filtered.output)).toEqual(["a.ts:1 unused-suppression"]);
    // A runtime rule can report in a file it did not match.
    const scoped = await check(files, [...RUN_SCRIPTS, "a.ts"]);
    expect(places(scoped.output)).toEqual(["a.ts:3 unused-suppression"]);
  });

  it("does not call a comment unused when its engine failed", async () => {
    const { output, exitCode } = await check({
      ...VALE_RULES,
      // Refused: the section names no rule.
      ".taskless/rules/vale/no-filler/.vale.ini":
        "[*.md]\nno-filler.no-filler = YES\n",
      "a.md": ["text <!-- taskless-ignore: no-filler -->"],
    });
    expect(exitCode).toBe(1);
    expect(output.results).toEqual([]);
  });

  describe("on a runtime finding", () => {
    it("is read from the file the finding names", async () => {
      const { output, exitCode } = await check(
        {
          ...RUNTIME_RULES,
          "a.ts": ['secret(".env:2");', 'secret("");'],
          ".env": ["# taskless-ignore: no-secret", "KEY=1"],
        },
        [...RUN_SCRIPTS, "a.ts"]
      );
      expect(exitCode).toBe(1);
      // The check still saw both matches.
      expect(output.results).toMatchObject([
        { file: "a.ts", message: "saw 2", range: { start: { line: 1 } } },
      ]);
      expect(output.suppressed).toEqual([
        {
          source: "taskless-runtime",
          ruleId: "no-secret",
          file: ".env",
          line: 2,
        },
      ]);
    });

    it("needs the file form when it is about the whole file", async () => {
      const line = await check(
        {
          ...RUNTIME_RULES,
          "a.ts": ["// taskless-ignore: no-secret", 'secret(":");'],
        },
        RUN_SCRIPTS
      );
      expect(line.exitCode).toBe(1);
      const file = await check(
        { "a.ts": ["// taskless-ignore-file: no-secret", 'secret(":");'] },
        RUN_SCRIPTS
      );
      expect(file.exitCode).toBe(0);
      expect(file.output.suppressed).toEqual([
        { source: "taskless-runtime", ruleId: "no-secret", file: "a.ts" },
      ]);
    });

    it("never hides a check that failed", async () => {
      const { output, exitCode } = await check(
        {
          ...RUNTIME_RULES,
          ".taskless/rules/runtime/no-secret/check.ts":
            "// taskless-ignore-file: no-secret\n" +
            RUNTIME_RULES[".taskless/rules/runtime/no-secret/check.ts"],
          "a.ts": ["// taskless-ignore-file: no-secret", 'secret("throw");'],
        },
        RUN_SCRIPTS
      );
      expect(exitCode).toBe(1);
      expect(output.results).toMatchObject([
        { message: expect.stringContaining("boom") as string },
      ]);
      expect(output.suppressed).toBeUndefined();
    });
  });

  it("follows --summary and --changes-only", async () => {
    const files = {
      ...SG_RULES,
      "a.ts": [
        `${EVAL} // taskless-ignore: no-eval`,
        "",
        `${EVAL} // taskless-ignore: no-eval`,
      ],
      "a.diff": [
        "diff --git a/a.ts b/a.ts",
        "--- a/a.ts",
        "+++ b/a.ts",
        "@@ -2,0 +3 @@",
        `+${EVAL} // taskless-ignore: no-eval`,
      ],
    };
    const summary = await check(files, ["--local", "--summary"]);
    expect(summary.output.summary.total).toBe(0);
    expect(summary.output.suppressed).toBeUndefined();
    expect(summary.output.notices?.join("\n")).toContain("2 findings are");

    const narrowed = await check(files, [
      "--local",
      "--diff=a.diff",
      "--changes-only",
    ]);
    expect(narrowed.output.suppressed).toMatchObject([{ line: 3 }]);
  });

  it("leaves the engine's own directive working", async () => {
    const { output } = await check({
      ...SG_RULES,
      "a.ts": ["// ast-grep-ignore: no-eval", EVAL],
    });
    expect(output.results).toEqual([]);
    expect(output.suppressed).toBeUndefined();
  });
});
