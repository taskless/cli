/**
 * Raw-argv scanning shared by everything that has to answer "which tokens are
 * positionals?": subcommand resolution for `--help`, the root command's
 * no-subcommand check, `check`'s path arguments, and telemetry's command name.
 *
 * The rule is simple because the CLI made it simple: a flag carries its value
 * inside its own token, as `--flag=value`, and no flag ever consumes the token
 * after it (`spacedValueFlagMessage`, called from `src/index.ts`, turns the other spelling
 * away before any command runs). So a token beginning with `-` is a flag and
 * every other token is a positional, except that `--`, the POSIX end-of-options
 * marker, makes every token after it a positional, which is what lets
 * `taskless check -- -h` scan a path literally named `-h`.
 *
 * Before this, the scanner had to be told which flags consumed the next token,
 * and a flag left off that list turned its value into a positional path:
 * `check --rule no-eval` looked for a file named `no-eval`, found none, and
 * exited 0. With no flag consuming anything, there is no list to forget.
 */

/** The POSIX end-of-options marker. */
export const END_OF_OPTIONS = "--";

export interface SplitArguments {
  /** Tokens that are not flags, plus everything after `--`. */
  positionals: string[];
  /**
   * Option tokens, in order, as written (a `--flag=value` token keeps its
   * value), including the `--` marker itself.
   */
  flags: string[];
  /**
   * Every value a flag carried with `=`, in order.
   *
   * Here rather than in each caller because a second scanner is a second
   * opinion about what the same tokens mean. Reading positionals and values
   * off one pass makes a disagreement between them impossible.
   */
  values: FlagValue[];
}

/** One `--flag=value` occurrence. */
export interface FlagValue {
  /** The flag as written, without its `=value` suffix. */
  flag: string;
  value: string;
}

/** Split raw argv into positionals, flags, and the values flags carried. */
export function splitRawArguments(rawArguments: string[]): SplitArguments {
  const positionals: string[] = [];
  const flags: string[] = [];
  const values: FlagValue[] = [];
  for (let index = 0; index < rawArguments.length; index++) {
    const argument = rawArguments[index]!;
    if (argument === END_OF_OPTIONS) {
      flags.push(argument);
      positionals.push(...rawArguments.slice(index + 1));
      break;
    }
    if (argument.startsWith("-")) {
      flags.push(argument);
      const equals = argument.indexOf("=");
      if (equals > 0) {
        values.push({
          flag: argument.slice(0, equals),
          value: argument.slice(equals + 1),
        });
      }
      continue;
    }
    positionals.push(argument);
  }
  return { positionals, flags, values };
}

/**
 * True when any of `names` appears as a flag token. Scanned through
 * `splitRawArguments` so a path after `--` that happens to read like `-h` or
 * `-v` is not mistaken for a request. Matched as whole tokens, the same way
 * citty's own `runMain` matches `--help` and `--version`.
 */
function hasFlag(rawArguments: string[], names: readonly string[]): boolean {
  const { flags } = splitRawArguments(rawArguments);
  return names.some((name) => flags.includes(name));
}

/** True when argv asks for help. */
export function hasHelpFlag(rawArguments: string[]): boolean {
  return hasFlag(rawArguments, ["--help", "-h"]);
}

/**
 * True when argv asks for the version. Position is not consulted, so
 * `taskless check --version` answers with the version too: the question is
 * about the tool, not the subcommand, and no subcommand defines `-v` or
 * `--version` itself.
 */
export function hasVersionFlag(rawArguments: string[]): boolean {
  return hasFlag(rawArguments, ["--version", "-v"]);
}
