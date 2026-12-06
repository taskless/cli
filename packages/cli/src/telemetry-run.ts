import { resolve } from "node:path";
import process from "node:process";

import type { TelemetryClient } from "./telemetry";
import { splitRawArguments } from "./util/argv";
import { CLIError } from "./util/cli-error";

/**
 * Top-level commands whose second positional is a verb worth keeping in the
 * cli_run `command` property: `rule create` and `rule improve` are different
 * actions, and so are `feedback send` and `feedback dismiss` (send can fail
 * with INVALID_INPUT, dismiss cannot).
 */
const VERB_COMMANDS = new Set(["rule", "feedback"]);

/**
 * Derive the cli_run `command` property from the raw argv. Flags (and the
 * value after `-d`/`--dir`) are skipped; the first positional is the command,
 * and `rule` and `feedback` keep their subcommand (e.g. `rule create`,
 * `feedback send`) since that distinction is meaningful. `agent`'s topic is
 * recorded separately on cli_agent, so the command for an agent invocation is
 * just `agent`.
 */
export function resolveCommandName(rawArguments: string[]): string {
  const { positionals } = splitRawArguments(rawArguments);

  if (positionals.length === 0) return "(default)";
  const top = positionals[0]!;
  if (VERB_COMMANDS.has(top) && positionals[1])
    return `${top} ${positionals[1]}`;
  return top;
}

/** Resolve the working directory from `-d`/`--dir`, defaulting to cwd. */
export function resolveCwd(rawArguments: string[]): string {
  // `--dir=<path>` is the only spelling; the entry point refuses `-d` and a
  // bare `--dir` before a command runs. Stops at `--`, after which a token
  // reading `--dir=x` is a path.
  for (const argument of rawArguments) {
    if (argument === "--") break;
    if (argument.startsWith("--dir=")) {
      return resolve(argument.slice("--dir=".length));
    }
  }
  return process.cwd();
}

export interface RunContext {
  command: string;
  success: boolean;
  durationMs: number;
  /** Resolved fresh at emission time (see resolveRunIdentity) so auth-changing
   * commands report post-invocation state. */
  anonymous: boolean;
  loggedIn: boolean;
  /** The thrown error, if the command threw. */
  error?: unknown;
}

/**
 * Emit the per-invocation telemetry: a single `cli_run` denominator event
 * (always), preceded by `cli_error` only when the command threw. The CLI
 * version is NOT added here — it rides on the standard `cliVersion` property
 * the telemetry client attaches to every event.
 */
export function emitRunEvents(
  telemetry: Pick<TelemetryClient, "capture">,
  context: RunContext
): void {
  // cli_error fires only for a thrown failure (with a known CLIErrorCode when
  // available). A failure signalled purely via process.exitCode (the command
  // printed its own error) is captured by cli_run's success:false — emitting
  // cli_error there would mislabel it INTERNAL_ERROR.
  if (context.error !== undefined) {
    const code =
      context.error instanceof CLIError && context.error.code
        ? context.error.code
        : "INTERNAL_ERROR";
    telemetry.capture("cli_error", { command: context.command, code });
  }

  telemetry.capture("cli_run", {
    command: context.command,
    success: context.success,
    durationMs: context.durationMs,
    anonymous: context.anonymous,
    loggedIn: context.loggedIn,
  });
}
