import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AST_GREP_VERSION, VALE_VERSION } from "../src/rules/capabilities";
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
    const failure = error as {
      stdout: string;
      stderr: string;
      code?: number;
    };
    return {
      stdout: failure.stdout,
      stderr: failure.stderr,
      exitCode: failure.code ?? 1,
    };
  }
}

async function runJson(args: string[]): Promise<unknown> {
  const { stdout } = await runCli(args);
  return JSON.parse(stdout) as unknown;
}

/**
 * One ledger entry as `agent update --section` prints it. `update` serves the
 * outline, which names the entries without their text (taskless/cli#672).
 */
async function ledgerSection(
  name: string
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const result = await runCli(["agent", "update", `--section=${name}`]);
  expect(result.exitCode, result.stderr).toBe(0);
  return result;
}

/**
 * The marker records that RULE CONTENT was reconciled, which nothing else in
 * the manifest does. `install.cliVersion` moves on a skills refresh and the
 * scaffold `version` moves on a layout migration, both without anyone reading
 * a rule, so neither can stand in for this.
 */
describe("recording a rules reconciliation", () => {
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "taskless-ledger-"));
    await cp(
      resolve(import.meta.dirname, "../../../.taskless"),
      join(cwd, ".taskless"),
      { recursive: true }
    );
    // The fixture is a COPY OF THIS REPOSITORY'S OWN SCAFFOLD, which is what
    // makes it realistic and also what makes it leak: whatever `rules` block
    // this repo happens to carry arrives in the fixture, and `rules` is the
    // exact thing these tests assert about. They therefore silently depended
    // on this repository never having reconciled its own rules — which stopped
    // being true the moment it did, turning a legitimate `update --rules` into
    // five failures that named the repo's marker as the received value.
    //
    // Strip it, so the starting state is decided here rather than inherited.
    // Every test below sets up whatever marker it needs.
    const manifestPath = join(cwd, ".taskless", "taskless.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<
      string,
      unknown
    >;
    delete manifest["rules"];
    // The same leak through `install`: this repository pins whichever release
    // last installed its skills, which is not the built CLI, so the
    // version-pin gate would refuse every command here.
    const install = manifest["install"] as Record<string, unknown>;
    delete install["cliVersion"];
    delete install["launchers"];
    await writeFile(manifestPath, JSON.stringify(manifest, undefined, 2));
  });

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  function rulePath(): string {
    return join(cwd, ".taskless", "rules", "sg", "syn", "syn.yml");
  }

  async function readRules(): Promise<Record<string, unknown> | undefined> {
    const raw = await readFile(join(cwd, ".taskless", "taskless.json"), "utf8");
    return (JSON.parse(raw) as { rules?: Record<string, unknown> }).rules;
  }

  async function setMarker(reconciledTo: string): Promise<void> {
    const path = join(cwd, ".taskless", "taskless.json");
    const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
      string,
      unknown
    >;
    manifest["rules"] = { reconciledTo };
    await writeFile(path, JSON.stringify(manifest, undefined, 2));
  }

  async function installedVersion(): Promise<string> {
    const result = await runCli(["info", "--json", `--dir=${cwd}`]);
    return (JSON.parse(result.stdout) as { version: string }).version;
  }

  it("records the version and the engines the rules are valid against", async () => {
    const version = await installedVersion();
    const result = await runCli(["update", "--rules", `--dir=${cwd}`]);
    expect(result.exitCode).toBe(0);

    const rules = await readRules();
    expect(rules?.reconciledTo).toBe(version);
    // Engine versions are the input a later differential needs. Recorded here
    // and nowhere else, so an upgrade cannot silently refresh them. Asserted
    // against the constants rather than as literals: this test is about the
    // marker CARRYING the engine versions, and engine-version-consistency
    // already holds the constants to the pins. A literal here was one more
    // thing a bot pin bump broke by construction (taskless/cli#368).
    expect(rules?.engines).toEqual({
      sg: AST_GREP_VERSION,
      vale: VALE_VERSION,
    });
  });

  it("reports the marker through info", async () => {
    const version = await installedVersion();
    await runCli(["update", "--rules", `--dir=${cwd}`]);

    const info = await runCli(["info", "--json", `--dir=${cwd}`]);
    const parsed = JSON.parse(info.stdout) as {
      rules: { reconciledTo: string | null };
    };
    expect(parsed.rules.reconciledTo).toBe(version);
  });

  describe("rule migrations", () => {
    beforeEach(async () => {
      await mkdir(join(cwd, ".taskless", "rules", "sg", "syn"), {
        recursive: true,
      });
      await writeFile(
        rulePath(),
        "id: syn\nlanguage: Haskell\nseverity: error\nmessage: m\nrule:\n  kind: type_synomym\n"
      );
      const manifestPath = join(cwd, ".taskless", "taskless.json");
      const manifest = JSON.parse(
        await readFile(manifestPath, "utf8")
      ) as Record<string, unknown>;
      manifest["rules"] = {
        reconciledTo: "0.11.0",
        engines: { sg: "0.45.3", vale: VALE_VERSION },
      };
      await writeFile(manifestPath, JSON.stringify(manifest, undefined, 2));
    });

    it("check refuses rules behind the bundled engine until --rules runs", async () => {
      const refused = await runCli(["check", "--json", `--dir=${cwd}`]);
      expect(refused.exitCode).not.toBe(0);
      const envelope = JSON.parse(refused.stdout) as {
        ok: boolean;
        code: string;
        message: string;
      };
      expect(envelope).toMatchObject({
        ok: false,
        code: "RULES_ENGINE_MISMATCH",
      });
      expect(envelope.message).toContain(
        `ast-grep 0.45.3 (this CLI bundles ${AST_GREP_VERSION})`
      );
      expect(envelope.message).toContain("update --rules");

      // The override runs it anyway, which is what the dev loop relies on.
      const overridden = await runCli([
        "check",
        "--json",
        "--allow-version-mismatches",
        `--dir=${cwd}`,
      ]);
      expect(overridden.stdout).not.toContain("RULES_ENGINE_MISMATCH");

      const reconciled = await runCli(["update", "--rules", `--dir=${cwd}`]);
      expect(reconciled.exitCode).toBe(0);
      const after = await runCli(["check", "--json", `--dir=${cwd}`]);
      expect(after.stdout).not.toContain("RULES_ENGINE_MISMATCH");
    });

    it("lists what --rules will rewrite before it runs", async () => {
      const result = await runCli(["update", "--json", `--dir=${cwd}`]);
      const payload = JSON.parse(result.stdout) as {
        ruleMigrations: { engine: string; engineVersion: string }[];
      };
      expect(payload.ruleMigrations).toContainEqual(
        expect.objectContaining({ engine: "sg", engineVersion: "0.50.0" })
      );
    });

    it("rewrites the rules for the engines it crosses, then stamps", async () => {
      const result = await runCli([
        "update",
        "--rules",
        "--json",
        `--dir=${cwd}`,
      ]);
      expect(result.exitCode).toBe(0);
      const payload = JSON.parse(result.stdout) as {
        migrated: { engineVersion: string; files: string[] }[];
      };
      expect(payload.migrated).toContainEqual(
        expect.objectContaining({
          engineVersion: "0.50.0",
          files: [join(".taskless", "rules", "sg", "syn", "syn.yml")],
        })
      );
      expect(await readFile(rulePath(), "utf8")).toContain(
        "kind: type_synonym"
      );
      const rules = await readRules();
      expect(rules?.engines).toEqual({
        sg: AST_GREP_VERSION,
        vale: VALE_VERSION,
      });

      // Stamped, so the next run has nothing left to apply.
      const again = await runCli([
        "update",
        "--rules",
        "--json",
        `--dir=${cwd}`,
      ]);
      expect(
        (JSON.parse(again.stdout) as { migrated: unknown[] }).migrated
      ).toEqual([]);
    });

    it("names the rewritten files on the human path", async () => {
      const result = await runCli(["update", "--rules", `--dir=${cwd}`]);
      expect(result.stdout).toContain("`type_synonym`");
      expect(result.stdout).toContain(join("sg", "syn", "syn.yml"));
    });

    it("refuses a scaffold that is behind, and rewrites nothing", async () => {
      // Rule migrations write where the CURRENT layout keeps rules.
      const manifestPath = join(cwd, ".taskless", "taskless.json");
      const manifest = JSON.parse(
        await readFile(manifestPath, "utf8")
      ) as Record<string, unknown>;
      manifest["version"] = 1;
      await writeFile(manifestPath, JSON.stringify(manifest, undefined, 2));

      const result = await runCli([
        "update",
        "--rules",
        "--json",
        `--dir=${cwd}`,
      ]);
      expect(result.exitCode).not.toBe(0);
      expect((JSON.parse(result.stdout) as { code: string }).code).toBe(
        "SCAFFOLD_MIGRATION_REQUIRED"
      );
      expect(await readFile(rulePath(), "utf8")).toContain(
        "kind: type_synomym"
      );
      const rules = await readRules();
      expect(rules?.engines).toEqual({
        sg: "0.45.3",
        vale: VALE_VERSION,
      });
    });

    it("moves a Vale rule's tests: cases into fixtures when it crosses 3.24.0", async () => {
      const ruleDirectory = join(cwd, ".taskless", "rules", "vale", "hedge");
      await mkdir(ruleDirectory, { recursive: true });
      await writeFile(
        join(ruleDirectory, "hedge.yml"),
        'extends: existence\nmessage: "x"\nlevel: warning\ntokens:\n  - perhaps\n' +
          "tests:\n  - name: flags it\n    input: Perhaps.\n    contains: x\n"
      );
      const manifestPath = join(cwd, ".taskless", "taskless.json");
      const manifest = JSON.parse(
        await readFile(manifestPath, "utf8")
      ) as Record<string, unknown>;
      manifest["rules"] = {
        reconciledTo: "0.11.0",
        engines: { sg: AST_GREP_VERSION, vale: "3.23.0" },
      };
      await writeFile(manifestPath, JSON.stringify(manifest, undefined, 2));

      const result = await runCli([
        "update",
        "--rules",
        "--json",
        `--dir=${cwd}`,
      ]);
      expect(result.exitCode).toBe(0);
      const payload = JSON.parse(result.stdout) as {
        migrated: { engineVersion: string; files: string[] }[];
      };
      expect(payload.migrated).toContainEqual(
        expect.objectContaining({
          engineVersion: "3.24.0",
          files: [
            join(
              ".taskless",
              "rules",
              "vale",
              "hedge",
              "tests",
              "fail",
              "flags-it",
              "flags-it.md"
            ),
            join(".taskless", "rules", "vale", "hedge", "hedge.yml"),
          ],
        })
      );
      expect(
        await readFile(join(ruleDirectory, "hedge.yml"), "utf8")
      ).not.toContain("tests:");
      const rules = await readRules();
      expect(rules?.engines).toEqual({
        sg: AST_GREP_VERSION,
        vale: VALE_VERSION,
      });
    });
  });

  it("refuses when there is no .taskless/ to reconcile", async () => {
    // `readManifest` tolerates a missing file but `writeManifest` does not
    // create parent directories, so this used to die on a raw ENOENT reported
    // as INTERNAL_ERROR. Checked rather than created: creating it would record
    // a reconciliation for a project that has no rules, which is the marker
    // claiming work that could not have happened.
    const empty = await mkdtemp(join(tmpdir(), "taskless-noscaffold-"));
    try {
      const result = await runCli([
        "update",
        "--rules",
        "--json",
        `--dir=${empty}`,
      ]);
      expect(result.exitCode).not.toBe(0);
      const envelope = JSON.parse(result.stdout) as {
        code: string;
        message: string;
      };
      expect(envelope.code).toBe("INVALID_INPUT");
      expect(envelope.code).not.toBe("INTERNAL_ERROR");
      expect(envelope.message).toContain("no rules to reconcile");
      // Names the command that creates `.taskless/`. "Run the CLI once" did
      // not: `check`, `validate` and `verify` refuse a missing scaffold.
      expect(envelope.message).toMatch(/ init` to set it up/);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });

  it("does not stamp a pre-existing project that never reconciled", async () => {
    // The silent skip this whole feature exists to prevent, reachable through
    // setup rather than through the walk. `init` is the documented refresh
    // path for an EXISTING project, and this fixture has rules.
    //
    // Stamping here would mark a project that has walked nothing as fully
    // reconciled and skip every ledger entry.
    const before = await runCli(["update", "--json", `--dir=${cwd}`]);
    expect(
      (JSON.parse(before.stdout) as { walk: unknown }).walk
    ).not.toBeNull();

    await runCli(["init", `--dir=${cwd}`]);

    const after = await runCli(["update", "--json", `--dir=${cwd}`]);
    const walk = (
      JSON.parse(after.stdout) as {
        walk: { from: string } | null;
      }
    ).walk;
    expect(walk).not.toBeNull();
    expect(walk?.from).toBe("0.0.0");
  });

  describe("a project with no rules", () => {
    beforeEach(async () => {
      await rm(join(cwd, ".taskless", "rules"), {
        recursive: true,
        force: true,
      });
    });

    it("is stamped by init when it never recorded a marker", async () => {
      // The ledger is about rules already here, so there is nothing to owe.
      // The wizard left projects in this state, and `agent ok` then told a
      // person who had just installed that their rules were out of date.
      await runCli(["init", `--dir=${cwd}`]);

      expect(await readRules()).toEqual({
        reconciledTo: await installedVersion(),
        engines: { sg: AST_GREP_VERSION, vale: VALE_VERSION },
      });
    });

    it("moves forward with the CLI", async () => {
      await setMarker("0.11.0");

      await runCli(["init", `--dir=${cwd}`]);

      const rules = await readRules();
      expect(rules?.["reconciledTo"]).toBe(await installedVersion());
    });

    it("is stamped despite a recorded engine ahead, since no rule uses it", async () => {
      // An engine counts as ahead only while it has rules, as in the gate.
      // Checking the recorded engines before the rules left a ruleless
      // project with a stale entry unstamped forever.
      const path = join(cwd, ".taskless", "taskless.json");
      const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
        string,
        unknown
      >;
      manifest["rules"] = {
        reconciledTo: "0.11.0",
        engines: { sg: "999.0.0", vale: VALE_VERSION },
      };
      await writeFile(path, JSON.stringify(manifest, undefined, 2));

      await runCli(["init", `--dir=${cwd}`]);

      expect(await readRules()).toEqual({
        reconciledTo: await installedVersion(),
        engines: { sg: AST_GREP_VERSION, vale: VALE_VERSION },
      });
    });

    it("keeps a marker a newer CLI wrote", async () => {
      await setMarker("999.0.0");

      await runCli(["init", `--dir=${cwd}`, "--allow-version-mismatches"]);

      const rules = await readRules();
      expect(rules?.["reconciledTo"]).toBe("999.0.0");
    });

    it("leaves a project alone once any engine holds a rule", async () => {
      const rule = join(cwd, ".taskless", "rules", "runtime", "some-rule");
      await mkdir(rule, { recursive: true });

      await runCli(["init", `--dir=${cwd}`]);

      const rules = await readRules();
      expect(rules?.["reconciledTo"]).toBeUndefined();
    });
  });

  it("reports the walk boundary on info as well, so callers agree", async () => {
    // The recipe tells an agent to read `rules.walk` from `info --json`. It
    // has to actually be there, or the guidance sends it looking for a field
    // that does not exist and back to deriving the boundary by hand.
    const result = await runCli(["info", "--json", `--dir=${cwd}`]);
    const rules = (
      JSON.parse(result.stdout) as {
        rules: { walk: { from: string } | null };
      }
    ).rules;
    expect(rules.walk?.from).toBe("0.0.0");
  });

  it("reports a walk from the baseline when no marker is recorded", async () => {
    // The behaviour that reaches existing projects: absent means "predates
    // the ledger", so every entry still applies.
    const result = await runCli(["update", "--json", `--dir=${cwd}`]);
    const payload = JSON.parse(result.stdout) as {
      reconciledTo: string | null;
      walk: { from: string; to: string } | null;
    };
    expect(payload.reconciledTo).toBeNull();
    expect(payload.walk?.from).toBe("0.0.0");
  });

  it("has nothing to walk once the rules are stamped", async () => {
    await runCli(["update", "--rules", `--dir=${cwd}`]);
    const result = await runCli(["update", "--json", `--dir=${cwd}`]);
    const payload = JSON.parse(result.stdout) as { walk: unknown };
    expect(payload.walk).toBeNull();
  });

  /**
   * Every nightly of one release reads as that release to the ledger, so a
   * project moving between two of them owes no walk. An engine bump can still
   * land between them, and the engine gate compares exact versions. `info`
   * and `update` used to say "nothing to walk" while `check` refused, so an
   * agent following the recipe stopped before `update --rules`.
   */
  describe("an engine bump with nothing to walk", () => {
    interface Reconcile {
      required: boolean;
      engines: { engine: string; recorded: string; bundled: string }[];
    }

    beforeEach(async () => {
      await mkdir(join(cwd, ".taskless", "rules", "sg", "r"), {
        recursive: true,
      });
      await writeFile(
        join(cwd, ".taskless", "rules", "sg", "r", "r.yml"),
        "id: r\nlanguage: JavaScript\nseverity: error\nmessage: m\nrule:\n  pattern: eval($A)\n"
      );
      const version = await installedVersion();
      const manifestPath = join(cwd, ".taskless", "taskless.json");
      const manifest = JSON.parse(
        await readFile(manifestPath, "utf8")
      ) as Record<string, unknown>;
      manifest["rules"] = {
        reconciledTo: version,
        engines: { sg: "0.45.3", vale: VALE_VERSION },
      };
      await writeFile(manifestPath, JSON.stringify(manifest, undefined, 2));
    });

    it("reports a reconcile as required on info and update, with no walk", async () => {
      const info = (await runJson(["info", "--json", `--dir=${cwd}`])) as {
        rules: { walk: unknown; reconcile: Reconcile };
      };
      expect(info.rules.walk).toBeNull();
      expect(info.rules.reconcile.required).toBe(true);
      expect(info.rules.reconcile.engines).toEqual([
        { engine: "sg", recorded: "0.45.3", bundled: AST_GREP_VERSION },
      ]);

      const update = (await runJson(["update", "--json", `--dir=${cwd}`])) as {
        walk: unknown;
        reconcile: Reconcile;
      };
      expect(update.walk).toBeNull();
      expect(update.reconcile.required).toBe(true);
    });

    it("has init name update --rules, on the human path and in --json", async () => {
      // A version move as well, so the upgrade trailer prints beside the
      // notice and has to leave the instruction to it.
      const manifestPath = join(cwd, ".taskless", "taskless.json");
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
        install: Record<string, unknown>;
      };
      manifest.install["cliVersion"] = "0.0.1-previous";
      await writeFile(manifestPath, JSON.stringify(manifest, undefined, 2));

      const human = await runCli(["init", `--dir=${cwd}`]);
      expect(human.exitCode).toBe(0);
      expect(human.stdout).toContain("not reconciled to this CLI");
      expect(human.stdout).toContain(
        `ast-grep moved from 0.45.3 to ${AST_GREP_VERSION}`
      );
      expect(human.stdout).toMatch(/update --rules/);
      expect(human.stdout).toContain("will refuse");

      // The upgrade trailer states the move without a second "Run update".
      expect(human.stdout).toContain("moved from 0.0.1-previous to");
      expect(human.stdout.match(/update`/g)).toHaveLength(1);

      // A re-run moves no version and still has to say it.
      const rerun = await runCli(["init", `--dir=${cwd}`]);
      expect(rerun.stdout).toContain("not reconciled to this CLI");

      const json = (await runJson(["init", "--json", `--dir=${cwd}`])) as {
        reconcile: Reconcile;
      };
      expect(json.reconcile.required).toBe(true);
      // One shape across the three commands that report it.
      const info = (await runJson(["info", "--json", `--dir=${cwd}`])) as {
        rules: { reconcile: Reconcile };
      };
      const update = (await runJson(["update", "--json", `--dir=${cwd}`])) as {
        reconcile: Reconcile;
      };
      expect(update.reconcile).toEqual(info.rules.reconcile);
      expect(json.reconcile).toEqual(info.rules.reconcile);
    });

    it("clears once update --rules records the engines", async () => {
      const reconciled = await runCli(["update", "--rules", `--dir=${cwd}`]);
      expect(reconciled.exitCode).toBe(0);
      const info = (await runJson(["info", "--json", `--dir=${cwd}`])) as {
        rules: { reconcile: Reconcile };
      };
      expect(info.rules.reconcile).toMatchObject({
        required: false,
        engines: [],
      });
      const human = await runCli(["init", `--dir=${cwd}`]);
      expect(human.stdout).not.toContain("not reconciled to this CLI");
    });
  });

  /**
   * A newer CLI reconciled these rules against newer engines. `check` refuses
   * on any difference, so `info` and `update` have to say so rather than
   * report nothing due, and `update --rules` from this older CLI must not
   * stamp its own engines over them (taskless/cli#649).
   */
  describe("engines recorded ahead of the bundled ones", () => {
    interface Reconcile {
      required: boolean;
      engines: { engine: string; recorded: string; bundled: string }[];
      enginesAhead: { engine: string; recorded: string; bundled: string }[];
    }

    beforeEach(async () => {
      await mkdir(join(cwd, ".taskless", "rules", "sg", "r"), {
        recursive: true,
      });
      await writeFile(
        join(cwd, ".taskless", "rules", "sg", "r", "r.yml"),
        "id: r\nlanguage: JavaScript\nseverity: error\nmessage: m\nrule:\n  pattern: eval($A)\n"
      );
      const version = await installedVersion();
      const manifestPath = join(cwd, ".taskless", "taskless.json");
      const manifest = JSON.parse(
        await readFile(manifestPath, "utf8")
      ) as Record<string, unknown>;
      manifest["rules"] = {
        reconciledTo: version,
        engines: { sg: "999.0.0", vale: VALE_VERSION },
      };
      await writeFile(manifestPath, JSON.stringify(manifest, undefined, 2));
    });

    it("names them on info and update while check refuses", async () => {
      const ahead = [
        { engine: "sg", recorded: "999.0.0", bundled: AST_GREP_VERSION },
      ];
      const info = (await runJson(["info", "--json", `--dir=${cwd}`])) as {
        rules: { reconcile: Reconcile };
      };
      expect(info.rules.reconcile).toMatchObject({
        required: false,
        engines: [],
        enginesAhead: ahead,
      });
      const update = (await runJson(["update", "--json", `--dir=${cwd}`])) as {
        reconcile: Reconcile;
      };
      expect(update.reconcile).toEqual(info.rules.reconcile);

      const refused = await runCli(["check", "--json", `--dir=${cwd}`]);
      expect(refused.exitCode).not.toBe(0);
      expect(refused.stdout).toContain("RULES_ENGINE_MISMATCH");
    });

    it("refuses update --rules rather than move them backwards", async () => {
      const before = await readRules();
      const result = await runCli([
        "update",
        "--rules",
        "--json",
        `--dir=${cwd}`,
      ]);
      expect(result.exitCode).toBe(1);
      const envelope = JSON.parse(result.stdout) as {
        code: string;
        message: string;
      };
      expect(envelope.code).toBe("INVALID_INPUT");
      expect(envelope.message).toContain("ast-grep 999.0.0");
      expect(await readRules()).toEqual(before);
    });

    it("does not hold up update --rules once that engine's rules are gone", async () => {
      // `reconcileStatus` reports nothing due here, because the gate only
      // compares engines with rules. `update --rules` has to agree.
      await rm(join(cwd, ".taskless", "rules", "sg"), {
        recursive: true,
        force: true,
      });
      const info = (await runJson(["info", "--json", `--dir=${cwd}`])) as {
        rules: { reconcile: Reconcile };
      };
      expect(info.rules.reconcile.enginesAhead).toEqual([]);

      const result = await runCli(["update", "--rules", `--dir=${cwd}`]);
      expect(result.exitCode).toBe(0);
    });
  });

  it("leaves install untouched, since the two namespaces drift apart", async () => {
    const before = JSON.parse(
      await readFile(join(cwd, ".taskless", "taskless.json"), "utf8")
    ) as { install?: unknown };
    await runCli(["update", "--rules", `--dir=${cwd}`]);
    const after = JSON.parse(
      await readFile(join(cwd, ".taskless", "taskless.json"), "utf8")
    ) as { install?: unknown };
    expect(after.install).toEqual(before.install);
  });
});

describe("taskless update with no flags", () => {
  it("honours --json, reporting the recipe and where the walk starts", async () => {
    // The flag used to be read only on the recording path, so this printed
    // plain prose and gave no sign it had done nothing. The walk start is
    // computed by the CLI rather than reasoned out of the recipe's prose:
    // two places deriving one answer can disagree.
    const result = await runCli(["update", "--json"]);
    expect(result.exitCode).toBe(0);
    const payload = JSON.parse(result.stdout) as {
      ok: boolean;
      topic: string;
      installed: string;
      walk: unknown;
      recipe: string;
    };
    expect(payload.ok).toBe(true);
    expect(payload.topic).toBe("update");
    expect(payload.installed).toBeTruthy();
    expect(payload.recipe).toContain("# Topic: update");
    // Run where there is no `.taskless/`, so there is nothing to walk. The
    // baseline walk for a project with no marker is asserted on a fixture
    // above ("reports a walk from the baseline when no marker is recorded").
    expect(payload.walk).toBeNull();
  });

  it("reports an unreadable manifest as an error, not as nothing due", async () => {
    // The read used to sit behind a catch-all that turned any failure into
    // "no project", so a broken manifest printed `ok: true` with nothing due
    // while `update --rules` refused the same project (taskless/cli#646).
    const cwd = await mkdtemp(join(tmpdir(), "taskless-corrupt-"));
    try {
      await mkdir(join(cwd, ".taskless"));
      await writeFile(
        join(cwd, ".taskless", "taskless.json"),
        '<<<<<<< HEAD\n{ "version": 6 }\n'
      );
      const result = await runCli(["update", "--json", `--dir=${cwd}`]);
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stdout)).toMatchObject({
        ok: false,
        code: "SCAFFOLD_MANIFEST_UNREADABLE",
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("reports nothing due where there is no .taskless/", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "taskless-empty-"));
    try {
      const result = await runCli(["update", "--json", `--dir=${cwd}`]);
      expect(result.exitCode).toBe(0);
      const payload = JSON.parse(result.stdout) as {
        ok: boolean;
        walk: unknown;
        reconcile: { required: boolean; engines: unknown[] };
        ruleMigrations: unknown[];
      };
      expect(payload.ok).toBe(true);
      expect(payload.walk).toBeNull();
      expect(payload.reconcile).toMatchObject({
        required: false,
        engines: [],
        ruleMigrations: [],
      });
      expect(payload.ruleMigrations).toEqual([]);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("serves the same ledger recipe as `agent update`", async () => {
    const direct = await runCli(["update"]);
    const viaAgent = await runCli(["agent", "update"]);
    expect(direct.exitCode).toBe(0);
    expect(direct.stdout).toContain("# Topic: update");
    // One renderer, so the two spellings cannot drift into two different sets
    // of instructions.
    expect(direct.stdout).toBe(viaAgent.stdout);
  });

  it("tells the reader the layout and the rules are different jobs", async () => {
    const result = await runCli(["update"]);
    expect(result.stdout).toContain("It is not about installing");
    expect(result.stdout).toContain("The directory is");
  });

  it("serves each ledger entry as a section, in release order", async () => {
    // The ledger is longer than one tool call shows, so the outline names its
    // entries and the walk prints them one at a time (taskless/cli#672). The
    // table of contents lists them in file order, which is release order, and
    // the walk depends on that order.
    const result = await runCli(["update"]);
    expect(result.stdout).toContain("## The ledger");
    expect(result.stdout).not.toContain("## Migrating to");
    const listed = result.stdout
      .split("\n")
      .map((line) => /^- `(migrating-to-[^`]+)`/.exec(line)?.[1])
      .filter((name): name is string => name !== undefined);
    expect(listed.slice(0, 3)).toEqual([
      "migrating-to-0-11-x",
      "migrating-to-0-11-x-continued",
      "migrating-to-0-11-2",
    ]);
    expect(listed).toContain("migrating-to-0-12-0-continued");
  });

  it("tells an author what to DO about each semantics change", async () => {
    // The section used to say "re-run your fixtures and read the findings",
    // which tells someone to look without saying what for. Both shapes were
    // measured across the two binaries, so it can name the action instead.
    const result = await ledgerSection("migrating-to-0-11-x-continued");

    // Shape 1: the rule was inert and now reports. Fixtures cannot catch it,
    // because a rule matching nothing passes its own `pass/` side.
    expect(result.stdout).toContain("silently dead and now fires");
    expect(result.stdout).toContain("read\nthem as new");

    // Shape 2: identical findings, different rendered output. Counting will
    // not surface it, so the instruction is to grep the rules.
    expect(result.stdout).toContain("will not change your finding counts");
    expect(result.stdout).toContain(
      "writing the\nleaked text into people's files"
    );

    // And the one we could not reproduce is named as such rather than
    // dressed up as guidance.
    expect(result.stdout).toContain(
      "no shape we tried reproduced a difference"
    );
  });

  it("carries the 0.11.0 ledger entry", async () => {
    // Split in two to fit one tool call: Vale first, then ast-grep.
    const first = await ledgerSection("migrating-to-0-11-x");
    expect(first.stdout).toContain("Migrating to 0.11.x");
    const result = await ledgerSection("migrating-to-0-11-x-continued");
    // The four things an author cannot discover from the diff.
    expect(result.stdout).toContain("rewriter now requires `fix`");
    expect(result.stdout).toContain("Markdown is now a language");
    expect(result.stdout).toContain("Matching semantics moved");
  });

  it("carries the 0.11.2 ledger entry", async () => {
    const result = await ledgerSection("migrating-to-0-11-2");
    expect(result.stdout).toContain("Migrating to 0.11.2");
    // The four things an author cannot discover from the diff: each is a
    // change in what an unchanged rule reports, with no error anywhere.
    expect(result.stdout).toContain("keeps its LAST assignment");
    expect(result.stdout).toContain("`metric` rule's `scope` is honored");
    expect(result.stdout).toContain("Notebooks are read cell by cell");
    expect(result.stdout).toContain("`action` name fails the run at load");
  });

  it("carries the 0.13.3 ledger entry", async () => {
    const result = await ledgerSection("migrating-to-0-13-3");
    expect(result.stdout).toContain("Migrating to 0.13.3");
    // The rename is mechanical, so the entry hands it to `update --rules`
    // rather than to the agent.
    expect(result.stdout).toContain("`type_synonym` now, not `type_synomym`");
    expect(result.stdout).toContain("`update --rules` renames it for you");
    expect(result.stdout).toContain("Do not rename it by hand");
  });

  it("carries the 0.13.9 ledger entry", async () => {
    const result = await ledgerSection("migrating-to-0-13-9");
    expect(result.stdout).toContain("Migrating to 0.13.9");
    expect(result.stdout).toContain("Vale moves from 3.27.0 to 3.29.0");
    expect(result.stdout).toContain(
      "AsciiDoc, reStructuredText and Typst are linted"
    );
  });

  it("carries the 0.14.1 ledger entry", async () => {
    const result = await ledgerSection("migrating-to-0-14-1");
    expect(result.stdout).toContain("Migrating to 0.14.1");
    expect(result.stdout).toContain("Vale moves from 3.29.0 to 3.31.0");
    expect(result.stdout).toContain("Rename it to lower case");
  });

  it("carries the 0.13.5 ledger entry", async () => {
    const result = await ledgerSection("migrating-to-0-13-5");
    expect(result.stdout).toContain("Migrating to 0.13.5");
    expect(result.stdout).toContain("Vale moves from 3.24.0 to 3.26.0");
    expect(result.stdout).toContain(
      "`.mjs`, `.cjs`, `.mts` and `.cts` are read as code"
    );
  });

  it("warns that kind: link is loud, not a silent zero-match", async () => {
    // The correction that took a verified 0.45.2 binary to establish: an
    // invalid kind aborts config parsing and takes every other rule down.
    const result = await ledgerSection("migrating-to-0-11-x-continued");
    expect(result.stdout).toContain("HARD\nCONFIG ERROR");
    expect(result.stdout).toContain("exit 8");
  });
});
