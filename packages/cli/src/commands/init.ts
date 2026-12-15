import { join, resolve } from "node:path";
import process from "node:process";
import { defineCommand } from "citty";

import { ensureSchema } from "../filesystem/directory";
import {
  applyInstallPlan,
  buildInstallPlan,
  DEFAULT_SHIM_DIR,
  detectSelectedDirectories,
  detectTools,
  getEmbeddedSkills,
} from "../install/install";
import { getMandatorySkillNames } from "../install/catalog";
import type { InstallMode, InstallState } from "../install/state";
import {
  buildLauncherInvocation,
  describeLauncherWrite,
  describeRetired,
  type LauncherWrite,
} from "../install/launcher";
import { getReloadNotice, versionMoved } from "../install/reload-notice";
import { getUpgradeTrailer } from "../install/upgrade-trailer";
import {
  findCliPins,
  getPinnedCliNotice,
  type PinnedCli,
} from "../install/pinned-cli";
import {
  describePermissionEdits,
  syncPermissions,
  type PermissionEdit,
} from "../install/permissions";
import {
  globalTrustWarnings,
  syncGlobalTrust,
  type GlobalTrustOutcome,
} from "../install/global-trust";
import { readInstallState } from "../install/state";
import { getUncommittedInstallNotice } from "../install/uncommitted";
import {
  describeToolIgnores,
  findToolIgnores,
  type ToolIgnore,
} from "../install/tool-ignores";
import {
  getTelemetry,
  isTelemetryEnabled,
  TELEMETRY_NOTICE,
} from "../telemetry";
import { getCliVersion } from "../wizard/intro";

import { getOnboardTrailer } from "./onboard";
import { fetchedPieces, getServedRecipeText } from "../prompts/recipes";
import {
  detectCliInvocation,
  getCliPrefix,
  processLauncherContext,
} from "../util/package-manager";
import {
  pathExists,
  recordReconciliation,
  stampRulelessProject,
} from "../rules/reconcile-marker";
import { readManifest } from "../filesystem/manifest";
import type { MigrationReport } from "../filesystem/migrate";
import {
  getReconcileNotice,
  reconcileReport,
  reconcileStatus,
  type ReconcileStatus,
} from "../rules/reconcile-status";
import { TASKLESS_DIRECTORY } from "../rules/vale/formats";
import { CLIError } from "../util/cli-error";
import { getWizardHint, shouldLaunchWizard } from "../util/interactive";
import { buildInvocation } from "../util/invocation";
import { isLocalMode, localModeFlags } from "../util/local-flag";
import { makeErrorEnvelope } from "../types/errors";

export const initCommand = defineCommand({
  meta: {
    name: "init",
    description: "Install or update Taskless skills",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    json: {
      type: "boolean",
      description:
        "Emit the install result as JSON, including what a migration moved",
      default: false,
    },
    ...localModeFlags(
      "Accepted for compatibility; init has no auth dependency"
    ),
  },
  // `init` is the batch install in every context: an agent, a script, a CI
  // job, and a person upgrading without prompts all run the same thing. The
  // wizard is reached only by a bare invocation in a TTY (see `index.ts`).
  //
  // `--no-interactive` used to select this path and is no longer defined.
  // citty passes an undefined flag through without complaint, so a script
  // that still spells it out gets exactly this behaviour.
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());
    const telemetry = await getTelemetry(cwd);

    // Under `--json`, a failure has to reach stdout as an envelope like every
    // other machine-readable command's does. It did not: a throwing migration
    // left stdout completely empty and put prose on stderr, so a consumer that
    // parses stdout saw nothing at all and had only the exit code to go on.
    // `update` has carried the envelope for its own failures all along
    // (`makeErrorEnvelope` below); this is the same shape, not a second one.
    //
    // The rethrow is what keeps this from becoming a swallow: `reported`
    // suppresses the top-level handler's stderr print (the envelope is the
    // report) while the throw still sets the exit code and gives telemetry the
    // failure to classify. Carrying the original `code` through means
    // `SCAFFOLD_CONFLICT` is still what `cli_error` records.
    let result: Awaited<ReturnType<typeof runNonInteractive>>;
    try {
      result = await runNonInteractive(cwd, { json: args.json });
    } catch (error) {
      if (!args.json) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const code =
        error instanceof CLIError && error.code ? error.code : "INTERNAL_ERROR";
      console.log(JSON.stringify(makeErrorEnvelope(code, message)));
      throw new CLIError(
        message,
        error instanceof CLIError ? error.code : undefined,
        {
          reported: true,
        }
      );
    }
    const telemetryEnabled = await isTelemetryEnabled(cwd);
    if (args.json) {
      console.log(
        JSON.stringify({
          success: true,
          // `null` rather than absent when nothing was recorded, so a consumer
          // reads "fresh project" as a value and never has to probe for a key.
          cliVersion: {
            previous: result.previousCliVersion ?? null,
            installed: result.cliVersion,
          },
          // The per-target summary the human path prints. It used to go to
          // stderr under `--json` because nothing on the envelope carried it.
          targets: result.targets,
          // Derivable from `migrated` and `targets`, and included anyway: it
          // is the one value an agent gates its commit step on, and folding
          // four lists and a presence check is how a consumer gets it wrong.
          changed: result.changed,
          // Always present, empty when nothing is stale, for the same reason
          // `cliVersion.previous` is `null` rather than absent.
          pinnedCli: result.pinnedCli,
          // Every harness permission file this run created, edited, or left
          // alone, with the exact rules. Always present, empty when none.
          permissions: result.permissions,
          // Each harness whose classifier overrules a project rule, with
          // whether its user-level entry is present. Read only: the batch
          // install never writes outside the project. Empty when none apply.
          globalTrust: result.globalTrust,
          // This build's launcher and what the run did to it; `null` for a
          // build that installs none.
          launcher: result.launcher,
          // The lockfile beside the launcher, which decides what it installs;
          // `null` for a build that installs no launcher.
          lockfile: result.lockfile,
          // Another package's launcher files this run removed: a release
          // install retires the nightly's. Always present, empty when none.
          retired: result.retired,
          // The ignore entries each detected formatter and linter still needs
          // for Taskless's files. Always present, empty when none.
          ignores: result.ignores,
          // Always present, so the agent can tell the user telemetry is on
          // and how to turn it off; the human path prints the notice instead.
          telemetry: { enabled: telemetryEnabled },
          // Whether the rules need `update --rules`, on every run rather
          // than only on a version move. The shape `info --json` reports as
          // `rules.reconcile` and `update --json` as `reconcile`.
          reconcile: reconcileReport(result.rules),
          // Absent when nothing ran, so a caller distinguishes "the tree was
          // rewritten" from "nothing happened" by presence, never by reading
          // empty arrays out of it.
          ...(result.migrated === undefined
            ? {}
            : { migrated: result.migrated }),
        })
      );
    } else {
      // First among the trailing notices, directly after the summary: a
      // reload, and anything the onboarding line proposes, come after the
      // upgrade is understood. The onboarding trailer stays the final line.
      const upgradeTrailer = getUpgradeTrailer({
        changedDirectories: result.targets
          .filter((target) => targetChanged(target))
          .map((target) => target.dir),
        migrated: result.migrated !== undefined,
        previousCliVersion: result.previousCliVersion,
        cliVersion: result.cliVersion,
        // The launcher this install just wrote, not the npx that ran it:
        // npx is for installing and upgrading, and `update` runs as the
        // version the project now records. A build with no launcher names
        // the invocation the person used.
        invocation: buildLauncherInvocation() ?? getCliPrefix(),
        reconcileDue: result.rules.required,
      });
      if (upgradeTrailer !== undefined) {
        console.log(upgradeTrailer);
      }
      // Not gated on the run having changed anything, like the pin notice
      // below. Between two nightlies, or on a re-run after an upgrade nobody
      // reconciled, nothing moves and `check` still refuses.
      const reconcileNotice = getReconcileNotice(
        result.rules,
        buildLauncherInvocation() ?? getCliPrefix()
      );
      if (reconcileNotice !== undefined) {
        console.log(reconcileNotice);
      }
      // Not gated on the run having changed anything. A re-install that wrote
      // nothing still leaves the pin and the project disagreeing, and this is
      // the one place that looks.
      const pinnedNotice = getPinnedCliNotice(
        result.pinnedCli,
        result.cliVersion,
        { migrated: result.migrated }
      );
      if (pinnedNotice !== undefined) {
        console.log(pinnedNotice);
      }
      if (result.reloadNotice !== undefined) {
        console.log(result.reloadNotice);
      }
      // Only where the wizard could have run: `init` never prompts, and a
      // person who ran it from a terminal may have wanted the wizard back.
      if (
        shouldLaunchWizard({
          stdoutIsTTY: process.stdout.isTTY,
          stdinIsTTY: process.stdin.isTTY,
          ci: process.env.CI,
        })
      ) {
        console.log(getWizardHint(getCliPrefix()));
      }
      // Above the commit notice: an ignore entry added now goes in the same
      // commit as the install.
      const ignoreNotice = describeToolIgnores(result.ignores);
      if (ignoreNotice !== undefined) {
        console.log(ignoreNotice);
      }
      if (telemetryEnabled) {
        console.log(TELEMETRY_NOTICE);
      }
      // Directly above the onboarding line, which is what sends a person to
      // their agent: the commit has to happen before that, not after.
      if (result.uncommittedNotice !== undefined) {
        console.log(result.uncommittedNotice);
      }
      console.log(getOnboardTrailer());
    }
    // Concrete state event: skills/commands were installed (non-interactive).
    telemetry.capture("cli_installed");
  },
});

/**
 * `update` is about the RULES, not about the installation.
 *
 * It used to mean "reinstall the skills non-interactively", which is what
 * `init` already does through the very same
 * `runNonInteractive`, and what the wizard does on any ordinary run. A second
 * name for that bought nothing, and it held a word that describes the job an
 * agent actually needs: deciding whether the rules in front of it need
 * rewriting after an engine or CLI upgrade.
 *
 * With no flags it serves the ledger recipe, so `taskless update` and
 * `taskless agent update` are the same thing. With `--rules` it stamps the
 * walk as complete.
 */
export const updateCommand = defineCommand({
  meta: {
    name: "update",
    description:
      "Learn what an upgrade changed for existing rules, or record a completed reconciliation",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    rules: {
      type: "boolean",
      description:
        "Stamp the rules as reconciled to this CLI, after completing the ledger walk",
      default: false,
    },
    json: {
      type: "boolean",
      description:
        "Output as JSON: the recipe plus where the walk starts, or the stamped result with --rules",
      default: false,
    },
    ...localModeFlags(
      "Accepted for compatibility; update has no auth dependency"
    ),
  },
  async run({ args }) {
    const cwd = resolve(args.dir ?? process.cwd());

    // No `--rules`: this is the teaching path. Serve the SAME recipe
    // `agent update` serves, from the same renderer, so the two spellings
    // cannot drift into two different sets of instructions.
    if (!args.rules) {
      const telemetry = await getTelemetry(cwd);
      // The outline `agent update` serves, so the two spellings stay one
      // text: the walk, then the sections printed on request (taskless/cli#672).
      const invocation = detectCliInvocation(processLauncherContext());
      const recipe = getServedRecipeText("update", {
        variant: isLocalMode(args) ? "local" : undefined,
        invocation,
        pieces: fetchedPieces({ invocation }),
      });
      if (recipe === undefined) {
        console.error("No `update` recipe is bundled with this CLI.");
        process.exitCode = 1;
        return;
      }
      telemetry.capture("cli_agent", { topic: "update" });

      // `--json` is honoured here too. It used to be read only on the
      // recording path, so `taskless update --json` printed plain prose and
      // gave no sign the flag had done nothing.
      //
      // The payload also carries where the walk should START, computed by the
      // CLI rather than reasoned out of the recipe's prose. Same argument as
      // `route` reading `ghOwner` from `info` instead of shelling out to git:
      // two places deriving one answer can disagree, and the one that acts on
      // it should not be the one guessing.
      if (args.json) {
        try {
          // No catch-all around the read. A missing manifest already reads as
          // an empty one; what throws is a manifest that is present and
          // unreadable, and swallowing that reported a broken project as
          // having nothing due (taskless/cli#646).
          const tasklessDirectory = join(cwd, TASKLESS_DIRECTORY);
          const { manifest } = await readManifest(tasklessDirectory);
          const status = await reconcileStatus(cwd, manifest.rules);
          // Without a project nothing is due and nothing would be rewritten.
          const project = await pathExists(tasklessDirectory);
          console.log(
            JSON.stringify({
              ok: true,
              topic: "update",
              reconciledTo: manifest.rules?.reconciledTo ?? null,
              installed: getCliVersion(),
              // `null` when there is nothing to walk: either the project has
              // never recorded a reconciliation, which is not the same as being
              // behind, or it is already current.
              // Without a project there is nothing to walk either, so this
              // agrees with `reconcile.required` below.
              walk: project ? status.walk : null,
              // Whether to finish with `update --rules`, which a null `walk`
              // does not settle: an engine bump between two nightlies of one
              // release has no ledger section and still trips the engine gate.
              reconcile: reconcileReport(
                project
                  ? status
                  : {
                      ...status,
                      required: false,
                      engines: [],
                      enginesAhead: [],
                      ruleMigrations: [],
                    }
              ),
              // The rewrites `update --rules` will apply before it stamps, so
              // the walk can tell its reader what it does not need to do by
              // hand. Also on `reconcile`; kept here for callers that read it
              // from before `reconcile` existed.
              ruleMigrations: project ? status.ruleMigrations : [],
              recipe,
            })
          );
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          const code =
            error instanceof CLIError && error.code
              ? error.code
              : "INTERNAL_ERROR";
          console.log(JSON.stringify(makeErrorEnvelope(code, message)));
          process.exitCode = 1;
        }
        return;
      }

      console.log(recipe.trimEnd());
      return;
    }

    const telemetry = await getTelemetry(cwd);
    try {
      // Rule migrations rewrite files where the CURRENT layout puts them, so
      // a scaffold that is behind has to be migrated first. Checked here and
      // not in `recordReconciliation`, because `migrate` imports the marker.
      await ensureSchema(cwd, "refuse");
      const result = await recordReconciliation(cwd);
      if (args.json) {
        console.log(JSON.stringify({ ok: true, ...result }));
      } else {
        console.log(
          result.previous === undefined
            ? `Rules reconciled to ${result.reconciledTo} (ast-grep ${result.engines.sg}, Vale ${result.engines.vale}).`
            : `Rules reconciled to ${result.reconciledTo}, was ${result.previous} (ast-grep ${result.engines.sg}, Vale ${result.engines.vale}).`
        );
        for (const migration of result.migrated) {
          console.log(
            `${migration.summary} (${migration.engine} ${migration.engineVersion}): ` +
              (migration.files.length === 0
                ? "no rule needed it."
                : `rewrote ${migration.files.join(", ")}.`)
          );
        }
      }
      telemetry.capture("cli_rules_reconciled");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code =
        error instanceof CLIError && error.code ? error.code : "INTERNAL_ERROR";
      if (args.json) {
        console.log(JSON.stringify(makeErrorEnvelope(code, message)));
      } else {
        console.error(message);
      }
      process.exitCode = 1;
    }
  },
});

/** One install target's outcome, in the shape the `--json` envelope carries. */
interface TargetOutcome {
  dir: string;
  mode: InstallMode;
  writtenSkills: string[];
  removedSkills: string[];
  removedCommands: string[];
}

function targetChanged(target: TargetOutcome): boolean {
  return (
    target.writtenSkills.length > 0 ||
    target.removedSkills.length > 0 ||
    target.removedCommands.length > 0
  );
}

async function runNonInteractive(
  cwd: string,
  options: { json?: boolean } = {}
): Promise<{
  reloadNotice: string | undefined;
  /** What a commit has to carry before a worktree can see this install. */
  uncommittedNotice: string | undefined;
  migrated: MigrationReport | undefined;
  previousCliVersion: string | undefined;
  cliVersion: string;
  targets: TargetOutcome[];
  /** Whether a migration ran or any target wrote or removed anything. */
  changed: boolean;
  /** This build's launcher, or `null` for a build that has none. */
  launcher: LauncherWrite | null;
  /** The lockfile beside the launcher, or `null` when there is none. */
  lockfile: LauncherWrite | null;
  /** Another package's launcher files this run removed. */
  retired: string[];
  /** Pins in `package.json`, CI, or hooks that run an older CLI than this. */
  pinnedCli: PinnedCli[];
  /** Harness permission files this run created, edited, or left alone. */
  permissions: PermissionEdit[];
  /** User-level trust entries, read and never written. */
  globalTrust: GlobalTrustOutcome[];
  /** Whether the rules need `update --rules`, read after any stamp. */
  rules: ReconcileStatus;
  /** Ignore entries the project's formatter and linters still need. */
  ignores: ToolIgnore[];
}> {
  // Under `--json`, stdout carries only the envelope printed by the caller.
  // This per-target summary is not on that envelope (it is finer-grained than
  // `migrated`), so rather than drop it, it goes to
  // stderr — visible to a person watching the terminal, invisible to a
  // machine consumer parsing stdout.
  const log = options.json ? console.error : console.log;
  // `init` is now the ONLY command that migrates, so it is the only one that
  // can report what a migration moved. `check`, `validate` and `verify` used to
  // carry this on their own envelopes and refuse rather than migrate now, so
  // the field followed the behaviour rather than being dropped.
  //
  // The migration notice is suppressed entirely under `--json`, rather than
  // moved to stderr like the per-target summary above: unlike that summary,
  // this information IS already on the envelope, as `migrated`, so printing
  // it a second time would just be noise. This is the actual `validate`/`verify`
  // convention (`verify.ts`'s `onNotice: (message) => { if (!json)
  // console.error(message); }`), and the case `EnsureOptions.onNotice`'s own
  // doc comment describes: "callers that emit `--json` should pass a
  // callback that suppresses output under that flag: the same information is
  // on the envelope's `migrated` field". Omitting `onNotice` here, as before,
  // left it on the default fallback (unconditional `console.error`), which
  // never corrupts stdout but doesn't suppress the duplicate under `--json`
  // either — the gap a reviewer of this PR caught.
  //
  // Under the version-mismatch override an AHEAD scaffold passes here, and the
  // install below still writes into its manifest. That is deliberate: every
  // manifest write merges over the raw object, so `version` and any field this
  // CLI does not know survive, and the override is an explicit request to
  // proceed (this repository's `pnpm cli` sets it on every run).
  const { migrated } = await ensureSchema(cwd, "migrate", {
    onNotice: (message: string) => {
      if (!options.json) console.error(message);
    },
  });
  await stampRulelessProject(cwd);

  const allSkills = getEmbeddedSkills();
  const mandatoryNames = new Set(getMandatorySkillNames());
  const skills = allSkills.filter((s) => mandatoryNames.has(s.name));

  const detected = await detectTools(cwd);
  const selectedDirectories = await detectSelectedDirectories(cwd);
  const plan = buildInstallPlan(selectedDirectories, skills);

  // Read BEFORE applying: `applyInstallPlan` records the new version, so
  // afterwards there is nothing left to compare against.
  const previousState = await readInstallState(cwd);
  const previousCliVersion = previousState.cliVersion;
  const cliVersion = getCliVersion();
  const result = await applyInstallPlan(cwd, plan, { cliVersion });
  const reloadNotice = getReloadNotice({ previousCliVersion, cliVersion });

  if (detected.length === 0) {
    log(`No tools detected. Using fallback: ${DEFAULT_SHIM_DIR}/`);
  }

  const skillsByTarget = groupValuesByTarget(
    result.writtenSkills.map((entry) => ({
      target: entry.target,
      value: entry.skill,
    }))
  );
  const removedSkillsByTarget = groupValuesByTarget(
    result.removedSkills.map((entry) => ({
      target: entry.target,
      value: entry.skill,
    }))
  );
  const removedCommandsByTarget = groupValuesByTarget(
    result.removedCommands.map((entry) => ({
      target: entry.target,
      value: entry.command,
    }))
  );

  const targets: TargetOutcome[] = [];
  for (const target of plan.targets) {
    const writtenSkills = skillsByTarget.get(target.dir) ?? [];
    const removedSkills = removedSkillsByTarget.get(target.dir) ?? [];
    const removedCommands = removedCommandsByTarget.get(target.dir) ?? [];
    const noun = target.mode === "canonical" ? "canonical file" : "stub";
    const outcome: TargetOutcome = {
      dir: target.dir,
      mode: target.mode,
      writtenSkills,
      removedSkills,
      removedCommands,
    };
    targets.push(outcome);

    if (!targetChanged(outcome)) {
      log(`${target.label} (${target.dir}/): up to date`);
      continue;
    }

    log(
      `${target.label} (${target.dir}/): wrote ${String(writtenSkills.length)} skill ${noun}(s)`
    );
    for (const name of writtenSkills) {
      log(`  - ${name}`);
    }
    if (removedSkills.length > 0) {
      log(`  removed ${String(removedSkills.length)} obsolete skill(s):`);
      for (const name of removedSkills) {
        log(`    - ${name}`);
      }
    }
    if (removedCommands.length > 0) {
      log(`  removed ${String(removedCommands.length)} obsolete command(s):`);
      for (const name of removedCommands) {
        log(`    - ${name}`);
      }
    }
  }

  const { launcher, lockfile, retired } = result;
  for (const write of [launcher, lockfile]) {
    if (write !== null && write.state !== "unchanged") {
      log(describeLauncherWrite(write));
    }
  }
  for (const path of retired) log(describeRetired(path));

  const selected = plan.targets
    .filter((target) => target.mode === "reference")
    .map((target) => target.dir);
  const permissions = await syncPermissions(cwd, {
    selected,
    codex: detected.some((tool) => tool.name === "Codex"),
    invocation: buildInvocation(),
    launcher: buildLauncherInvocation(),
    write: true,
  });
  for (const line of describePermissionEdits(permissions)) log(line);

  // Only the wizard, with a person there to confirm it, writes outside the
  // project. An agent or a script running `init` would otherwise be widening
  // its own classifier's trust, which is the one thing it must not do.
  const globalTrust = await syncGlobalTrust({ selected, write: false });
  for (const warning of globalTrustWarnings(globalTrust, getCliPrefix())) {
    log(warning);
  }

  // Read after `stampRulelessProject`, so a project with no rules reports
  // nothing due.
  const { manifest } = await readManifest(join(cwd, TASKLESS_DIRECTORY));
  const rules = await reconcileStatus(cwd, manifest.rules);

  return {
    reloadNotice,
    // Read after every write above, so it lists what this run left behind.
    uncommittedNotice: await getUncommittedInstallNotice(cwd, plan),
    migrated,
    previousCliVersion,
    cliVersion,
    targets,
    permissions,
    globalTrust,
    launcher,
    lockfile,
    retired,
    // A version move rewrites `install.cliVersion` in the manifest, which is
    // a tracked file, so it is a change even when every skill byte matched.
    changed:
      migrated !== undefined ||
      targets.some((target) => targetChanged(target)) ||
      permissions.some((edit) => edit.skipped === null) ||
      [launcher, lockfile].some(
        (write) => write !== null && write.state !== "unchanged"
      ) ||
      retired.length > 0 ||
      launcherVersionMoved(previousState, result.state) ||
      versionMoved({ previousCliVersion, cliVersion }),
    pinnedCli: await findCliPins(cwd, cliVersion, { migrated }),
    rules,
    ignores: await findToolIgnores(cwd, plan),
  };
}

function groupValuesByTarget(
  entries: Array<{ target: string; value: string }>
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const { target, value } of entries) {
    const list = map.get(target) ?? [];
    list.push(value);
    map.set(target, list);
  }
  return map;
}

/**
 * Whether this run moved a launcher's recorded version. It lives in the
 * tracked manifest, so it is a change even when no file bytes moved.
 */
function launcherVersionMoved(
  previous: InstallState,
  next: InstallState
): boolean {
  const before = previous.launchers ?? {};
  const after = next.launchers ?? {};
  return Object.entries(after).some(
    ([name, version]) => before[name] !== version
  );
}
