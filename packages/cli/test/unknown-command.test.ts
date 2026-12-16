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

describe("a command the CLI does not have is a usage error", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "taskless-unknown-command-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("names the subcommands of the command that was reached", async () => {
    const run = await runCli(["rule", "bogus"], directory);
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("Unknown command `rule bogus`");
    expect(run.stderr).toContain("`revisions`");
    expect(run.stdout).toContain("USAGE");
    expect(run.stdout).toContain("taskless rule");
  });

  it("names the top-level commands for an unknown first word", async () => {
    const run = await runCli(["bogus"], directory);
    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("Unknown command `bogus`");
    expect(run.stderr).toContain("`check`");
    expect(run.stdout).toContain("USAGE");
  });

  // `constructor` is on every object's prototype, so a plain lookup finds it.
  it.each(["bogus", "rule bogus", "auth status", "constructor"])(
    "answers `%s` under --json with one INVALID_INPUT envelope",
    async (command) => {
      const run = await runCli([...command.split(" "), "--json"], directory);
      expect(run.exitCode).toBe(1);
      const envelope = JSON.parse(run.stdout) as {
        ok: boolean;
        code: string;
        message: string;
      };
      expect(envelope.ok).toBe(false);
      expect(envelope.code).toBe("INVALID_INPUT");
      expect(envelope.message).toContain("Unknown command");
    }
  );

  it("refuses a command group with no command the same way", async () => {
    const run = await runCli(["rule", "--json"], directory);
    expect(run.exitCode).toBe(1);
    const envelope = JSON.parse(run.stdout) as {
      code: string;
      message: string;
    };
    expect(envelope.code).toBe("INVALID_INPUT");
    expect(envelope.message).toContain("`rule` needs a command");
  });

  it("leaves a command that runs without a subcommand alone", async () => {
    const run = await runCli(["auth"], directory);
    expect(run.exitCode).toBe(0);
    expect(run.stdout + run.stderr).not.toContain("needs a command");
  });

  it("reads a word after a leaf command as its argument", async () => {
    const run = await runCli(["check", "bogus", "--json"], directory);
    expect(run.stdout).not.toContain("Unknown command");
  });
});
