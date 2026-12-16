import type { ArgsDef, CommandDef } from "citty";

import { splitRawArguments } from "./argv";
import { resolveCommandChain, subCommandNames } from "./help";

/**
 * Why argv was refused for naming no command the CLI has, or `undefined` when
 * the command exists.
 *
 * citty throws its own error for both cases, and that error is not one of
 * ours: the entry point could only report it as a crash (`INTERNAL_ERROR`),
 * with no JSON envelope under `--json` and no word on which commands do exist.
 * So the question is answered here first, and citty never gets to throw.
 *
 * A token that follows a command without subcommands is an argument, not a
 * command name, so `check src` and `agent <topic>` are never refused here.
 */
export async function unknownCommandMessage<T extends ArgsDef = ArgsDef>(
  root: CommandDef<T>,
  rawArguments: string[]
): Promise<string | undefined> {
  const { positionals } = splitRawArguments(rawArguments);
  const chain = await resolveCommandChain(root, rawArguments);
  const command = chain.at(-1)!;
  const available = await subCommandNames(command);
  if (available.length === 0) return undefined;

  const path = positionals.slice(0, chain.length - 1).join(" ");
  const attempted = positionals[chain.length - 1];
  const list = available.map((name) => `\`${name}\``).join(", ");
  const owner = path === "" ? "Taskless" : `\`${path}\``;

  if (attempted !== undefined) {
    const full = path === "" ? attempted : `${path} ${attempted}`;
    return `Unknown command \`${full}\`. The commands ${owner} has are: ${list}.`;
  }
  // A command with a handler of its own (`auth`, or the bare CLI) is complete
  // without a subcommand.
  if (command.run) return undefined;
  return `${owner} needs a command. The commands it has are: ${list}.`;
}
