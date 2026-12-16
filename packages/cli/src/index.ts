import { existsSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

import { defineCommand, runCommand, showUsage } from "citty";
import { z } from "zod";

import { createAgentCommand } from "./commands/agent";
import { astCommand } from "./commands/ast";
import { authCommand } from "./commands/auth";
import { checkCommand } from "./commands/check";
import { detectCommand } from "./commands/detect";
import { feedbackCommand } from "./commands/feedback";
import { initCommand, updateCommand } from "./commands/init";
import { validateCommand, verifyCommand } from "./commands/verify";
import { infoCommand } from "./commands/info";
import { type SubcommandName } from "./commands/names";
import { onboardCommand } from "./commands/onboard";
import { reportCommand } from "./commands/report";
import { ruleCommand } from "./commands/rules";
import { shareCommand } from "./commands/share";
import {
  getTelemetry,
  resolveRunIdentity,
  shutdownTelemetry,
} from "./telemetry";
import { emitRunEvents, resolveCommandName, resolveCwd } from "./telemetry-run";
import { runWizard } from "./wizard";
import { hasHelpFlag, hasVersionFlag, splitRawArguments } from "./util/argv";
import {
  nonInteractivePreamble,
  shouldLaunchWizard,
  wizardBlocker,
} from "./util/interactive";
import { unknownCommandMessage } from "./util/unknown-command";
import { spacedValueFlagMessage } from "./util/value-flags";
import { showResolvedUsage } from "./util/help";
import { getCliPrefix } from "./util/package-manager";
import { CLIError } from "./util/cli-error";
import { buildLauncherInvocation } from "./install/launcher";
import { requireRecordedVersion } from "./install/version-gate";
import { writeJsonError } from "./types/errors";

// zod registers its English messages as a side effect of importing "zod", but
// its package.json declares `"sideEffects": false`, so the bundler drops that
// registration from dist/. Every issue then reads a bare "Invalid input", with
// no "expected string, received undefined" to say what was wrong.
z.config(z.locales.en());

// `satisfies` against the name list (minus `agent`, which is constructed from
// this record below) is what keeps `SUBCOMMAND_NAMES` honest: adding a command
// here without naming it there — or naming one there that is never registered —
// fails typecheck instead of quietly drifting away from every consumer that
// reads the list.
const subCommands = {
  init: initCommand,
  update: updateCommand,
  info: infoCommand,
  detect: detectCommand,
  ast: astCommand,
  check: checkCommand,
  feedback: feedbackCommand,
  auth: authCommand,
  onboard: onboardCommand,
  report: reportCommand,
  rule: ruleCommand,
  share: shareCommand,
  validate: validateCommand,
  verify: verifyCommand,
} satisfies Record<Exclude<SubcommandName, "agent">, unknown>;

const agentCommand = createAgentCommand(subCommands);

const main = defineCommand({
  meta: {
    name: "taskless",
    version: __VERSION__,
    description: "Taskless CLI",
  },
  args: {
    dir: {
      type: "string",
      description: "Set the working directory (--dir=<path>)",
    },
    json: {
      type: "boolean",
      description: "Output as JSON",
      default: false,
    },
    "allow-version-mismatches": {
      type: "boolean",
      description:
        "Proceed when .taskless/ is newer than this CLI understands (skips migrations)",
      default: false,
    },
    // Listed so `--help` documents it; the flag itself is intercepted before
    // dispatch (see the entry below) and never reaches a run handler.
    version: {
      type: "boolean",
      alias: "v",
      description: "Print the version and exit",
      default: false,
    },
  },
  subCommands: {
    ...subCommands,
    agent: agentCommand,
  } satisfies Record<SubcommandName, unknown>,
  async run({ rawArgs, cmd }) {
    // citty always calls the parent's run handler, even after a subcommand.
    // Only take action when no positional args (i.e. no subcommand) were
    // provided. A flag's value is inside its token (`--dir=<path>`), so it is
    // never mistaken for a positional.
    const { positionals, flags } = splitRawArguments(rawArgs);
    if (positionals.length > 0) {
      return;
    }

    // Only delegate to `init` when the only flags present are ones init
    // also understands (`--dir=<path>`). `--json`, a bare `--`, and any
    // unknown flags should fall through to citty's default help instead of
    // silently launching the wizard. (`--help`/`-h` and `--version`/`-v`
    // never reach here — they are intercepted before dispatch below.)
    // Compared by name before any `=`.
    const onlyInitFlags = flags.every(
      (flag) => flag.split("=", 1)[0] === "--dir"
    );
    if (!onlyInitFlags) {
      await showUsage(cmd);
      return;
    }

    // TTY → run the interactive wizard. Non-TTY → print a short preamble
    // explaining the context and then delegate to `agent` so agents and
    // pipes see the topic index.
    //
    // The wizard is reached from HERE and nowhere else. `init` is the batch
    // path in every context, so a bare invocation is the only spelling that
    // prompts, and it calls the wizard rather than `init`. The guard carries
    // the `CI` check `init` used to apply, since a pseudo-terminal in CI is
    // still nobody to answer a prompt.
    const context = {
      stdoutIsTTY: process.stdout.isTTY,
      stdinIsTTY: process.stdin.isTTY,
      ci: process.env.CI,
    };
    if (shouldLaunchWizard(context)) {
      const result = await runWizard({ cwd: resolveCwd(rawArgs) });
      if (result.status === "cancelled") {
        process.exitCode = 1;
      }
      return;
    }

    const prefix = getCliPrefix();
    // Recipes come from the version the project records, so a project with a
    // launcher is sent to it. Only the install goes through npx.
    const launcher = buildLauncherInvocation();
    const recipes =
      launcher !== undefined && existsSync(join(resolveCwd(rawArgs), launcher))
        ? launcher
        : prefix;
    console.error(
      nonInteractivePreamble({
        blocker: wizardBlocker(context) ?? "no-tty",
        ci: context.ci,
        prefix,
        recipes,
      })
    );
    // Forward the parent's rawArgs (e.g. `--dir=<path>`) so the agent command
    // doesn't mis-parse them as positional topic names.
    await runCommand(agentCommand, { rawArgs: ["agent", ...rawArgs] });
  },
});

/**
 * The version-pin gate, rendered the way the subcommand would render it: a
 * JSON envelope on stdout under `--json`, prose on stderr otherwise.
 */
async function requireRecordedVersionForRun(
  rawArguments: string[]
): Promise<void> {
  const { positionals } = splitRawArguments(rawArguments);
  try {
    await requireRecordedVersion(
      resolveCwd(rawArguments),
      positionals[0],
      rawArguments
    );
  } catch (error) {
    if (
      error instanceof CLIError &&
      error.code !== undefined &&
      rawArguments.includes("--json")
    ) {
      writeJsonError(error.code, error.message);
      process.exitCode = 1;
      throw new CLIError(error.message, error.code, { reported: true });
    }
    throw error;
  }
}

/**
 * Refuse a command the CLI does not have: one JSON envelope on stdout under
 * `--json`, otherwise the reason on stderr and the usage of the command that
 * was reached on stdout. Thrown with its code, so `cli_error` records a usage
 * error rather than an internal one.
 */
async function requireKnownCommand(rawArguments: string[]): Promise<void> {
  const message = await unknownCommandMessage(main, rawArguments);
  if (message === undefined) return;
  if (rawArguments.includes("--json")) {
    writeJsonError("INVALID_INPUT", message);
  } else {
    console.error(`Error: ${message}`);
    await showResolvedUsage(main, rawArguments);
  }
  process.exitCode = 1;
  throw new CLIError(message, "INVALID_INPUT", { reported: true });
}

// main loop to run cli and make every attempt to shut down gracefully
// Every flag value is inside its token (`--dir=<path>`), so citty's subcommand
// resolution, which takes the first token not starting with `-`, never mistakes
// a value for a command name. The other spelling is refused below.
const rawArguments = process.argv.slice(2);
const runCwd = resolveCwd(rawArguments);
const startedAt = Date.now();
// Resolve identity at invocation START so cli_run reports who *initiated* the
// run, not the post-command state — e.g. `auth login` run by a logged-out user
// reports loggedIn:false (the login was performed as a logged-out user).
const startIdentity = await resolveRunIdentity(runCwd);
let thrown: unknown;
try {
  // Help and version are intercepted here, before dispatch, because citty
  // implements `--help` and `--version` only in runMain — and runMain exits
  // the process on both its help and error paths, which would skip the
  // `finally` below and drop the cli_run denominator. Rendering here returns
  // normally instead. Version goes to stdout as `<version>\n` and nothing
  // else, so `taskless --version | …` sees a version and not a banner.
  if (hasHelpFlag(rawArguments)) {
    await showResolvedUsage(main, rawArguments);
  } else if (hasVersionFlag(rawArguments)) {
    process.stdout.write(`${__VERSION__}\n`);
  } else {
    // Refused before the version gate, so a malformed call is turned away
    // without reading the project.
    const spaced = await spacedValueFlagMessage(main, rawArguments);
    if (spaced === undefined) {
      await requireRecordedVersionForRun(rawArguments);
      // After the version gate: the version the project records may have a
      // command this one does not, and the gate names that version.
      await requireKnownCommand(rawArguments);
      await runCommand(main, { rawArgs: rawArguments });
    } else {
      if (rawArguments.includes("--json")) {
        writeJsonError("INVALID_INPUT", spaced);
      } else {
        console.error(`Error: ${spaced}`);
      }
      process.exitCode = 1;
    }
  }
} catch (error) {
  // CLIError = expected failure. Most throw sites (the `fail()` helpers) print
  // and set exitCode first and mark themselves `reported`; one that does not
  // still has to produce output and a non-zero exit, or the CLI exits 0 with no
  // message and the failure reads as success.
  thrown = error;
  if (error instanceof CLIError) {
    if (!error.reported) {
      console.error(`Error: ${error.message}`);
    }
    if (!process.exitCode) process.exitCode = 1;
  } else {
    process.exitCode = 1;
    console.error(error instanceof Error ? error.message : String(error));
  }
} finally {
  // cli_run is the per-invocation denominator: emitted exactly once here, on
  // both success and failure, so no command has to remember to. Telemetry is
  // best-effort and never affects the exit.
  try {
    const telemetry = await getTelemetry(runCwd);
    const success =
      thrown === undefined &&
      (process.exitCode === undefined || process.exitCode === 0);
    emitRunEvents(telemetry, {
      command: resolveCommandName(rawArguments),
      success,
      durationMs: Date.now() - startedAt,
      anonymous: startIdentity.anonymous,
      loggedIn: startIdentity.loggedIn,
      error: thrown,
    });
  } catch {
    // Telemetry failures are silent
  }
  try {
    await shutdownTelemetry();
  } catch {
    //
  }
}
