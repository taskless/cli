/**
 * Whether a bare invocation should launch the interactive wizard.
 *
 * Both streams must be TTYs: clack reads from stdin, so a piped stdin would
 * hang the wizard even when stdout is a terminal. And `CI` wins over the
 * TTYs. Some automated environments allocate a pseudo-terminal on both
 * streams (`docker run -it`, pty-allocating runners), so TTY detection alone
 * would launch the wizard into a job nobody is watching, and it would wait
 * there for input that never comes. The batch path, `init`, is what such a
 * job wants, and the non-TTY preamble is what says so.
 *
 * Pure so it can be tested: a spawned CLI is never on a TTY, which is exactly
 * the case this guard does not decide.
 */
export function shouldLaunchWizard(input: WizardContext): boolean {
  return wizardBlocker(input) === undefined;
}

export interface WizardContext {
  stdoutIsTTY: boolean | undefined;
  stdinIsTTY: boolean | undefined;
  ci: string | undefined;
}

/**
 * Why a bare invocation will not launch the wizard, or `undefined` when it
 * will. `ci` is checked first, matching the order `shouldLaunchWizard` gives
 * it, so a terminal with `CI` set is told about `CI` rather than told to "run
 * from a terminal" it is already in.
 */
export function wizardBlocker(
  input: WizardContext
): "ci" | "no-tty" | undefined {
  if (isCiEnvironment(input.ci)) return "ci";
  if (input.stdoutIsTTY !== true || input.stdinIsTTY !== true) return "no-tty";
  return undefined;
}

/**
 * The preamble a bare invocation prints when it does not launch the wizard,
 * before the agent topic index. The first line is the same in every case;
 * the second says why the wizard did not start, so a person who expected it
 * is not left guessing.
 */
export function nonInteractivePreamble(options: {
  blocker: "ci" | "no-tty";
  ci: string | undefined;
  prefix: string;
  recipes: string;
}): string {
  const why =
    options.blocker === "ci"
      ? `  The setup wizard does not start while \`CI=${options.ci ?? ""}\` is set. Unset it to use the wizard from a terminal.\n`
      : "  For interactive install, run from a terminal.\n";
  return (
    "Taskless CLI — non-interactive context detected.\n" +
    why +
    `  For scripted install, run \`${options.prefix} init\`.\n` +
    `  For agent recipes, run \`${options.recipes} agent\` (no args) for the topic index.\n`
  );
}

/**
 * The line `init` prints when it ran where the wizard could have: `init`
 * never prompts, so a person who ran it hoping to get the wizard back is
 * told which command opens it.
 */
export function getWizardHint(prefix: string): string {
  return `\`init\` installs without asking. To choose which tools to install for and review settings edits before they are written, run \`${prefix}\` with no arguments.`;
}

/**
 * The one reading of `CI` this CLI has. `"true"` and `"1"` are what runners
 * set; anything else, including an empty string, is not a claim of CI. The
 * wizard and the survey invite both ask this, and neither should decide it
 * on its own.
 */
export function isCiEnvironment(ci: string | undefined): boolean {
  return ci === "true" || ci === "1";
}
