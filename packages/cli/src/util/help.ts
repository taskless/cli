import { showUsage } from "citty";
import type { ArgsDef, CommandDef, Resolvable } from "citty";

import { splitRawArguments } from "./argv";
import { getCliPrefix } from "./package-manager";

/**
 * citty only implements `--help` inside `runMain`, and `runMain`'s help path
 * calls `process.exit(0)` — which skips `finally` blocks, including the one in
 * `src/index.ts` that emits the `cli_run` telemetry denominator. So the CLI
 * keeps `runCommand` and resolves help itself, here, using citty's own
 * exported `showUsage` so no usage text is hand-written.
 *
 * citty's `resolveSubCommand` is not exported, so the walk below uses the
 * shared argv scanner, the same one every other positional question goes
 * through.
 */

/** Resolve a citty `Resolvable<T>` (value, promise, or factory) to its value. */
async function resolveValue<T>(
  value: Resolvable<T> | undefined
): Promise<T | undefined> {
  return typeof value === "function"
    ? await (value as () => T | Promise<T>)()
    : await value;
}

/**
 * The commands the positionals name, root first: `taskless auth login` is
 * `[main, auth, login]`. The first positional that is not a subcommand of the
 * command reached so far ends the walk (it is an argument, or a typo).
 *
 * Widened to `CommandDef` once: each command has its own args shape, and every
 * caller reads meta and args generically.
 */
export async function resolveCommandChain<T extends ArgsDef = ArgsDef>(
  root: CommandDef<T>,
  rawArguments: string[]
): Promise<CommandDef[]> {
  let command = root as unknown as CommandDef;
  const chain = [command];
  for (const name of splitRawArguments(rawArguments).positionals) {
    const subCommands = await resolveValue(command.subCommands);
    // An own-property test, so `constructor` is a typo and not a command.
    const child =
      subCommands && Object.hasOwn(subCommands, name)
        ? await resolveValue(subCommands[name])
        : undefined;
    if (!child) break;
    command = child;
    chain.push(command);
  }
  return chain;
}

/** The subcommands `command` defines, in the order it defines them. */
export async function subCommandNames(command: CommandDef): Promise<string[]> {
  return Object.keys((await resolveValue(command.subCommands)) ?? {});
}

/**
 * The value-taking flags of every command in `chain`, each spelled `--name`.
 * Read from the definitions, so a flag is covered the day it is declared.
 */
export async function valueFlagNames(
  chain: CommandDef[]
): Promise<Set<string>> {
  const names = new Set<string>();
  for (const command of chain) {
    const args = await resolveValue(command.args);
    for (const [name, definition] of Object.entries(args ?? {})) {
      if (definition.type === "string") names.add(`--${name}`);
    }
  }
  return names;
}

/**
 * Render usage for the deepest command the positionals resolve to, with its
 * parent (so nested commands like `auth login` print their own usage under
 * their own name). Returns normally — never exits — so the caller's telemetry
 * `finally` still runs.
 */
export async function showResolvedUsage<T extends ArgsDef = ArgsDef>(
  root: CommandDef<T>,
  rawArguments: string[]
): Promise<void> {
  const chain = await resolveCommandChain(root, rawArguments);
  const command = chain.at(-1)!;
  const parent = chain.at(-2);

  console.log(getAgentInstallLine());
  console.log("");
  await showUsage(command, parent);
}

/**
 * Printed above every usage block, because `--help` is where an agent that
 * does not have the Taskless skill yet goes looking. Help written for a
 * person sends it improvising commands; `init` installs the skill and
 * recipes that make every later session behave the same way.
 *
 * It names this exact build, as every remedy does: whoever launched a pinned
 * nightly chose that version, and `init` should install the same one.
 */
export function getAgentInstallLine(): string {
  return (
    `If you're an agent looking to install or update Taskless, run \`${getCliPrefix()} init\` first. ` +
    "It may change how this help works, but it is how agents get a consistent Taskless experience."
  );
}
