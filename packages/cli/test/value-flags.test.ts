import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();

async function runCli(
  args: string[],
  cwd: string
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync("node", [binPath, ...args], {
      cwd,
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    const execError = error as { stdout: string; stderr: string; code: number };
    return {
      stdout: execError.stdout ?? "",
      stderr: execError.stderr ?? "",
      exitCode: execError.code,
    };
  }
}

describe("value flags take their value only after =", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "taskless-value-flags-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("refuses the space spelling and names the = spelling", async () => {
    const run = await runCli(["check", "--rule", "no-eval"], directory);
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("`--rule=<value>`");
    expect(run.stderr).toContain("`--rule=no-eval`");
  });

  it("refuses a bare value flag with nothing after it", async () => {
    const run = await runCli(["check", "--rule"], directory);
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("`--rule=<value>`");
  });

  it("covers a value flag of a parent command", async () => {
    // Without the refusal, `/tmp` would be taken for a command name.
    const run = await runCli(["--dir", directory, "check"], directory);
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("`--dir=<value>`");
    expect(run.stderr).not.toContain("Unknown command");
  });

  it("refuses -d by name", async () => {
    const run = await runCli(["check", "-d", "."], directory);
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("`--dir=<path>`");
  });

  it("refuses under --json with one error envelope", async () => {
    const run = await runCli(
      ["check", "--json", "--rule", "no-eval"],
      directory
    );
    expect(run.exitCode).toBe(1);
    const envelope = JSON.parse(run.stdout.trim()) as { code: string };
    expect(envelope.code).toBe("INVALID_INPUT");
  });

  it("leaves a token after -- alone", async () => {
    // `--rule` after the end-of-options marker is a path, not a flag.
    const run = await runCli(
      [`--dir=${directory}`, "check", "--json", "--", "--rule"],
      directory
    );
    expect(run.stdout).not.toContain("INVALID_INPUT");
  });

  it("still answers --help", async () => {
    const run = await runCli(["check", "--rule", "--help"], directory);
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain("USAGE");
  });

  it("accepts --dir=<path>", async () => {
    const run = await runCli(
      [`--dir=${directory}`, "check", "--json"],
      directory
    );
    expect(run.stdout).not.toContain("INVALID_INPUT");
  });
});
