import type { ArgsDef, CommandDef } from "citty";

import { END_OF_OPTIONS } from "./argv";
import { resolveCommandChain, valueFlagNames } from "./help";

/**
 * Why argv was refused for spelling a flag value outside its token, or
 * `undefined` when every value flag is written `--flag=value`.
 *
 * Every value-taking flag takes its value after `=` and nothing else, so no
 * flag consumes the token after it and a positional is never a flag's value by
 * accident. A bare `--flag` of the command being run (or of a parent) is the
 * other spelling, and is refused whether or not a token follows it: `check
 * --rule` is the same mistake as `check --rule no-eval`. `-d`, the removed
 * short form of `--dir`, is refused by name so a caller learns what replaced
 * it rather than meeting an unknown flag and a command named after a path.
 */
export async function spacedValueFlagMessage<T extends ArgsDef = ArgsDef>(
  root: CommandDef<T>,
  rawArguments: string[]
): Promise<string | undefined> {
  const names = await valueFlagNames(
    await resolveCommandChain(root, rawArguments)
  );
  for (let index = 0; index < rawArguments.length; index++) {
    const token = rawArguments[index]!;
    if (token === END_OF_OPTIONS) return undefined;
    if (token === "-d") {
      return "`-d` was removed: pass the working directory as `--dir=<path>`.";
    }
    if (!names.has(token)) continue;
    const next = rawArguments[index + 1];
    const rewrite =
      next !== undefined && !next.startsWith("-")
        ? ` Here, write \`${token}=${next}\`.`
        : "";
    return `\`${token}\` takes its value after \`=\`, as \`${token}=<value>\`.${rewrite}`;
  }
  return undefined;
}
