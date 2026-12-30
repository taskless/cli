import { execFileSync, spawn } from "node:child_process";
import {
  appendFile,
  cp,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { splitRawArguments } from "../src/util/argv";
import { builtCli } from "./support/built-cli";
import { migrateFixture } from "./support/current-project";

const binPath = builtCli();
const fixturesDirectory = resolve(
  import.meta.dirname,
  "fixtures/taskless-project"
);

interface Run {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/** Run the built CLI with `input` on stdin. */
async function runCli(args: string[], input: string): Promise<Run> {
  await migrateFixture(args);
  return new Promise((resolvePromise, reject) => {
    const child = spawn("node", [binPath, ...args], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) =>
      resolvePromise({ stdout, stderr, exitCode: code ?? 1 })
    );
    child.stdin.end(input);
  });
}

interface Envelope {
  success: boolean;
  summary?: { total: number };
  results?: Array<{
    file: string;
    ruleId: string;
    range: { start: { line: number } };
  }>;
  notices?: string[];
  code?: string;
}

function parse(run: Run): Envelope {
  return JSON.parse(run.stdout.trim()) as Envelope;
}

/** A git-style diff that modifies each of `files` on one line. */
function modifies(...files: string[]): string {
  return files
    .map((file) =>
      [
        `diff --git a/${file} b/${file}`,
        "index 1111111..2222222 100644",
        `--- a/${file}`,
        `+++ b/${file}`,
        "@@ -4 +4 @@",
        '-console.log("this is fine");',
        '+console.log("this is still fine");',
        "",
      ].join("\n")
    )
    .join("");
}

describe("splitRawArguments and --diff", () => {
  it("never takes the token after a bare --diff", () => {
    const split = splitRawArguments(["--diff", "src/a.ts"]);
    expect(split.positionals).toEqual(["src/a.ts"]);
    expect(split.values).toEqual([]);
  });

  it("reads the value from the = spelling", () => {
    const split = splitRawArguments(["--diff=change.patch"]);
    expect(split.positionals).toEqual([]);
    expect(split.values).toEqual([{ flag: "--diff", value: "change.patch" }]);
  });
});

describe("check --diff", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "taskless-check-diff-"));
    await cp(fixturesDirectory, directory, { recursive: true });
    // A violation in a file no diff below names: reported only if the scope leaks.
    await writeFile(join(directory, "other.js"), 'eval("not in the diff");\n');
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("checks only the files the diff changes", async () => {
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff"],
      modifies("sample.js")
    );
    expect(run.exitCode).toBe(1);
    const files = new Set(parse(run).results?.map((result) => result.file));
    expect([...files]).toEqual(["sample.js"]);
  });

  it("reports a finding on a line the diff did not change", async () => {
    // The diff changes line 4; `eval` sits on line 2.
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff"],
      modifies("sample.js")
    );
    const evalFinding = parse(run).results?.find(
      (result) => result.ruleId === "no-eval"
    );
    expect(evalFinding?.range.start.line).toBe(1);
    expect(run.exitCode).toBe(1);
  });

  it("checks none of a rule's own files when a diff adds the rule", async () => {
    const fixture = join(
      directory,
      ".taskless/rules/sg/no-eval/tests/fail/case"
    );
    await mkdir(fixture, { recursive: true });
    await writeFile(join(fixture, "handler.js"), 'eval("fixture");\n');

    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff"],
      modifies(
        ".taskless/rules/sg/no-eval/no-eval.yml",
        ".taskless/rules/sg/no-eval/tests/fail/case/handler.js"
      )
    );
    expect(run.exitCode).toBe(0);
    const envelope = parse(run);
    expect(envelope.results).toEqual([]);
    expect(envelope.notices).toContainEqual(
      expect.stringContaining(
        ".taskless/rules/sg/no-eval/tests/fail/case/handler.js"
      )
    );
  });

  it("checks nothing, and says so, when the diff is empty", async () => {
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff"],
      ""
    );
    expect(run.exitCode).toBe(0);
    const envelope = parse(run);
    expect(envelope.results).toEqual([]);
    expect(envelope.notices).toContainEqual(
      expect.stringContaining("changes no files")
    );
  });

  it("checks nothing when the diff only deletes files", async () => {
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff"],
      [
        "diff --git a/gone.js b/gone.js",
        "deleted file mode 100644",
        "--- a/gone.js",
        "+++ /dev/null",
        "@@ -1 +0,0 @@",
        "-x",
        "",
      ].join("\n")
    );
    expect(run.exitCode).toBe(0);
    expect(parse(run).results).toEqual([]);
  });

  it("refuses input that is not a unified diff", async () => {
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff"],
      "sample.js --- 1/1 --- JavaScript\n2 const result = eval();\n"
    );
    expect(run.exitCode).toBe(1);
    expect(parse(run).code).toBe("INVALID_INPUT");
  });

  it("reads the token after a bare --diff as a path, and refuses the pair", async () => {
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff", "other.js"],
      modifies("sample.js")
    );
    expect(run.exitCode).toBe(1);
    expect(parse(run).code).toBe("INVALID_INPUT");
  });

  it("reads the diff from --diff=<file> without checking the file itself", async () => {
    const patch = join(directory, "change.patch");
    await writeFile(patch, modifies("sample.js"));
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", `--diff=${patch}`],
      ""
    );
    expect(run.exitCode).toBe(1);
    const files = new Set(parse(run).results?.map((result) => result.file));
    expect([...files]).toEqual(["sample.js"]);
  });

  it("resolves a relative --diff=<file> against --dir, as --from does", async () => {
    await writeFile(join(directory, "change.patch"), modifies("sample.js"));
    // Spawned from elsewhere, so only resolving against `--dir` finds the file.
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff=change.patch"],
      ""
    );
    expect(run.exitCode).toBe(1);
    const files = new Set(parse(run).results?.map((result) => result.file));
    expect([...files]).toEqual(["sample.js"]);
  });

  it("refuses a --diff file that cannot be read", async () => {
    const run = await runCli(
      [
        "check",
        `--dir=${directory}`,
        "--json",
        `--diff=${join(directory, "nope.patch")}`,
      ],
      ""
    );
    expect(run.exitCode).toBe(1);
    expect(parse(run).code).toBe("INVALID_INPUT");
  });

  it("reads what git diff --staged writes, and reports a pre-existing finding", async () => {
    await migrateFixture([`--dir=${directory}`]);
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: directory, encoding: "utf8" });
    git("init", "-q");
    git("-c", "user.email=t@t", "-c", "user.name=t", "add", "-A");
    git(
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "init"
    );
    // Append far from the `eval` on line 2, which predates this change.
    await appendFile(join(directory, "sample.js"), 'console.log("new");\n');
    git("add", "sample.js");
    const diff = git(
      "diff",
      "--staged",
      "--no-ext-diff",
      "--no-color",
      "--relative"
    );

    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff"],
      diff
    );
    expect(run.exitCode).toBe(1);
    const envelope = parse(run);
    expect(envelope.results?.map((result) => result.ruleId)).toContain(
      "no-eval"
    );
    expect(new Set(envelope.results?.map((result) => result.file))).toEqual(
      new Set(["sample.js"])
    );
  });

  it("--changes-only reports only findings on the changed line", async () => {
    // Line 2 holds `eval`; line 3's `console.warn` is left out.
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff", "--changes-only"],
      modifies("sample.js").replace("@@ -4 +4 @@", "@@ -2 +2 @@")
    );
    expect(run.exitCode).toBe(1);
    const envelope = parse(run);
    expect(envelope.results?.map((result) => result.ruleId)).toEqual([
      "no-eval",
    ]);
    expect(envelope.summary?.total).toBe(1);
    expect(envelope.notices).toContainEqual(
      expect.stringContaining("left out 1 finding ")
    );
  });

  it("--changes-only passes, and says what it left out, when no finding is on a changed line", async () => {
    // The diff changes line 4; both findings sit above it.
    const args = ["check", `--dir=${directory}`, "--diff", "--changes-only"];
    const json = await runCli([...args, "--json"], modifies("sample.js"));
    expect(json.exitCode).toBe(0);
    const envelope = parse(json);
    expect(envelope.success).toBe(true);
    expect(envelope.results).toEqual([]);
    expect(envelope.notices).toContainEqual(
      expect.stringContaining("left out 2 findings")
    );

    const text = await runCli(args, modifies("sample.js"));
    expect(text.exitCode).toBe(0);
    expect(text.stdout.trim()).toBe("No issues found on changed lines.");
    expect(text.stderr).toContain("left out 2 findings");

    const summary = await runCli([...args, "--summary"], modifies("sample.js"));
    expect(summary.exitCode).toBe(0);
    expect(summary.stdout.trim()).toBe("No issues found on changed lines.");
  });

  it("--changes-only reports a multi-line finding when a later line of it changed", async () => {
    await writeFile(
      join(directory, "sample.js"),
      "const a = eval(\n  first,\n  second,\n  third\n);\n"
    );
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--diff", "--changes-only"],
      modifies("sample.js")
    );
    expect(run.exitCode).toBe(1);
    expect(parse(run).results?.map((result) => result.ruleId)).toEqual([
      "no-eval",
    ]);
  });

  it("refuses --changes-only without --diff", async () => {
    const run = await runCli(
      ["check", `--dir=${directory}`, "--json", "--changes-only"],
      ""
    );
    expect(run.exitCode).toBe(1);
    expect(parse(run).code).toBe("INVALID_INPUT");
  });

  it("refuses a combined diff under --changes-only, and not without it", async () => {
    const combined = [
      "diff --cc sample.js",
      "--- a/sample.js",
      "+++ b/sample.js",
      "@@@ -2,1 -2,1 +2,1 @@@",
      "- a",
      " -b",
      "++c",
      "",
    ].join("\n");
    const args = ["check", `--dir=${directory}`, "--json", "--diff"];
    const refused = await runCli([...args, "--changes-only"], combined);
    expect(refused.exitCode).toBe(1);
    expect(parse(refused).code).toBe("INVALID_INPUT");
    const whole = await runCli(args, combined);
    expect(parse(whole).summary?.total).toBe(2);
  });

  it("keeps a positional .taskless path a request", async () => {
    // The exclusion is for paths a diff contributes; a named path is unchanged.
    const fixture = join(
      directory,
      ".taskless/rules/sg/no-eval/tests/fail/case"
    );
    await mkdir(fixture, { recursive: true });
    await writeFile(join(fixture, "handler.js"), 'eval("fixture");\n');
    const run = await runCli(
      [
        "check",
        `--dir=${directory}`,
        "--json",
        ".taskless/rules/sg/no-eval/tests",
      ],
      ""
    );
    expect(run.exitCode).toBe(1);
  });
});
