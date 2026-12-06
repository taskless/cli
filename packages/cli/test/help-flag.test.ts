import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasHelpFlag, splitRawArguments } from "../src/util/argv";
import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();

describe("--help below the root", () => {
  let temporaryDirectory: string;

  beforeEach(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "taskless-help-"));
  });

  afterEach(async () => {
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  // The defect was that `--help` fell through as an unknown flag and the
  // command body ran. Asserting only on output would pass against the broken
  // CLI, so this asserts `init` did not install anything.
  it.each(["--help", "-h"])(
    "%s on a leaf subcommand prints usage and runs nothing",
    async (flag) => {
      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        flag,
        `--dir=${temporaryDirectory}`,
      ]);

      expect(stdout).toContain("USAGE");
      expect(stdout).toContain("taskless init");
      // A real `init` writes a skills directory here (see cli.test.ts).
      expect(await readdir(temporaryDirectory)).toEqual([]);
    }
  );

  it("renders the nested subcommand's usage, not its parent's", async () => {
    const { stdout } = await execFileAsync("node", [
      binPath,
      "auth",
      "login",
      "--help",
    ]);

    expect(stdout).toContain("auth login");
    expect(stdout).toContain("Authenticate with taskless.io");
    // `auth`'s own usage lists its subcommands; login's does not.
    expect(stdout).not.toContain("Remove saved authentication");
  });

  it("resolves the subcommand after --dir=<path>", async () => {
    const { stdout } = await execFileAsync("node", [
      binPath,
      `--dir=${temporaryDirectory}`,
      "check",
      "--help",
    ]);

    expect(stdout).toContain("taskless check");
    expect(stdout).toContain("Run Taskless rules against your codebase");
    // Falling back to the root would print the full command list.
    expect(stdout).not.toContain("Manage authentication with taskless.io");
    expect(await readdir(temporaryDirectory)).toEqual([]);
  });

  // `--` is the escape hatch `check` supports so a path beginning with `-` can
  // still be scanned. Intercepting help before dispatch must not eat it.
  it("does not read a path after -- as a help request", async () => {
    const { stdout } = await execFileAsync("node", [
      binPath,
      "check",
      `--dir=${temporaryDirectory}`,
      "--json",
      "--",
      "-h",
    ]);

    expect(stdout).not.toContain("USAGE");
    const parsed = JSON.parse(stdout.trim()) as { success: boolean };
    expect(parsed.success).toBe(true);
  });

  it("leaves the root's --help unchanged", async () => {
    const { stdout } = await execFileAsync("node", [binPath, "--help"]);

    expect(stdout).toContain("Taskless CLI");
    expect(stdout).toContain("USAGE");
    expect(stdout).toContain("COMMANDS");
    expect(stdout).toContain("Manage authentication with taskless.io");
  });

  it.each([[["--help"]], [["auth", "login", "--help"]]])(
    "opens %j with the line telling an agent to run init",
    async (arguments_) => {
      const { stdout } = await execFileAsync("node", [binPath, ...arguments_]);

      const [first] = stdout.split("\n");
      expect(first).toMatch(/^If you're an agent .* init` first\./);
      expect(stdout.indexOf("USAGE")).toBeGreaterThan(0);
    }
  );
});

describe("splitRawArguments", () => {
  it("never reads the token after a flag as its value", () => {
    expect(splitRawArguments(["--dir=/tmp", "check", "--json", "src"])).toEqual(
      {
        positionals: ["check", "src"],
        flags: ["--dir=/tmp", "--json"],
        values: [{ flag: "--dir", value: "/tmp" }],
      }
    );
  });

  it("treats everything after -- as a positional", () => {
    expect(splitRawArguments(["check", "--", "-h", "--json"])).toEqual({
      positionals: ["check", "-h", "--json"],
      flags: ["--"],
      values: [],
    });
  });

  it("reports every value carried with =, in order", () => {
    // One pass answers both "which tokens are paths" and "what did this flag
    // get", so a caller that needs the second never writes a second scanner.
    expect(
      splitRawArguments(["check", "--rule=a", "--rule=b", "--dir=/tmp"]).values
    ).toEqual([
      { flag: "--rule", value: "a" },
      { flag: "--rule", value: "b" },
      { flag: "--dir", value: "/tmp" },
    ]);
  });

  it("keeps a value that begins with - inside its flag", () => {
    expect(splitRawArguments(["check", "--rule=-odd-id"]).values).toEqual([
      { flag: "--rule", value: "-odd-id" },
    ]);
  });
});

describe("hasHelpFlag", () => {
  it.each([
    [["check", "--help"], true],
    [["auth", "login", "-h"], true],
    [["--dir=/tmp", "check", "--help"], true],
    [["check"], false],
    // A path after `--`, and a directory that reads like a flag, are values.
    [["check", "--", "-h"], false],
    [["--dir=-h", "check"], false],
  ])("resolves %j to %s", (argv, expected) => {
    expect(hasHelpFlag(argv)).toBe(expected);
  });
});

// REGRESSION GUARD — DO NOT "SIMPLIFY" THE HELP PATH TO citty's runMain.
//
// runMain's help branch calls process.exit(0), which does not run `finally`
// blocks. The entry's finally block is what emits cli_run, the per-invocation
// telemetry denominator. Swapping in runMain would silently stop reporting
// every help (and every failed) invocation. This test fails in that world:
// either cli_run is never captured, or process.exit tears down the worker.
describe("help invocations still emit cli_run", () => {
  const capture = vi.fn();

  beforeEach(() => {
    capture.mockClear();
    vi.resetModules();
    vi.doMock("../src/telemetry", () => ({
      getTelemetry: () =>
        Promise.resolve({ capture, shutdown: () => Promise.resolve() }),
      resolveRunIdentity: () =>
        Promise.resolve({ anonymous: true, loggedIn: false }),
      shutdownTelemetry: () => Promise.resolve(),
    }));
  });

  afterEach(() => {
    vi.doUnmock("../src/telemetry");
    vi.resetModules();
  });

  it("captures cli_run for `info --help`", async () => {
    const argv = process.argv;
    const write = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);
    process.argv = ["node", "taskless", "info", "--help"];

    try {
      // Importing the entry runs the CLI: it is a top-level script.
      await import("../src/index");
    } finally {
      process.argv = argv;
      write.mockRestore();
    }

    expect(capture).toHaveBeenCalledWith(
      "cli_run",
      expect.objectContaining({ command: "info", success: true })
    );
  });
});
