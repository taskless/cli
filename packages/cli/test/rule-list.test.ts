import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LATEST_SCHEMA_VERSION } from "../src/filesystem/migrate";
import { outputSchema } from "../src/schemas/rules-list";
import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();

describe("taskless rule list", () => {
  let directory: string;

  async function list(
    ...flags: string[]
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const args = [binPath, "rule", "list", `--dir=${directory}`, ...flags];
    try {
      return { ...(await execFileAsync("node", args)), exitCode: 0 };
    } catch (error) {
      const failure = error as { stdout: string; stderr: string; code: number };
      return { ...failure, exitCode: failure.code };
    }
  }

  async function seed(version: number, rules: string[]): Promise<void> {
    const taskless = join(directory, ".taskless");
    await mkdir(join(taskless, "rules"), { recursive: true });
    for (const rule of rules) {
      await mkdir(join(taskless, "rules", rule), { recursive: true });
    }
    await writeFile(
      join(taskless, "taskless.json"),
      JSON.stringify({ version, install: {} })
    );
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "taskless-rule-list-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("lists every engine's rules, including an id two engines hold", async () => {
    await seed(LATEST_SCHEMA_VERSION, [
      "sg/no-eval",
      "sg/a-rule",
      "vale/no-eval",
      "runtime/env-keys",
    ]);
    // A stray file in an engine directory is not a rule.
    await writeFile(join(directory, ".taskless/rules/sg/.gitkeep"), "");

    const { stdout, exitCode } = await list("--json");
    expect(exitCode).toBe(0);
    expect(outputSchema.parse(JSON.parse(stdout)).rules).toEqual([
      { ruleId: "a-rule", engine: "sg", path: ".taskless/rules/sg/a-rule" },
      { ruleId: "no-eval", engine: "sg", path: ".taskless/rules/sg/no-eval" },
      {
        ruleId: "no-eval",
        engine: "vale",
        path: ".taskless/rules/vale/no-eval",
      },
      {
        ruleId: "env-keys",
        engine: "runtime",
        path: ".taskless/rules/runtime/env-keys",
      },
    ]);
  });

  it("prints one line per rule without --json", async () => {
    await seed(LATEST_SCHEMA_VERSION, ["sg/no-eval", "vale/plain-words"]);
    const { stdout } = await list();
    expect(stdout.trim().split("\n")).toEqual([
      "no-eval      sg       .taskless/rules/sg/no-eval",
      "plain-words  vale     .taskless/rules/vale/plain-words",
    ]);
  });

  it("answers an empty list without a scaffold, and creates none", async () => {
    const { stdout, exitCode } = await list("--json");
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ success: true, rules: [] });
    const text = await list();
    expect(text.stdout).toContain("No rules found");
    expect(await readdir(directory)).toEqual([]);
  });

  it("refuses a scaffold that is behind rather than reporting no rules", async () => {
    await seed(3, []);
    await writeFile(join(directory, ".taskless/rules/no-eval.yml"), "id: x\n");
    const { stdout, exitCode } = await list("--json");
    expect(exitCode).toBe(1);
    expect((JSON.parse(stdout) as { code: string }).code).toBe(
      "SCAFFOLD_MIGRATION_REQUIRED"
    );
  });
});
