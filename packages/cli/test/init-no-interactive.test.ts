import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ONBOARD_PROMPT } from "../src/commands/onboard";
import { LATEST_SCHEMA_VERSION } from "../src/filesystem/migrate";
import { GLOBAL_TRUST_ENTRY } from "../src/install/global-trust";
import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);
const binPath = builtCli();

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Run a real install in `cwd`, then rewrite the recorded version. */
async function installAtVersion(cwd: string, version: string): Promise<void> {
  await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);
  const manifestPath = join(cwd, ".taskless", "taskless.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
    install?: { cliVersion?: string };
  };
  if (manifest.install) manifest.install.cliVersion = version;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
}

/**
 * The text of every boxed notice in `stdout`, rows joined back into one line,
 * so a phrase the box wrapped across two rows can be asserted on whole.
 */
function boxedText(stdout: string): string {
  return stdout
    .split("\n")
    .filter((line) => line.startsWith("│"))
    .map((line) => line.slice(1, -1).trim())
    .join(" ");
}

/** Run git in `cwd` with an identity and no signing, as a test needs. */
function git(cwd: string, ...args: string[]) {
  return execFileAsync(
    "git",
    [
      "-c",
      "user.name=Taskless Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd }
  );
}

describe("taskless init (the batch install)", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-init-noi-"));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("installs the consolidated skill to detected tools without any prompt", async () => {
    await mkdir(join(cwd, ".claude"), { recursive: true });

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toContain("Claude Code (.claude/)");

    expect(
      await exists(join(cwd, ".claude", "skills", "taskless", "SKILL.md"))
    ).toBe(true);
  });

  it("falls back to .agents/ when no tools are detected", async () => {
    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toContain("No tools detected. Using fallback: .agents/");
    expect(
      await exists(join(cwd, ".agents", "skills", "taskless", "SKILL.md"))
    ).toBe(true);
  });

  it("does not prompt for authentication (no device code URL printed)", async () => {
    await mkdir(join(cwd, ".claude"), { recursive: true });

    const { stdout, stderr } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    const combined = stdout + stderr;
    expect(combined).not.toContain("Log in to taskless.io");
    expect(combined).not.toContain("Open this URL in your browser");
    expect(combined).not.toContain("Enter code:");
  });

  it("installs under a pipe with no notice about it", async () => {
    // Invoking via execFile makes stdout not-a-TTY. `init` used to detect
    // that and announce it was switching to the batch path; it IS the batch
    // path now, so there is nothing to switch to and nothing to announce.
    await mkdir(join(cwd, ".claude"), { recursive: true });

    const { stdout, stderr } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stderr).not.toContain("non-interactive");
    expect(stdout).toContain("Claude Code (.claude/)");
  });

  it("treats a legacy --no-interactive flag as a no-op", async () => {
    // The flag selected this path and is no longer defined. A script that
    // still spells it out gets the same install, not an error.
    await mkdir(join(cwd, ".claude"), { recursive: true });

    const { stdout, stderr } = await execFileAsync("node", [
      binPath,
      "init",
      "--no-interactive",
      `--dir=${cwd}`,
    ]);

    expect(stderr).not.toContain("Unknown");
    expect(stdout).toContain("Claude Code (.claude/)");
    expect(
      await exists(join(cwd, ".claude", "skills", "taskless", "SKILL.md"))
    ).toBe(true);
  });

  it("falls back to .agents/ when no tools are detected", async () => {
    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toContain("No tools detected. Using fallback: .agents/");
    expect(
      await exists(join(cwd, ".agents", "skills", "taskless", "SKILL.md"))
    ).toBe(true);
  });

  it("`taskless update` no longer installs anything", async () => {
    // `update` used to be a second name for this install path. It now means
    // the rules ledger, and installing is what running the CLI does on its
    // own. Pinned because the two words are close enough that a future change
    // could quietly wire installing back into it, and nothing else would
    // notice: the install would simply start happening again.
    await mkdir(join(cwd, ".claude"), { recursive: true });

    await execFileAsync("node", [binPath, "update", `--dir=${cwd}`]);

    expect(
      await exists(join(cwd, ".claude", "skills", "taskless", "SKILL.md"))
    ).toBe(false);
  });

  it("writes taskless.json with install state recorded", async () => {
    await mkdir(join(cwd, ".claude"), { recursive: true });

    await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);

    const manifest = JSON.parse(
      await readFile(join(cwd, ".taskless", "taskless.json"), "utf8")
    ) as { version: number; install: Record<string, unknown> };

    expect(manifest.version).toBe(LATEST_SCHEMA_VERSION);
    expect(manifest.install).toBeDefined();
  });

  it("prints a skill-only trailer when commands were installed", async () => {
    // Claude Code receives commands too, but the trailer points only at the
    // skill: no slash command, no terminal fallback.
    await mkdir(join(cwd, ".claude"), { recursive: true });

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toMatch(/^Your AI tool has the Taskless skill now\. /m);
    expect(stdout.trimEnd().split("\n").at(-1)).toBe(ONBOARD_PROMPT);
    expect(stdout).not.toContain("/tskl onboard");
    expect(stdout).not.toMatch(/@taskless\/cli@latest onboard/);
  });

  it("does not point at the wizard when it could not have run", async () => {
    // A spawned CLI is never on a TTY, so this is the agent and script case:
    // the wizard hint is for a person at a terminal only.
    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).not.toContain("with no arguments");
  });

  it("prints the same skill-only trailer when no commands were installed", async () => {
    // .agents/ fallback receives no commands; the trailer is the same.
    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toMatch(/^Your AI tool has the Taskless skill now\. /m);
    expect(stdout.trimEnd().split("\n").at(-1)).toBe(ONBOARD_PROMPT);
    expect(stdout).not.toContain("/tskl onboard");
    expect(stdout).not.toMatch(/@taskless\/cli@latest onboard/);
  });

  it("prints an upgrade trailer naming the changed directories, before the onboarding trailer", async () => {
    // An agent that `check` sent here reads success and goes back to `check`.
    // The trailer is what tells it the stubs it just rewrote belong in its
    // commit. The onboarding trailer stays the final line: several scenarios
    // pin it there, and an agent reads all of stdout anyway.
    await mkdir(join(cwd, ".claude"), { recursive: true });
    await installAtVersion(cwd, "0.0.1-previous");

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    // Forcing a rewrite: the recorded version moved, so the canonical store
    // and every stub are written again.
    expect(stdout).toContain("belong in your next commit");
    expect(stdout).toContain(".taskless/");
    expect(stdout).toContain(".claude/");
    expect(stdout).toContain("moved from 0.0.1-previous to");
    // The launcher this install wrote, never the npx that ran it: `update`
    // must run as the version the project now records.
    expect(stdout).toContain("Run `./.taskless/bin/cli.mjs update`");

    // Order: upgrade trailer, then the reload banner (the version moved, so
    // it prints), then the onboarding line last.
    const lines = stdout.trimEnd().split("\n");
    const trailerAt = lines.findIndex((line) => line.includes("next commit"));
    const reloadAt = lines.findIndex((line) => line.includes("Reload skills"));
    expect(trailerAt).toBeGreaterThan(-1);
    expect(reloadAt).toBeGreaterThan(trailerAt);
    expect(lines.at(-1)).toBe(ONBOARD_PROMPT);
  });

  it("omits the update pointer when the version did not move", async () => {
    // A change without an upgrade is still something to commit, but there is
    // no ledger to walk: `update` would report nothing.
    await installAtVersion(cwd, "0.0.1-previous");
    // Rewrite at the previous version so the next run sees no move but has
    // to re-write the stubs it finds stale.
    await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);
    await mkdir(join(cwd, ".claude"), { recursive: true });

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toContain("belong in your next commit");
    expect(stdout).toContain(".claude/");
    expect(stdout).not.toContain("moved from");
    expect(stdout).not.toMatch(/Run `.* update`/);
  });

  it("prints no upgrade trailer when a re-install changed nothing", async () => {
    // A no-op has nothing to commit and nothing to reconcile. A trailer that
    // said so would teach an agent to skim it.
    await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).not.toContain("next commit");
    expect(stdout).not.toContain("moved from");
  });

  it("names package.json entries for the CLI, and leaves them alone", async () => {
    // The pin is what CI and `pnpm lint` run after an upgrade made through a
    // launcher. Offered, not applied: the install never edits package.json.
    const packageJson = JSON.stringify({
      devDependencies: { "@taskless/cli": "0.0.1" },
      scripts: { lint: "npx @taskless/cli@0.0.1 check" },
    });
    await writeFile(join(cwd, "package.json"), packageJson);
    await installAtVersion(cwd, "0.0.1-previous");

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    const notice = boxedText(stdout);
    expect(notice).toContain("TASKLESS CLI PINS");
    expect(notice).toContain(
      "devDependencies: @taskless/cli 0.0.1 -> remove the dependency"
    );
    expect(notice).toContain("scripts.lint: @taskless/cli 0.0.1");
    expect(notice).toMatch(/-> @taskless\/cli@\S+/);
    expect(notice).toContain("Offer to update the older pins as shown");
    expect(await readFile(join(cwd, "package.json"), "utf8")).toBe(packageJson);

    // After the upgrade trailer, which it follows from; the onboarding line
    // stays last.
    const lines = stdout.trimEnd().split("\n");
    const trailerAt = lines.findIndex((line) => line.includes("next commit"));
    const pinAt = lines.findIndex((line) =>
      line.includes("names the Taskless CLI")
    );
    // Both present first: `findIndex` is -1 for a missing line, and -1 sorts
    // before everything, so the ordering check alone passes on an absent
    // trailer.
    expect(trailerAt).toBeGreaterThan(-1);
    expect(pinAt).toBeGreaterThan(trailerAt);
    expect(lines.at(-1)).toBe(ONBOARD_PROMPT);
  });

  it("says CI will break when the same run migrated .taskless/", async () => {
    // The pinned CLI refuses a scaffold newer than it knows, and CI meets
    // that on the push carrying the migrated files. No hedging.
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ devDependencies: { "@taskless/cli": "0.0.1" } })
    );
    await mkdir(join(cwd, ".taskless"), { recursive: true });
    await writeFile(
      join(cwd, ".taskless", "taskless.json"),
      JSON.stringify({ version: 2 })
    );

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toContain(
      `from schema version 2 to ${String(LATEST_SCHEMA_VERSION)}`
    );
    expect(boxedText(stdout)).toContain("SCAFFOLD_VERSION_MISMATCH");
    expect(boxedText(stdout)).toContain("same commit as .taskless/");
    expect(boxedText(stdout)).not.toContain("will likely fail");
  });

  it("does not call a fresh install an upgrade", async () => {
    // A fresh `init` creates `.taskless/` by migrating from schema 0. Nothing
    // was upgraded, and no layout the pin used to read has moved.
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ scripts: { lint: "npx @taskless/cli@0.0.1 check" } })
    );

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toContain("scripts.lint: @taskless/cli 0.0.1");
    expect(boxedText(stdout)).toContain("will likely fail");
    expect(boxedText(stdout)).not.toContain("SCAFFOLD_VERSION_MISMATCH");
    expect(stdout).not.toContain("This upgrade migrated");
  });

  it("names a stale pin even when the re-install changed nothing", async () => {
    // Nothing to commit is not the same as nothing to fix: the pin and the
    // project still disagree.
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ scripts: { lint: "npx @taskless/cli@^0.0.1 check" } })
    );
    await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).not.toContain("next commit");
    expect(stdout).toContain("scripts.lint: @taskless/cli ^0.0.1");
    // Nothing migrated, so the layout the pin reads did not move.
    expect(boxedText(stdout)).toContain("will likely fail");
    expect(boxedText(stdout)).not.toContain("SCAFFOLD_VERSION_MISMATCH");
  });

  it("carries stale pins on the --json envelope, as an empty list when there are none", async () => {
    const bare = await execFileAsync("node", [
      binPath,
      "init",
      "--json",
      `--dir=${cwd}`,
    ]);
    expect(
      (JSON.parse(bare.stdout) as { pinnedCli: unknown }).pinnedCli
    ).toEqual([]);

    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ dependencies: { "@taskless/cli": "0.0.1" } })
    );
    const pinned = await execFileAsync("node", [
      binPath,
      "init",
      "--json",
      `--dir=${cwd}`,
    ]);
    expect(
      (JSON.parse(pinned.stdout) as { pinnedCli: unknown }).pinnedCli
    ).toEqual([
      {
        manifest: "package.json",
        location: "dependencies",
        name: "@taskless/cli",
        spec: "0.0.1",
        installed: null,
        reason: "dependency",
      },
    ]);
  });

  it("`taskless update` does NOT print the onboarding trailer", async () => {
    // Update is the same install plumbing but the trailer is scoped to init.
    await mkdir(join(cwd, ".claude"), { recursive: true });

    const { stdout } = await execFileAsync("node", [
      binPath,
      "update",
      `--dir=${cwd}`,
    ]);

    expect(stdout).not.toContain(ONBOARD_PROMPT);
    expect(stdout).not.toContain("/tskl onboard");
  });

  it("prints the trailer (and preserves install.onboarded) when re-running init on top of onboarded:true", async () => {
    // Re-install on top of an existing onboarded:true manifest. The trailer
    // is informational, not gated on the manifest state, so it MUST still
    // print. install.onboarded MUST survive the re-install (writeInstallState
    // preserves it explicitly so init never silently wipes onboarding).
    await mkdir(join(cwd, ".claude"), { recursive: true });
    await mkdir(join(cwd, ".taskless"), { recursive: true });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      join(cwd, ".taskless", "taskless.json"),
      JSON.stringify({ version: 2, install: { onboarded: true } }),
      "utf8"
    );

    const { stdout } = await execFileAsync("node", [
      binPath,
      "init",
      `--dir=${cwd}`,
    ]);

    expect(stdout).toContain(ONBOARD_PROMPT);

    const manifest = JSON.parse(
      await readFile(join(cwd, ".taskless", "taskless.json"), "utf8")
    ) as { install?: { onboarded?: boolean } };
    expect(manifest.install?.onboarded).toBe(true);
  });

  /**
   * The banner is wired up, not merely returned.
   *
   * `reload-notice.test.ts` covers the decision thoroughly as a pure function.
   * What it cannot see is whether `init` calls it and prints the result, and
   * that is where this feature fails silently: a dropped `console.log` or a
   * swapped field leaves every unit test green while the user is told nothing
   * and their agent keeps serving the previous skills.
   */
  describe("the global trust entry", () => {
    let home: string;
    // A home of its own, so the run never reads the real user settings.
    const run = (...args: string[]) =>
      execFileAsync("node", [binPath, "init", `--dir=${cwd}`, ...args], {
        env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: "" },
      });
    const userSettings = () => join(home, ".claude", "settings.json");

    beforeEach(async () => {
      home = await mkdtemp(join(tmpdir(), "taskless-init-home-"));
      await mkdir(join(cwd, ".claude"), { recursive: true });
    });

    afterEach(async () => {
      await rm(home, { recursive: true, force: true });
    });

    it("warns when it is missing and never writes it", async () => {
      await mkdir(join(home, ".claude"), { recursive: true });
      await writeFile(userSettings(), "{}\n");
      const { stdout } = await run();

      expect(stdout).toContain("autoMode.allow");
      expect(stdout).toContain("~/.claude/settings.json");
      expect(stdout).toContain("Taskless CLI:");
      expect(await readFile(userSettings(), "utf8")).toBe("{}\n");
    });

    it("creates nothing in the home directory", async () => {
      await run();

      expect(await exists(join(home, ".claude"))).toBe(false);
    });

    it("is silent once the entry is present", async () => {
      await mkdir(join(home, ".claude"), { recursive: true });
      await writeFile(
        userSettings(),
        JSON.stringify({
          autoMode: { allow: ["$defaults", GLOBAL_TRUST_ENTRY] },
        })
      );
      const { stdout } = await run();

      expect(stdout).not.toContain("autoMode.allow");
    });

    it("warns about a stale entry, reports it, and never replaces it", async () => {
      await mkdir(join(home, ".claude"), { recursive: true });
      const original = JSON.stringify({
        autoMode: { allow: ["$defaults", "Taskless CLI: x"] },
      });
      await writeFile(userSettings(), original);
      const { stdout, stderr } = await run("--json");
      const envelope = JSON.parse(stdout) as {
        globalTrust: Array<{ state: string }>;
      };

      expect(envelope.globalTrust[0]?.state).toBe("stale");
      expect(stderr).toContain("is out of date");
      expect(stderr).toContain(GLOBAL_TRUST_ENTRY);
      expect(await readFile(userSettings(), "utf8")).toBe(original);
    });

    it("reports it on the --json envelope, with the warning on stderr", async () => {
      const { stdout, stderr } = await run("--json");
      const envelope = JSON.parse(stdout) as {
        globalTrust: Array<{ harness: string; file: string; state: string }>;
      };

      expect(envelope.globalTrust).toEqual([
        {
          harness: "Claude Code",
          file: userSettings(),
          key: "autoMode.allow",
          state: "absent",
          skipped: null,
          labelled: 0,
        },
      ]);
      expect(stderr).toContain("autoMode.allow");
    });
  });

  describe("the restart-your-agents banner", () => {
    it("prints on a second install whose recorded version moved", async () => {
      // Planting an older version is what makes the next run an upgrade. The
      // build under test cannot report two versions in one process, so the
      // move is staged in the manifest rather than by installing twice.
      await installAtVersion(cwd, "0.0.1-planted");

      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
      ]);

      expect(stdout).toContain("RESTART YOUR AGENTS");
      // The version it moved FROM, which is the half a reader needs to tell an
      // upgrade from a downgrade.
      expect(stdout).toContain("0.0.1-planted");
    });

    it("stays quiet on a first install", async () => {
      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
      ]);

      expect(stdout).not.toContain("RESTART YOUR AGENTS");
    });

    it("stays quiet when the recorded version did not move", async () => {
      // The re-run case. A banner here would appear on every ordinary install
      // and train people to scroll past it.
      await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);

      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
      ]);

      expect(stdout).not.toContain("RESTART YOUR AGENTS");
    });
  });

  // #554: a worktree is built from commits, and `init` commits nothing, so an
  // agent that opens one straight after `init` gets no Taskless at all.
  describe("the commit-before-your-agent banner", () => {
    it("says a commit is owed, above the onboarding trailer, without listing files", async () => {
      await git(cwd, "init", "-q");
      await mkdir(join(cwd, ".claude"), { recursive: true });

      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
      ]);

      expect(stdout).toContain("COMMIT BEFORE YOU START YOUR AGENT");
      const boxed = boxedText(stdout);
      expect(boxed).toContain(
        "agents that work in worktrees won't see uncommitted files."
      );
      expect(boxed).not.toContain(".claude/skills/taskless");
      expect(stdout.indexOf("COMMIT BEFORE YOU START YOUR AGENT")).toBeLessThan(
        stdout.indexOf(ONBOARD_PROMPT)
      );
    });

    it("prints again when init edits a file that was committed", async () => {
      await git(cwd, "init", "-q");
      await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);
      await git(cwd, "add", "-A");
      await git(cwd, "commit", "-q", "-m", "install");
      await installAtVersion(cwd, "0.0.1-planted");
      await git(cwd, "commit", "-q", "-am", "plant");

      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
      ]);

      expect(stdout).toContain("COMMIT BEFORE YOU START YOUR AGENT");
    });

    it("stays quiet once everything init wrote is committed", async () => {
      await git(cwd, "init", "-q");
      await execFileAsync("node", [binPath, "init", `--dir=${cwd}`]);
      await git(cwd, "add", "-A");
      await git(cwd, "commit", "-q", "-m", "install");

      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
      ]);

      expect(stdout).not.toContain("COMMIT BEFORE YOU START YOUR AGENT");
    });

    it("stays quiet outside a git repository", async () => {
      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
      ]);

      expect(stdout).not.toContain("COMMIT BEFORE YOU START YOUR AGENT");
    });

    it("leaves the --json envelope as the only thing on stdout", async () => {
      await git(cwd, "init", "-q");

      const { stdout } = await execFileAsync("node", [
        binPath,
        "init",
        `--dir=${cwd}`,
        "--json",
      ]);

      expect(() => JSON.parse(stdout) as unknown).not.toThrow();
    });
  });
});
