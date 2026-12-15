import { sprintf } from "sprintf-js";
import { z } from "zod";

import { CUSTOM_RULE_THRESHOLD } from "../detect/custom-rule-threshold";
import {
  applyCliInvocation,
  buildInvocation,
  isProductionInvocation,
} from "../util/invocation";
import { inputSchema as ruleCreateInputSchema } from "../schemas/rules-create";
import { inputSchema as ruleImproveInputSchema } from "../schemas/rules-improve";
import {
  bugInputSchema,
  generalInputSchema,
  ruleInputSchema,
} from "../schemas/feedback";
import { reportFactsSchema } from "../schemas/report-facts";
import {
  AST_GREP_VERSION,
  VALE_VERSION,
  astGrepLanguageList,
  valeCommentList,
  valeConverterList,
  valeMarkupList,
  valePlaintextList,
} from "../rules/capabilities";
import {
  parseRecipeSource,
  renderOutline,
  renderSection,
  selectSections,
  splitSections,
  type RecipeSource,
  type SectionFilter,
} from "./sections";
import { applySlots, slotTexts, type SlotContent } from "./slots";

// Agent recipe files embedded at build time via Vite import.meta.glob.
// Filename convention: <topic>.md for the canonical recipe and
// <topic>.anonymous.md for the local-only variant (when the flow
// genuinely differs).
//
// `.md` rather than `.txt`, because that is what they are: headings, tables,
// fenced blocks and emphasis throughout. The extension is not cosmetic. Vale
// has no markdown parser for a `.txt`, so every command example and identifier
// inside a fence was prose to a prose rule, which is why two recipes had to be
// excluded from `no-hedging` wholesale rather than at the paragraph that earned
// it. As `.md` the fences are skipped and `<!-- vale ... -->` regions work, so
// an exclusion can be the size of the example rather than the size of a file.
//
// This module is the single embed and the single render path for the
// recipes. Both the `agent` command and the `@taskless/cli/prompts`
// export consume it, so the two surfaces cannot drift. It must stay
// free of the CLI runtime — no citty, telemetry, filesystem, or
// network — so a Worker can import the prompts entry without pulling
// the command tree in behind it.
const recipeFiles: Record<string, string> = import.meta.glob("../agent/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

// Build three lookup maps:
//   - recipeMap: "rule-create"           → canonical recipe text
//   - anonymousMap: "rule-create"      → anonymous variant text (if exists)
//   - toolMap: "create-legacy-rule"    → tool name → that tool's variant
//
// A topic name never contains a dot, so everything after the first one in a
// filename is the variant: `anonymous`, or a tool name as `detect` reports it.
function buildRecipeMaps(): {
  recipeMap: Map<string, RecipeSource>;
  anonymousMap: Map<string, RecipeSource>;
  toolMap: Map<string, Map<string, RecipeSource>>;
} {
  const recipeMap = new Map<string, RecipeSource>();
  const anonymousMap = new Map<string, RecipeSource>();
  const toolMap = new Map<string, Map<string, RecipeSource>>();
  for (const [path, rawContent] of Object.entries(recipeFiles)) {
    const filename = path.split("/").pop()?.replace(/\.md$/, "");
    if (!filename) continue;
    // The on-demand markers are lifted out here, beside the Vale directives,
    // so no rendering ever carries one. See `./sections.ts`.
    const recipe = parseRecipeSource(
      stripValeDirectives(rawContent),
      `${filename}.md`
    );
    const [topic, variant] = filename.split(".", 2) as [string, string?];
    if (variant === undefined) {
      recipeMap.set(topic, recipe);
    } else if (variant === "anonymous") {
      anonymousMap.set(topic, recipe);
    } else {
      const tools = toolMap.get(topic) ?? new Map<string, RecipeSource>();
      tools.set(variant, recipe);
      toolMap.set(topic, tools);
    }
  }
  return { recipeMap, anonymousMap, toolMap };
}

const { recipeMap, anonymousMap, toolMap } = buildRecipeMaps();

/** The tools that have their own variant of a topic, e.g. `create-legacy-rule`. */
export function toolVariants(topic: string): string[] {
  return [...(toolMap.get(topic)?.keys() ?? [])];
}

/** The canonical `<topic>.md` recipe names present in the build. */
export function canonicalRecipeTopics(): string[] {
  return [...recipeMap.keys()];
}

// Topic → Zod input schema. When a recipe contains the %(INPUT_SCHEMA)s
// placeholder, the renderer substitutes the JSON Schema rendered from
// this Zod source.
const TOPIC_INPUT_SCHEMAS: Record<string, z.ZodType> = {
  "create-remote-rule": ruleCreateInputSchema,
  "improve-rule": ruleImproveInputSchema,
  // Each feedback recipe embeds only its own branch of the payload union, so
  // an agent reading one never sees the keys of another survey.
  "rule-feedback": ruleInputSchema,
  feedback: generalInputSchema,
  "bug-report": bugInputSchema,
  report: reportFactsSchema,
};

/** Agent-fill marker used when the caller does not supply a real value. */
export const PACKAGE_MANAGER_DLX_MARKER = "<package-manager-dlx>";

/**
 * Agent-fill marker for the CLI invocation itself.
 *
 * Deliberately NOT `npx @taskless/cli`. A prod build that was not told how it
 * was launched does not know, and the recipes are read by an agent that can be
 * asked to supply the answer — so asking is strictly better than guessing a
 * launcher the reader may not have.
 */
export const TASKLESS_CLI_MARKER = "<taskless-cli>";

/**
 * One command-line tool a recipe can condition on, as the host measured it.
 *
 * PRESENCE, NEVER VERIFICATION. `present` means a file of that name was found
 * on the host's `PATH`. Nothing was executed, nothing was hashed and no
 * version was read, so a rendering must say "is on your PATH" and never "is
 * available" — the second is a claim about a working install that nobody
 * checked.
 *
 * Declared HERE rather than beside the detector because this is the render
 * contract, and this module is what `@taskless/cli/prompts` publishes. The
 * detector (`src/detect/host-tools.ts`) imports the type; nothing flows the
 * other way, so the prompts chunk graph stays free of node builtins.
 */
export interface HostTool {
  /** The command as it would be typed, e.g. `gh`. */
  name: string;
  /** A file of this name was found on the host's `PATH`. */
  present: boolean;
  /** Where it was found. Absent exactly when `present` is false. */
  path?: string;
  /**
   * This tool could accomplish something where the recipe will run.
   *
   * A SEPARATE AXIS FROM `present`. `gh` in a repository with no GitHub
   * `origin` is inapplicable however well it is installed, and the sentence a
   * reader needs there ("there are no pull requests to mine") is not the
   * sentence a missing binary earns ("install it"). See
   * {@link RecipeOptions.hostTools} for the precedence this buys.
   */
  applicable: boolean;
  /**
   * WHY {@link applicable} is false, in a fragment that reads inside
   * parentheses — "this repository has no GitHub origin".
   *
   * OPTIONAL, deliberately. This is published surface (`@taskless/cli/prompts`
   * re-exports the type), so requiring it would break every caller already
   * building a `HostTool[]`, and it is meaningless on an applicable tool. The
   * render falls back to a generic line when it is absent, and MUST NOT
   * substitute a reason of its own: a renderer that guesses is how the
   * GitHub-specific sentence came to be printed for tools that have nothing to
   * do with GitHub.
   *
   * It carries an explanation rather than a code because its consumer is an
   * agent reading prose. "Not applicable" tells it to drop a source; the
   * reason tells it whether anything the user could do would change that, which
   * is the difference between staying quiet and suggesting a fix that cannot
   * work.
   *
   * Ignored when `applicable` is true.
   */
  reason?: string;
}

/**
 * How a person runs a one-off command from inside the harness running this.
 * Detected by the CLI (`src/detect/harness-shell.ts`), since reading the
 * environment is something this module may not do.
 */
export interface HarnessShell {
  /** The harness's name, as its users know it. */
  name: string;
  /** What goes in front of the command at the harness's prompt. */
  prefix: string;
  /** A limit of this route worth saying out loud, if it has one. */
  caveat?: string;
}

/**
 * One step that brings the Taskless environment up to date, as the CLI
 * measured and worded it (`src/install/freshness.ts`). Pre-rendered on the CLI
 * side because measuring it reads the filesystem and the network, which this
 * module may not do; the renderer only lays the steps out.
 */
export interface EnvironmentStep {
  /** Which part is out of date. */
  part: "cli" | "skill" | "rules";
  /** What is out of date and why it matters, in a sentence or two. */
  text: string;
  /** The exact command that fixes it, or absent when another step's does. */
  command?: string;
}

/** Options accepted by the shared render path. */
export interface RecipeOptions {
  /**
   * Select the `.anonymous` variant of the topic, falling back to the
   * canonical recipe when the topic has no variant.
   *
   * @default false
   */
  anonymous?: boolean;
  /**
   * Select the topic's variant for one tool, named as `detect` reports it
   * (`create-legacy-rule` with `ruff` serves `create-legacy-rule.ruff.md`).
   * Takes precedence over {@link anonymous}, and falls back the same way
   * when the topic has no variant for that tool.
   */
  tool?: string;
  /**
   * Value substituted for the `%(PACKAGE_MANAGER_DLX)s` placeholder. The
   * default is an agent-fill marker, which is the right answer whenever
   * the caller does not know the consuming repo's package manager.
   *
   * @default "<package-manager-dlx>"
   */
  packageManagerDlx?: string;
  /**
   * Value substituted for the `%(TASKLESS_CLI)s` placeholder: the full command
   * a reader would type to run this CLI, launcher and package specifier
   * included (`npx @taskless/cli@latest`, `pnpm dlx @taskless/cli-nightly@…`).
   *
   * THIS IS AN ARGUMENT, NEVER AN AMBIENT READ. Detecting the launcher needs
   * `process.argv` and `process.env`, and this module is imported by Workers
   * without `nodejs_compat`, where a module-scope `process` read throws at
   * import time. `assert-prompts-graph` in `vite.config.ts` would not catch it
   * either — `process` is a global, not an import — so the constraint is kept
   * by shape: the CLI detects and passes the value in (see
   * `src/util/package-manager.ts`), and a host that imports
   * `@taskless/cli/prompts` passes nothing and gets the marker.
   *
   * Omitting it falls back to this build's own invocation when the build is
   * not prod, and to the agent-fill marker otherwise. That fallback is for the
   * CLI's own commands, which ARE this build. `@taskless/cli/prompts` never
   * reaches it: the export supplies the marker itself, because a host that
   * imported this package did not launch it (taskless/cli#469).
   *
   * @default "<taskless-cli>"
   */
  invocation?: string;
  /**
   * Render the steps that gather evidence by running this CLI, and the
   * passages that name a recipe as a command to fetch.
   *
   * `false` replaces the evidence steps with a statement of what the caller
   * must supply instead, and reduces a recipe citation to its topic name: the
   * route's final step names the destination rather than its fetch command,
   * and `See Also` lists topics rather than invocations.
   *
   * It exists because `invocation` cannot do this job: that option
   * substitutes the BINARY NAME inside a command, so a consumer with no CLI
   * setting it to a phrase renders `Run: <no CLI available> detect --json` — a
   * malformed instruction rather than a clean absence, and worse than either
   * honest answer.
   *
   * The evidence itself is not optional. A consumer that cannot run the
   * commands still needs the linters, languages, rule styles, login state and
   * owner, because the routing criteria are stated in terms of them. So this
   * names what to supply rather than dropping the steps.
   *
   * @default true
   */
  mechanics?: boolean;
  /**
   * Include the `# Topic: <name> (CLI v<version> / topic vN)` first line.
   * Suppressing it drops the CLI version from the text, which matters to
   * an LLM consumer whose prompt-cache key would otherwise churn on every
   * CLI publish.
   *
   * @default true
   */
  header?: boolean;
  /**
   * Add the fetch-time directive as the header block's second line: the
   * text was resolved by the CLI when it was fetched, the next task fetches
   * it again, and a session that saw an install or upgrade holds a stale
   * skill until it reloads. The `agent` command asks for it, because what it
   * serves IS a fetch. The prompts export does not, because a consumer
   * embedding a recipe in its own prompt has no CLI to re-run, and the
   * statement would be false there.
   *
   * Lives in the header block so `header: false` drops it with the version.
   *
   * @default false
   */
  directive?: boolean;
  /**
   * What the CLI measured about the Taskless environment when the recipe was
   * fetched, for the `ok` topic's passage. An empty `steps` means up to date.
   *
   * AN ARGUMENT, NEVER AN AMBIENT READ, like {@link hostTools}. Omitting it
   * renders a passage that says the environment was not checked, never one
   * that claims either outcome.
   */
  environment?: {
    steps: EnvironmentStep[];
    /** How the harness running this runs a command for a person, if known. */
    shell?: HarnessShell;
  };
  /**
   * What the host has on its `PATH`, for the passages that condition on it.
   *
   * AN ARGUMENT, NEVER AN AMBIENT READ, for the same reason `invocation` is:
   * reading `PATH` needs `process`, and this module is imported by Workers
   * without `nodejs_compat`. The CLI detects (`src/detect/host-tools.ts`) and
   * passes the result in.
   *
   * Omitting it renders every conditioned passage at its default, which is the
   * recipe's full text with no source dropped and no claim made about what is
   * installed. That is the right answer for a consumer of
   * `@taskless/cli/prompts`: it has no `PATH` worth describing, and a recipe
   * trimmed against THIS host's tooling would be describing the wrong machine.
   *
   * When it is supplied, a passage is selected on both fields, and
   * `applicable: false` OUTRANKS `present: false`. A tool that could do
   * nothing here is reported as inapplicable rather than as missing, whether
   * or not it is installed — otherwise a repository with no GitHub remote is
   * told to install `gh`, which is the one instruction that cannot help it.
   */
  hostTools?: HostTool[];
  /**
   * The linter names `detect` found in the repository, for the `route`
   * passage that describes each one.
   *
   * An argument for the same reason as {@link hostTools}: scanning needs the
   * filesystem. Omitting it renders every linter that has a legacy recipe,
   * since nothing was measured; an empty array is a measured "none".
   */
  linters?: string[];
  /**
   * Passages a host supplies in place of the recipe's own, by slot name. See
   * `./slots.ts`. A name the recipe does not carry throws. Omitting it, or
   * passing `{}`, renders the recipe's own text.
   *
   * Applied after the recipe is rendered, so the host's text is printed as
   * written and is never read as a template.
   */
  slots?: Readonly<Record<string, SlotContent>>;
  /**
   * Which `## ` sections to print. See `selectSections` in `./sections.ts`.
   * Omitting it prints every section.
   */
  sections?: SectionFilter;
}

/**
 * Render a recipe by interpolating sprintf-js named arguments. The recipe
 * source uses `%(KEY)s` placeholders; the variable table built here resolves
 * each known placeholder to its rendered string. Recipes that contain a
 * literal `%` character must escape it as `%%` per sprintf-js conventions.
 *
 * Two flavors of substitution coexist in the variables table:
 * - System-resolved values (e.g. `CLI_VERSION`) — rendered to a real value.
 * - Agent-fill markers (e.g. `PACKAGE_MANAGER_DLX`) — rendered as
 *   `<lower-kebab-name>` so the consuming agent knows to substitute.
 */
/**
 * What a step says when the caller supplies the evidence itself.
 *
 * Deliberately not an empty string: the step's following prose describes what
 * the evidence contains and the criteria below are stated in terms of it, so a
 * consumer that reads "nothing here" and moves on has lost the inputs rather
 * than the commands.
 */
const SUPPLIED_DETECT = "The caller supplies this evidence, which names";
const SUPPLIED_LOGIN = "The caller supplies";

/**
 * The `Run:` block, ending in the connective the step's own prose continues
 * from.
 *
 * The connective is part of the substitution rather than of the template
 * because the prose depends on it grammatically: step 1 continues "…the
 * configured linters", which needs "This returns" before it, and step 2
 * continues "`loggedIn` and `ghOwner`", which needs a verb. Replacing only the
 * command left "This returns" dangling and "and note" as a fragment — a
 * malformed rendering, which is the defect this option exists to remove rather
 * than relocate.
 */
function runBlock(
  invocation: string,
  command: string,
  connective: string
): string {
  return `Run:\n   \`\`\`\n   ${invocation} ${command}\n   \`\`\`\n   ${connective}`;
}

/**
 * The route recipe's final step, as a whole numbered step including its title.
 *
 * The title is inside the substitution for the reason {@link hostToolsStep}
 * gives: "Name the command" is the part that is wrong for a caller with no
 * terminal, where the answer is the destination's topic name and a command
 * would be one more thing to strip back out (taskless/cli#469).
 */
function nameDestinationStep(invocation: string | undefined): string {
  if (invocation === undefined) {
    return `**Name the destination.** Finish with the topic name of the
recipe that authors this rule:
\`\`\`
create-vale-rule
\`\`\`
A destination that is not one of the topic names above is a category,
and a category is not an answer.`;
  }
  return `**Name the command.** Finish by telling the user, or running, the
exact fetch for the destination you chose:
\`\`\`
${invocation} agent create-vale-rule
\`\`\`
A destination that is not a runnable command is a category, and a
category is not an answer.`;
}

/**
 * Where an authoring recipe's fixtures come from, shared by every recipe that
 * has the agent write them.
 *
 * One block rather than a paragraph per recipe because four recipes write
 * fixtures and the guidance is engine-agnostic; each recipe keeps its own
 * engine-specific cases (Vale near-misses, sg arity) beside it. Bucket names
 * stay out of it for the same reason: `valid` in sg, `pass/` everywhere else.
 *
 * Detection is reused before it is re-run because the common path is `route`
 * then `create-*-rule` in one task, and `route` has already read the linters.
 *
 * Three parts, printed as one list by each recipe, so a recipe can mark the
 * linters bullet as a slot of its own inside the `case-sources` slot.
 *
 * The linters are READ, never run. Running a linter or formatter over a
 * fixture invites a loop of fixing what it reports about the fixture rather
 * than about the rule, and a fragment can never come back clean.
 */
const FIXTURE_SOURCES = `**Where the cases come from.** Readers take fixtures as examples of
this repository's style, so a case the repository would reject in review
costs the rule its credibility however correct the rule is. Real code
also finds what the rule misses: invented cases follow your idea of how
the construct is written, real ones follow how it is actually written.

- **Copy before you invent.** Take each case from real code or prose in
  the repository, trimmed to what the case needs, keeping its names.
  A rule usually exists because the repository should not contain what
  it flags, so the failing bucket often has no real instance. Then take
  the nearest real code and change only the construct the rule flags,
  borrowing names and values from elsewhere in the repository where the
  code has no place for it. Invent a case outright only when nothing
  nearby exists, and name the invented cases in your report.`;

/**
 * The bullet on the repository's linters, the one part of the passage whose
 * evidence comes from a command.
 *
 * With mechanics off there is no command to name, and no promise that the
 * caller supplied anything either: a host may have no detection evidence, and
 * a bullet asserting it did contradicts the rest of that host's prompt. So it
 * says what to do with the evidence if it is there, and what to do without it.
 */
function fixtureLintersBlock(invocation: string | undefined): string {
  if (invocation === undefined) {
    return `- **Write every case to the repository's linters.** Where you were
  given the linters the repository runs, or their configuration, write
  cases they would accept as source, even where that configuration
  ignores the rules directory. Where you were given neither, follow the
  style of the repository code you can see. Read a configuration, do not
  run it: do not run a linter or formatter on a fixture.`;
  }
  return `- **Write every case to the repository's linters.**
  Use the \`linters\` list from \`detect --json\`: reuse the output if
  routing already ran it, otherwise run \`${invocation} detect --json\`.
  For each linter that covers the rule's language, read its
  configuration files among the \`evidence\` paths, and write cases it
  would accept as source, even where its configuration ignores the rules
  directory. Read them, do not run them: do not run a linter
  or formatter on a fixture. Fixing what a tool reports about a fixture
  is a loop that never ends and improves nothing about the rule.`;
}

/** The last bullet of the passage, engine-agnostic and host-agnostic. */
const FIXTURE_VARIATION = `- **Vary only where the rule looks.** Outside the construct the rule
  checks, every case in both buckets is code the repository would
  accept: no placeholder or catch-all types such as
  \`Record<string, never>\` or \`any\`, and no nesting a reviewer would
  send back. A near-miss is still idiomatic. It differs from its failing
  twin only on the rule's axis.`;

/**
 * How a rule's fixtures are laid out and judged, shared by every recipe that
 * has the agent write or extend them.
 *
 * One block for every engine, because the contract is one contract: every
 * engine's case is a directory, judged by that engine's own check with the
 * case as its root. Three recipe-local copies of it would drift the way the
 * three fixture readers did before they became one. The new thing for an
 * author is the path rule for a scoped rule, so it is stated here, where every
 * recipe reaches it. Each recipe keeps what is its engine's own beside it.
 */
function fixtureLayoutBlock(): string {
  return `**How fixtures are laid out and judged.** Every rule, whatever its
engine, keeps its cases beside it in \`tests/\`:

\`\`\`
<rule directory>/tests/pass/<case>/…   the rule must stay quiet here
<rule directory>/tests/fail/<case>/…   the rule must fire here
\`\`\`

- **A case is a directory**, named for what it shows
  (\`tests/fail/npx-latest/\`, not \`tests/fail/case-1/\`). It holds as many
  files as the case needs. A file directly in \`pass/\` or \`fail/\`, or
  anything in \`tests/\` besides those two, is refused by \`verify\`, and
  so is a case with no file in it.
- **Each case is run like a small repository.** \`verify\` runs the
  engine's own check with the case directory as the project root, so the
  rule's scope applies to the case exactly as it applies to real code. A
  rule scoped to some paths needs its fixture at such a path inside the
  case: a rule with \`files: [".github/workflows/*.yml"]\` reads
  \`tests/fail/<case>/.github/workflows/ci.yml\`, and a bare
  \`tests/fail/<case>/ci.yml\` is outside its scope. The project's
  \`.gitignore\` applies inside a case too, so keep fixtures out of ignored
  directory names such as \`dist/\` or \`build/\`.
- **Firing is the whole test.** A \`fail/\` case passes when the rule reports
  at least one finding in it, and a \`pass/\` case when it reports none.
  Nothing about the line, the column, the message or the count is
  asserted. Both buckets need at least one case.
- **Every case must be read.** A case in which the rule read no file fails
  in either bucket, because it shows nothing: \`verify\` says the case "was
  never read". Either the scope excluded every file in it (move the file to
  a path the scope admits), or the engine walked none of them (an ignored
  path, an empty file, or an extension the engine does not read).
- **To show the scope excludes a path, put the excluded file beside a
  clean file the scope admits, in one \`pass/\` case.** A case holding
  only excluded files is never read, so it fails however correct the
  scope is. Being read is decided per case, so the clean file makes the
  case read, and the case passes when the rule stays quiet on both. For an
  ast-grep rule with \`files: ["src/**/*.ts"]\` and
  \`ignores: ["src/generated/**"]\`, the case
  \`tests/pass/excluded-paths/\` holds a clean \`src/clean.ts\` beside an
  offending \`src/generated/a.ts\` and an offending \`scripts/a.ts\`.
- **"The rule's scope excluded it"** means a \`fail/\` case fires once its
  scope is removed, so the pattern is fine and the fixture's path is not.
  Move the fixture to a path the scope admits, or widen the scope. Do not
  edit the pattern.`;
}

/**
 * Indent every line after the first, so a multi-line block substituted into an
 * indented `%(KEY)s` is still the markdown unit it replaces.
 *
 * The placeholder sits at the position of the block's FIRST line, so that line
 * is already indented by the template and must not be indented again. A blank
 * line stays blank: trailing whitespace on an empty line is a diff nobody
 * wants and `prettier` would strip it back out of the recipe source anyway.
 */
function indentBlock(text: string, indent: string): string {
  return text
    .split("\n")
    .map((line, index) => (index === 0 || line === "" ? line : indent + line))
    .join("\n");
}

/**
 * The variable names whose value depends on {@link RecipeOptions.hostTools}.
 *
 * Exported so a caller can ask a TEMPLATE whether detection is worth paying
 * for — `getRawRecipe(topic).variables` reports what sprintf's own parse
 * found — instead of keeping a list of which topics use the mechanism, which
 * would go stale the first time a second recipe adopts one of these.
 */
export const HOST_TOOL_VARIABLES: ReadonlySet<string> = new Set([
  "SOURCE_PR_REVIEW",
  "HOST_TOOLS",
]);

/**
 * The variable names whose value depends on {@link RecipeOptions.linters}.
 * Exported for the same reason as {@link HOST_TOOL_VARIABLES}: the `agent`
 * command asks the template whether a scan is worth running.
 */
export const LINTER_VARIABLES: ReadonlySet<string> = new Set([
  "LEGACY_LINTERS",
]);

/**
 * The variable names whose value depends on {@link RecipeOptions.environment}.
 * Exported for the same reason as {@link HOST_TOOL_VARIABLES}: the `agent`
 * command asks the template whether the measurement is worth running.
 */
export const ENVIRONMENT_VARIABLES: ReadonlySet<string> = new Set([
  "ENVIRONMENT_STATUS",
]);

/**
 * The `ok` topic's passage: up to date, out of date with its steps, or (with
 * nothing measured) not checked. The two measured sentences are fixed text a
 * caller can match on.
 */
function environmentStatusBlock(
  environment: RecipeOptions["environment"],
  invocation: string
): string {
  if (environment === undefined) {
    return `The Taskless environment was not checked when this text was
rendered, so it says nothing about whether Taskless is up to date.`;
  }
  if (environment.steps.length === 0) {
    return "Your Taskless environment is up to date and you can proceed.";
  }
  const rulesOwed = environment.steps.some((step) => step.part === "rules");
  const personOwed = environment.steps.some((step) => step.part !== "rules");
  const upgradeOwed = environment.steps.some((step) => step.part === "cli");
  const steps = environment.steps
    .map((step, index) => {
      const body = `${String(index + 1)}. ${step.text}`;
      return step.command === undefined
        ? body
        : `${body}\n   \`\`\`\n   ${step.command}\n   \`\`\``;
    })
    .join("\n\n");
  const header = `Your Taskless environment is out of date, the following steps are needed in order for commands to work reliably:

${steps}`;
  // Moving the CLI is the user's decision, and it runs newly published code.
  // Reconciling the rules runs the version the project already records, so it
  // is ordinary agent work once the CLI has stopped moving.
  const firstCommand = environment.steps.find(
    (step) => step.part !== "rules" && step.command !== undefined
  )?.command;
  const shell = environment.shell;
  const howToRun =
    shell === undefined || firstCommand === undefined
      ? "in another terminal"
      : `in ${shell.name} by typing the command with its \`${shell.prefix.trim()}\` prefix, as \`${shell.prefix}${firstCommand}\`, which runs it in this session's shell, or in another terminal${
          shell.caveat === undefined
            ? ""
            : ` if it takes longer, since ${shell.caveat}`
        }`;
  const applyRules = `run its command and follow the recipe it prints to its last step. If that command is refused, give it to the user to run instead.`;
  if (!personOwed) {
    return `${header}

Apply this step yourself: ${applyRules}`;
  }
  // Only a CLI move can change what the rules owe. With the skill alone to
  // reinstall there is no newer CLI, so holding the rules step back for one
  // would wait on a reason that does not apply (taskless/cli#645).
  const afterUser = rulesOwed
    ? upgradeOwed
      ? ` Leave the rules step until then, because a newer CLI can owe a different reconcile. If that run still reports it, ${applyRules}`
      : ` The rules step does not wait for the skill: it runs on the CLI the project already uses, and reinstalling the skill does not change what it owes, so apply the rules step now: ${applyRules}`
    : "";
  const declined = upgradeOwed
    ? `\n\nThe user can decline the upgrade. Tell them what that means: the project stays on this CLI and keeps working, and this report keeps listing the upgrade until they move.${
        rulesOwed
          ? ` The rules are still owed on this CLI, and \`check\` and \`verify\` refuse to run them until that is recorded, so apply the rules step now: ${applyRules}`
          : ""
      }`
    : "";
  return `${header}

Moving the CLI and reinstalling the skill are the user's to do, so do not
run those steps yourself. Give them to the user, once, to run themselves:
${howToRun}. Then carry on with the user's request. When the user says they ran the steps,
run \`${invocation} agent ok\` again to confirm.${afterUser}${declined}`;
}

/**
 * One paragraph per linter that has a legacy recipe, in the order `route`
 * prints them. Each says what the tool is for and what step 1 always checks
 * there, which is the part an agent gets wrong without being told: a
 * catch-all rule is not found by searching for the request's subject.
 */
const LEGACY_LINTER_GUIDE: ReadonlyArray<[string, string]> = [
  [
    "eslint",
    `**ESLint** lints JavaScript and TypeScript and runs plugins. Always
try a core rule first. \`no-restricted-syntax\` (an AST selector with
your message) and \`no-restricted-imports\` are the catch-alls, with
their \`@typescript-eslint/\` counterparts in a TypeScript repo. Then a
plugin the repo already has installed.`,
  ],
  [
    "biome",
    `**Biome** lints JavaScript, TypeScript, JSON, and CSS with a large
built-in rule set. Always check whether an existing rule makes the
problem go away. \`noRestrictedImports\` and \`noRestrictedGlobals\`
are the catch-alls.`,
  ],
  [
    "oxlint",
    `**Oxlint** lints JavaScript and TypeScript with a large built-in rule
set, including many ESLint rules under the same names. Always check
\`no-restricted-imports\` and \`no-restricted-globals\`, the catch-alls.
It has no \`no-restricted-syntax\`.`,
  ],
  [
    "ruff",
    `**Ruff** lints Python with a large built-in rule set and has no
custom-rule mechanism, so it never takes step 2. Always check
\`banned-api\` (TID251) first: it bans an import or attribute with a
message of your choosing, which covers most "never call X" requests.`,
  ],
  [
    "pylint",
    `**pylint** lints Python with a broad set of built-in messages. Always
check them first, with the \`deprecated-modules\`,
\`preferred-modules\`, and \`bad-functions\` options as the catch-alls.`,
  ],
  [
    "flake8",
    `**flake8** lints Python through plugins. Always check \`banned-modules\`
from \`flake8-tidy-imports\` first, which bans a module with a message.
It is a plugin package, so the repo may need to add it.`,
  ],
  [
    "golangci-lint",
    `**golangci-lint** runs a bundle of Go linters from one config. Always
check \`forbidigo\` (bans identifiers by pattern, each with a message)
and \`depguard\` (bans imports, each with a reason) first: they are the
catch-alls, and a search for the request's subject will not surface them.`,
  ],
];

/**
 * Detected tools that are not a legacy destination: formatters, which enforce
 * no rule a request could ask for, and Taskless's own two engines, which are
 * destinations in their own right further down `route`.
 *
 * Held here rather than on `LINTER_SIGNALS` because that table imports host
 * capabilities and the prompts bundle must not.
 */
const NOT_A_LEGACY_HOST: ReadonlySet<string> = new Set([
  "prettier",
  "black",
  "pint",
  "php-cs-fixer",
  "ast-grep",
  "vale",
]);

/**
 * The linters `route` describes, as one block.
 *
 * `undefined` means nobody scanned, which renders every paragraph: a
 * consumer of `@taskless/cli/prompts` has no repository to describe, and
 * omitting a linter there would read as "this one does not apply".
 *
 * A scan renders everything it found that can host a rule, with or without a
 * paragraph. A tool with no paragraph is named on one line and sent to the
 * generic recipe, because the ladder's first step applies to it all the same.
 * Leaving it out would tell the agent the repository does not run it.
 */
function legacyLintersBlock(
  linters: string[] | undefined,
  fetchPrefix: string | undefined
): string {
  const fetchFor = (name: string): string =>
    fetchPrefix === undefined
      ? `Fetch \`create-legacy-rule\` with tool \`${name}\`.`
      : `Fetch \`${fetchPrefix}create-legacy-rule --tool=${name}\`.`;
  const described = LEGACY_LINTER_GUIDE.filter(
    ([name]) => linters === undefined || linters.includes(name)
  );
  const guided = new Set(LEGACY_LINTER_GUIDE.map(([name]) => name));
  const unguided = (linters ?? []).filter(
    (name) => !guided.has(name) && !NOT_A_LEGACY_HOST.has(name)
  );
  const unrecognized = `   \`detect\` recognizes a fixed list of tools, so this repository may run
   others it does not know about.`;
  if (described.length === 0 && unguided.length === 0) {
    return `   \`detect\` found no linter here that can host a rule, so step 1 and
   step 2 do not apply. Continue from step 3.

${unrecognized}`;
  }
  const sections: string[] = [];
  if (described.length > 0) {
    const heading =
      linters === undefined
        ? "   Linters with a legacy recipe, and what step 1 always checks:"
        : "   The linters `detect` found here, and what step 1 always checks:";
    const items = described.map(
      ([name, paragraph]) =>
        `   - ${indentBlock(`${paragraph}\n${fetchFor(name)}`, "     ")}`
    );
    sections.push(`${heading}\n\n${items.join("\n")}`);
  }
  if (unguided.length > 0) {
    const names = unguided.map((name) => `\`${name}\``).join(", ");
    const fetches = unguided.map((name) => fetchFor(name)).join(" ");
    sections.push(`   Also detected here, with no guide of their own: ${names}. Steps 1 and
   2 still apply to them. ${fetches}`);
  }
  if (linters !== undefined) sections.push(unrecognized);
  return sections.join("\n\n");
}

/** The state a passage conditioned on one tool renders from. */
type ToolState = "unknown" | "present" | "absent" | "not-applicable";

/**
 * How a named tool stands, collapsed to the four cases a passage has prose for.
 *
 * `undefined` tools — the whole option omitted, or a list that does not mention
 * this one — are `unknown`, which renders the unconditioned default rather than
 * an absence. Nothing was measured, so nothing may be claimed.
 *
 * PRECEDENCE IS THE POINT: `applicable` is read before `present`, so a tool
 * that is installed but useless here is `not-applicable` and never `absent`.
 */
function toolState(tools: HostTool[] | undefined, name: string): ToolState {
  const tool = tools?.find((candidate) => candidate.name === name);
  if (tool === undefined) return "unknown";
  if (!tool.applicable) return "not-applicable";
  return tool.present ? "present" : "absent";
}

/**
 * How to cover a busy GitHub window, appended to every review-comment item
 * that reads pull requests through `gh`.
 *
 * WRITTEN FROM RUNS THAT HIT EACH WALL (taskless/cli#674). Onboarding agents
 * in busy repositories found the 1000-result cap of `gh pr list` and
 * `gh search` only after getting short results, hand-rolled GraphQL
 * pagination to export review threads, and one sampled the newest 200 PRs,
 * which covered a single week, so its strongest evidence fell outside what it
 * counted. Each command below was run against a real repository before it was
 * written here; `{owner}` and `{repo}` are `gh api`'s own placeholders, which
 * it fills in only inside the endpoint argument, which is why the search
 * query rides in the endpoint rather than in `-f`.
 */
const GITHUB_REVIEW_WINDOW = `Cover the whole window, not the newest PRs. In a busy repository the
latest 200 PRs can be a single week, and the strongest evidence then
falls outside what you read. \`gh api --paginate\` follows every page
for you, so write no pagination loop of your own. Below, START is the
window's first day as YYYY-MM-DD. Send bulk output to a file outside
the repository and read it from there rather than into your context.

- **Count the window, then list it in date chunks.** \`gh pr list\`
  and \`gh search\` stop at 1000 results without saying so. Ask for the
  total first:

  \`\`\`
  gh api "search/issues?q=repo:{owner}/{repo}+is:pr+is:merged+merged:>=START&per_page=1" --jq .total_count
  \`\`\`

  Up to 1000, one list covers it. Past that, list one date range at a
  time, each small enough to return fewer than 1000, and split any
  range that returns exactly 1000:

  \`\`\`
  gh pr list --state merged --search "merged:START..END" --limit 1000 --json number,title,mergedAt
  \`\`\`

- **Fetch the window's inline review comments in one call.** The
  endpoint covers every pull request in the repository, and \`since\`
  filters on when a comment last changed, so keep only comments on a
  PR in your list:

  \`\`\`
  gh api --paginate "repos/{owner}/{repo}/pulls/comments?since=START&per_page=100" --jq '.[] | {pr: (.pull_request_url | split("/") | last), id, user: .user.login, path, body}'
  \`\`\`

- **Review bodies come one PR at a time**, from
  \`gh api --paginate "repos/{owner}/{repo}/pulls/NUMBER/reviews"\`, and
  count toward \`surfaced\` as much as inline comments do. When the
  window holds more PRs than you can fetch them for, sample evenly
  across it: every Nth PR from every chunk, never the most recent N.
  Read every inline comment either way, since they arrived in bulk.
  Counts from a sample are a floor; say the window was sampled when you
  report them.`;

/**
 * The GitLab counterpart of {@link GITHUB_REVIEW_WINDOW}. GitLab's list
 * endpoints carry no 1000-result cap to chunk around, so what is left is the
 * whole-window rule, `glab api`'s own pagination, and where review notes live.
 * `:id` is `glab api`'s placeholder for the current project.
 */
const GITLAB_REVIEW_WINDOW = `Cover the whole window, not the newest MRs. In a busy repository the
latest 200 MRs can be a single week, and the strongest evidence then
falls outside what you read. \`glab api --paginate\` follows every page
for you, so write no pagination loop of your own. Below, START is the
window's first day as YYYY-MM-DD. Send bulk output to a file outside
the repository and read it from there rather than into your context.

- **List the window's merged MRs.** An older GitLab may ignore
  \`merged_after\` and return every merged MR, so still drop any whose
  \`merged_at\` falls before START:

  \`\`\`
  glab api --paginate "projects/:id/merge_requests?state=merged&merged_after=START&per_page=100"
  \`\`\`

- **Review notes come one MR at a time**, from
  \`glab api --paginate "projects/:id/merge_requests/IID/discussions"\`.
  When the window holds more MRs than you can fetch them for, sample
  evenly across it: every Nth MR across the whole window, never the
  most recent N. Counts from a sample are a floor; say the window was
  sampled when you report them.`;

/**
 * The review-comment entry in the onboard recipe's source list, as a whole
 * list item: pull requests through `gh`, or merge requests through `glab`.
 *
 * A WHOLE ITEM, connective included, for the reason written above
 * {@link runBlock}: the bullet's own marker and label are part of what changes
 * between states, and a substitution that replaced only the sentence would
 * leave a bullet whose label contradicts its body. Every branch below is
 * valid markdown at the same nesting level.
 *
 * The unavailable branches SAY WHY rather than dropping the bullet. `route.md`
 * reached the same conclusion for the remote-generation tier it declines to
 * offer: a reader who is not told reads the omission as an oversight and asks
 * for it, which costs a turn and arrives back here. Where both forges are
 * ruled out, the reason no install can change comes first.
 *
 * A forge tool the caller did not mention is unmeasured, so anything short of
 * both being ruled out renders the unconditioned default rather than a
 * verdict read out of silence.
 */
function reviewCommentSource(tools: HostTool[] | undefined): string {
  const gh = toolState(tools, "gh");
  const glab = toolState(tools, "glab");

  if (gh === "present") {
    return `- **Recent PR review comments**: \`gh\` is on your PATH.
Taskless looked for the file and did not run it, so treat that as
presence rather than as a working install; \`detect --json\` names
the command that checks sign-in under \`agent\`. Scan the last 90
days of merged PRs for repeated reviewer feedback patterns.

${GITHUB_REVIEW_WINDOW}`;
  }
  if (glab === "present") {
    return `- **Recent MR review comments**: \`glab\` is on your PATH.
Taskless looked for the file and did not run it, so treat that as
presence rather than as a working install; \`detect --json\` names
the command that checks sign-in under \`agent\`. Scan the last 90
days of merged merge requests for repeated reviewer feedback patterns.

${GITLAB_REVIEW_WINDOW}`;
  }
  if (gh === "absent") {
    return `- **Recent PR review comments** are not a source here: \`gh\` is
not on your PATH. Say so in one line rather than passing over the
source in silence.`;
  }
  if (glab === "absent") {
    return `- **Recent MR review comments** are not a source here: \`glab\`
is not on your PATH. Say so in one line rather than passing over the
source in silence.`;
  }
  if (gh === "not-applicable" && glab === "not-applicable") {
    return `- **Review comments** are not a source here: this repository's
origin is on neither GitHub nor GitLab, so there are no pull or merge
requests to mine. Installing a CLI does not change that. Say so in one
line rather than passing over the source in silence.`;
  }
  return `- **Recent PR review comments**: reading merged PRs needs the
GitHub CLI (\`gh\`), or the GitLab CLI (\`glab\`) for merge requests,
or something equivalent. Scan the last 90 days of merged PRs for
repeated reviewer feedback patterns. With \`gh\`:

${GITHUB_REVIEW_WINDOW}`;
}

/**
 * One line of the detected-tool list, phrased as presence.
 *
 * The inapplicable branch prints the TOOL'S OWN reason and never one of its
 * own. It used to hardcode "this repository has no GitHub origin" for every
 * inapplicable tool, which was merely unreachable rather than correct: this is
 * a public render over a caller-supplied array, so a caller marking `jq`
 * inapplicable for an unrelated reason got a confident GitHub explanation.
 * Absent a reason the line stays generic, because a renderer that fills one in
 * is exactly how that happened.
 */
function toolLine(tool: HostTool): string {
  if (!tool.applicable) {
    const because = tool.reason === undefined ? "" : ` (${tool.reason})`;
    return `- \`${tool.name}\`: nothing to do here${because}`;
  }
  return tool.present
    ? `- \`${tool.name}\`: on your PATH${tool.path === undefined ? "" : ` (${tool.path})`}`
    : `- \`${tool.name}\`: not on your PATH`;
}

/**
 * The onboard recipe's tool step, as a whole numbered step including its title.
 *
 * The title is inside the substitution because it is the part that is wrong in
 * the other state: "probe before promising" is the correct instruction when
 * nothing has been measured and a stale one the moment the CLI has answered.
 *
 * THE LIST IS WHAT THE CALLER SUPPLIED, NOT A CENSUS. `hostTools` is public
 * surface and a caller may pass a subset — the mechanism is meant to be reused
 * by recipes with their own tools — so a name can be missing because nobody
 * looked, not because it is not installed. The step says so, because otherwise
 * "the list above is the answer" invites exactly the inference this change
 * exists to prevent: a verdict read out of silence.
 *
 * Without that line the two passages contradict each other on a partial array.
 * {@link reviewCommentSource} asks {@link toolState} about `gh` specifically and
 * renders the unmeasured default when the array does not mention it, while
 * this step would claim the enumeration was exhaustive.
 */
function hostToolsStep(tools: HostTool[] | undefined): string {
  if (tools === undefined || tools.length === 0) {
    return `**Confirm a tool exists before promising a scan.** For each source
the user picks, check that whatever it needs is actually there. Don't
tell the user "I'll scan PR comments" if the GitHub CLI isn't
installed; say "PR comments need the GitHub CLI, or equivalent; want
me to skip this or wait while you install it?"`;
  }
  return `**Taskless already looked, so don't probe again.** It checked your
PATH for a file of each of these names and executed none of them.
This is presence: not a version, not a working install, not proof the
file is what its name says.

${tools.map((tool) => toolLine(tool)).join("\n")}

Do not run \`command -v\` for the tools listed above; for those the
list is the answer, and re-deriving it costs a turn and can only
agree. A tool NOT listed was not looked for, which is not the same as
not installed — treat it as unknown and probe it yourself if you need
it. MCP servers are absent from the list for that reason: Taskless
cannot see your MCP roster, so whether a bug tracker is reachable
stays your judgement.`;
}

/**
 * The paragraph every recipe carries beneath its header, identical for every
 * topic except the invocation.
 *
 * The skill states this rule too, but an agent deep in a recipe copies the
 * recipe's own examples, and that is where chaining crept back in: zsh reads
 * an `echo ======` separator as equals expansion and drops the rest of the
 * line, and auto mode refuses a line that wraps the download-and-run command
 * in glue it cannot scope (taskless/cli#532). One template, so the wording
 * cannot drift between 27 files.
 *
 * With no invocation (`mechanics: false`) the rule still holds for whatever
 * runs the CLI, but names no command, for the reason `nameDestinationStep`
 * gives: a caller that asked for no invocations gets none.
 */
export function oneCommandPerCall(invocation?: string): string {
  const start =
    invocation === undefined ? "the Taskless invocation" : `\`${invocation}\``;
  // A project launcher is a path relative to the project root, so it only
  // resolves from there, and the `cd` that would get there cannot share its
  // line.
  const root =
    invocation?.startsWith("./.taskless/bin/") === true
      ? ` Run it from the directory that contains \`.taskless/\`; if your shell is elsewhere, \`cd\` there in a separate call first.`
      : "";
  return (
    `Run each Taskless command as its own shell call. Start the line with ${start} ` +
    `and chain nothing to it: no variable assignment, \`cd\`, \`mkdir\`, \`&&\`, \`;\`, pipe, redirect, or \`$(…)\`.${root} ` +
    `Read its output from the call's result, and write any file this recipe asks for with your file tools.`
  );
}

/**
 * The invocation a rendering spells commands with: the caller's, else the
 * marker a released build uses when it cannot know its launcher, else this
 * build's own. Exported so a CLI-side caller pre-rendering text for a recipe
 * (the `ok` environment steps) spells it exactly as the recipe around it.
 */
export function resolveInvocation(
  options: Pick<RecipeOptions, "invocation">
): string {
  return (
    options.invocation ??
    (isProductionInvocation() ? TASKLESS_CLI_MARKER : buildInvocation())
  );
}

export function buildVariables(
  content: string,
  topic: string,
  options: RecipeOptions = {}
): Record<string, string> {
  const variables: Record<string, string> = {
    CLI_VERSION: __VERSION__,
    // Engine reach, from the pinned engine versions rather than transcribed
    // into a recipe. A recipe carrying these lists by hand would go stale on
    // the next binary bump with nothing to catch it, and stale prose about
    // what an engine can read is worse than the silence it replaced — an agent
    // acts on it. `src/rules/capabilities.ts` is the single place a bump edits,
    // and the two vendor-contract tests fail until it agrees with the binary.
    AST_GREP_VERSION,
    AST_GREP_LANGUAGES: astGrepLanguageList(),
    VALE_VERSION,
    VALE_MARKUP_FORMATS: valeMarkupList(),
    VALE_COMMENT_FORMATS: valeCommentList(),
    VALE_PLAINTEXT_FORMATS: valePlaintextList(),
    VALE_CONVERTER_FORMATS: valeConverterList(),
    // The count of a linter's own rules the legacy ladder asks for before an
    // agent may write another, from the constant the detector compares
    // `customRules.count` against, so recipe and detector cannot disagree.
    CUSTOM_RULE_THRESHOLD: String(CUSTOM_RULE_THRESHOLD),
    PACKAGE_MANAGER_DLX:
      options.packageManagerDlx ?? PACKAGE_MANAGER_DLX_MARKER,
    // The two steps that gather evidence by running this CLI. Rendered as
    // whole blocks rather than stripped afterwards, because the default must
    // stay byte-identical to what `taskless agent route` has always printed
    // and a post-strip cannot promise that.
    DETECT_EVIDENCE:
      options.mechanics === false
        ? SUPPLIED_DETECT
        : runBlock(resolveInvocation(options), "detect --json", "This returns"),
    LOGIN_EVIDENCE:
      options.mechanics === false
        ? SUPPLIED_LOGIN
        : runBlock(resolveInvocation(options), "info --json", "and note"),
    // A recipe named as something to fetch. Written against the topic name in
    // the source (`%(RECIPE_FETCH)screate-sg-rule`), so with mechanics off the
    // citation reduces to the name itself rather than to a command whose
    // binary the caller does not have.
    RECIPE_FETCH:
      options.mechanics === false ? "" : `${resolveInvocation(options)} agent `,
    NAME_DESTINATION: indentBlock(
      nameDestinationStep(
        options.mechanics === false ? undefined : resolveInvocation(options)
      ),
      "   "
    ),
    // Substituted into a numbered fixture step, so indented to its body.
    FIXTURE_LAYOUT: indentBlock(fixtureLayoutBlock(), "   "),
    FIXTURE_SOURCES: indentBlock(FIXTURE_SOURCES, "   "),
    FIXTURE_VARIATION: indentBlock(FIXTURE_VARIATION, "   "),
    FIXTURE_LINTERS: indentBlock(
      fixtureLintersBlock(
        options.mechanics === false ? undefined : resolveInvocation(options)
      ),
      "   "
    ),
    // Three steps, in descending order of how much the resolver actually
    // knows: the caller was told how the CLI was launched; the build is a
    // nightly/dev/self that knows what it is; nobody knows, so ask the agent.
    TASKLESS_CLI: resolveInvocation(options),
    ONE_COMMAND_PER_CALL: oneCommandPerCall(
      options.mechanics === false ? undefined : resolveInvocation(options)
    ),
    // Conditional blocks: one of a fixed set of whole passages, chosen by
    // state the CALLER measured. Substituted whole — bullet marker, step
    // title, connective and all — for the reason `runBlock` documents above,
    // and never post-stripped, which could not promise the default rendering
    // is byte-for-byte the text a consumer with no host receives.
    SOURCE_PR_REVIEW: indentBlock(
      reviewCommentSource(options.hostTools),
      "     "
    ),
    HOST_TOOLS: indentBlock(hostToolsStep(options.hostTools), "   "),
    ENVIRONMENT_STATUS: environmentStatusBlock(
      options.environment,
      resolveInvocation(options)
    ),
    LEGACY_LINTERS: legacyLintersBlock(
      options.linters,
      options.mechanics === false
        ? undefined
        : `${resolveInvocation(options)} agent `
    ),
  };
  if (content.includes("%(INPUT_SCHEMA)s")) {
    const schema = TOPIC_INPUT_SCHEMAS[topic];
    variables.INPUT_SCHEMA = schema
      ? JSON.stringify(z.toJSONSchema(schema), null, 2)
      : "(no input schema for this topic)";
  }
  return variables;
}

/**
 * The sprintf variable names a template actually contains, in the order
 * sprintf-js asks for them, de-duplicated.
 *
 * ASKS THE PARSER, DOES NOT RE-DERIVE IT. `sprintf-js` exports no parser
 * (`sprintf`/`vsprintf` only), but its named-argument lookup is plain property
 * access on the value object — so rendering against a `Proxy` that records
 * every key it is asked for makes sprintf's own parse report the variable
 * list. A regex over the template would be the weaker tool
 * `.conventions/STYLEGUIDE-CODE.md` forbids here: it would report names inside
 * a fenced example the parser never reaches, and would miss anything the
 * library's grammar accepts that the pattern does not.
 *
 * THE RENDERED OUTPUT OF THIS PASS IS DISCARDED, and must be. sprintf collapses
 * an escaped `%%` to a literal `%` while parsing, irreversibly — text that has
 * been through it is no longer a valid template, so it can never be what
 * {@link getRawRecipe} hands back.
 */
function collectVariables(template: string): string[] {
  const seen = new Set<string>();
  const recorder = new Proxy(
    {},
    {
      get(_target, key) {
        if (typeof key === "string") seen.add(key);
        return "";
      },
      has() {
        return true;
      },
    }
  );
  sprintf(template, recorder);
  return [...seen];
}

/** A recipe's text plus the sprintf variables its template contains. */
export interface RecipeText {
  text: string;
  variables: string[];
}

/**
 * An unrendered recipe: {@link RecipeText} plus the package's own value for
 * every variable the template contains.
 */
export interface RawRecipeText extends RecipeText {
  /**
   * What the package would substitute for each of `variables`, resolved from
   * the same options. A host overrides only what it knows better:
   * `sprintf(text, { ...defaults, ...hostValues })`. Rendering with these
   * alone gives the text the rendered accessors return.
   */
  defaults: Record<string, string>;
}

function renderRecipe(
  content: string,
  topic: string,
  options: RecipeOptions = {}
): string {
  return renderTemplate(applyCliInvocation(content), topic, options);
}

/**
 * Render an already-invocation-rewritten template. Split out from
 * {@link renderRecipe} so a caller that needs the rewritten template for
 * something else — {@link getRenderedRecipe}, which also reports the
 * template's variables — rewrites once and passes it in.
 */
function renderTemplate(
  template: string,
  topic: string,
  options: RecipeOptions = {}
): string {
  const rendered = applySlots(
    sprintf(template, buildVariables(template, topic, options)),
    options.slots,
    topic
  );
  const headed =
    options.header === false
      ? stripHeader(rendered)
      : options.directive === true
        ? addDirective(rendered, resolveInvocation(options))
        : rendered;
  return options.sections === undefined
    ? headed
    : selectSections(headed, options.sections, topic);
}

/** Every recipe opens with this marker on its first line. */
const HEADER_PREFIX = "# Topic:";

/**
 * The fetch-time directive, identical for every topic except the invocation.
 * Rendered from the same resolution `%(TASKLESS_CLI)s` uses, so the command
 * an agent is told to re-run is the one that served it.
 */
export function fetchTimeDirective(invocation: string): string {
  return (
    `Resolved by the CLI when you fetched it. Your next Taskless task, in this session or another, ` +
    `fetches it again with \`${invocation} agent <topic>\`; do not reuse this copy. ` +
    `If Taskless was installed or upgraded during this session, the skill in your context is stale until it is reloaded.`
  );
}

/**
 * Insert the directive as line 2 of the header block. Anchored to the first
 * line like {@link stripHeader}, and a no-op on text that does not open with
 * the header, so a malformed recipe is served as-is rather than gaining a
 * directive above its first real line.
 */
function addDirective(content: string, invocation: string): string {
  if (!content.startsWith(HEADER_PREFIX)) return content;
  const firstBreak = content.indexOf("\n");
  if (firstBreak === -1) return `${content}\n${fetchTimeDirective(invocation)}`;
  return `${content.slice(0, firstBreak)}\n${fetchTimeDirective(invocation)}${content.slice(firstBreak)}`;
}

/**
 * Drop the leading header block from rendered recipe text: the `# Topic: …`
 * line, the fetch-time directive beneath it, and the single blank line that
 * separates the block from the body. Everything after that is returned
 * untouched, so the body of a header-less rendering is byte-identical to the
 * default rendering's body.
 *
 * The block is "everything up to the first blank line" rather than a fixed
 * line count, so the directive travels with the version line: a consumer
 * that suppresses the header wants a cache-stable prompt to embed in its own,
 * and an instruction to re-run a CLI is as wrong there as a version string.
 *
 * Deliberately anchored to the first line only. A `# Topic:` string later in
 * a recipe (inside a fenced example, say) is left alone, and a recipe that
 * somehow lacks the header is returned unchanged rather than losing its
 * first real line.
 */
function stripHeader(content: string): string {
  if (!content.startsWith(HEADER_PREFIX)) return content;
  const blockEnd = content.indexOf("\n\n");
  if (blockEnd === -1) return "";
  return content.slice(blockEnd + 2);
}

/**
 * Look up an agent recipe topic from the embedded recipe map and return the rendered
 * text. Anonymous variants are preferred when `anonymous` is set and a
 * variant exists; otherwise the canonical recipe is returned. Returns
 * `undefined` when the topic is unknown.
 */
export function getRecipe(
  topic: string,
  options: RecipeOptions = {}
): string | undefined {
  const source = lookupRecipe(topic, options);
  if (source === undefined) return undefined;
  return renderRecipe(source.content, topic, options);
}

/** The embedded source text for a topic, honoring the anonymous fallback. */
function lookupRecipe(
  topic: string,
  options: RecipeOptions
): RecipeSource | undefined {
  const toolVariant =
    options.tool === undefined
      ? undefined
      : toolMap.get(topic)?.get(options.tool);
  if (toolVariant !== undefined) return toolVariant;
  return options.anonymous
    ? (anonymousMap.get(topic) ?? recipeMap.get(topic))
    : recipeMap.get(topic);
}

/**
 * The **unrendered** template for a topic, plus the variables it contains.
 *
 * `text` is the source recipe with the build-target invocation rewrite applied
 * and nothing else. The rewrite belongs here: it is build-target substitution
 * rather than templating, and omitting it would make the raw text render to
 * something the CLI never emits. Every `%(KEY)s` is left standing so a host
 * that knows a value this package cannot know — its own launcher, its own
 * package manager — can render the text itself.
 *
 * Returns `undefined` for an unknown topic, matching {@link getRecipe}. The
 * public accessors in `./index.ts` turn that into a throw.
 */
export function getRawRecipe(
  topic: string,
  options: RecipeOptions = {}
): RawRecipeText | undefined {
  const source = lookupRecipe(topic, options);
  if (source === undefined) return undefined;
  // Slot markers are removed and never filled here: a host's text would have
  // to be escaped for sprintf, and the function form would receive template
  // text rather than prose. The rendered accessors take `slots`.
  const template = applySlots(
    applyCliInvocation(source.content),
    undefined,
    topic
  );
  // `variables` describes the string we hand back, so it is collected from the
  // post-strip text — not the full template. Every header line carries
  // %(CLI_VERSION)s, so collecting before the strip would report a variable
  // the returned `text` no longer contains.
  const text = options.header === false ? stripHeader(template) : template;
  const variables = collectVariables(text);
  // Every variable has a package-side value, markers included: a marker is
  // exactly what a host that supplies nothing would get from the rendered
  // accessors, so leaving one out would only make the host re-derive it.
  const resolved = buildVariables(text, topic, options);
  const defaults: Record<string, string> = {};
  for (const name of variables) {
    const value = resolved[name];
    if (value !== undefined) defaults[name] = value;
  }
  return { text, variables, defaults };
}

/** A topic's rendered text plus the variables its template contains. */
export function getRenderedRecipe(
  topic: string,
  options: RecipeOptions = {}
): RecipeText | undefined {
  const source = lookupRecipe(topic, options);
  if (source === undefined) return undefined;
  const template = applyCliInvocation(source.content);
  // Variables come from the *template*, never from the rendered text — sprintf
  // has already collapsed `%%` to a literal `%` there — but from the same slice
  // of it that `text` reflects, so a header-less rendering does not report the
  // header's %(CLI_VERSION)s.
  const variableSource =
    options.header === false ? stripHeader(template) : template;
  return {
    text: renderTemplate(template, topic, options),
    variables: collectVariables(variableSource),
  };
}

/** One slot a topic carries, and the text the function form receives. */
export interface RecipeSlot {
  name: string;
  /** The recipe's own text for the slot, rendered with the same options. */
  text: string;
}

/**
 * The slots a topic carries, in order, with each one's own text rendered
 * from `options`. `undefined` for an unknown topic.
 */
export function getRecipeSlots(
  topic: string,
  options: RecipeOptions = {}
): RecipeSlot[] | undefined {
  const source = lookupRecipe(topic, options);
  if (source === undefined) return undefined;
  const template = applyCliInvocation(source.content);
  return slotTexts(
    sprintf(template, buildVariables(template, topic, options)),
    topic
  );
}

/** One `## ` section of a topic. */
export interface RecipeSectionInfo {
  /** The name a section filter takes: the slug of its heading. */
  name: string;
  /** The heading's text. */
  title: string;
  /** Whether `taskless agent` serves it on request rather than by default. */
  onDemand: boolean;
}

/** A topic's sections, in order. `undefined` for an unknown topic. */
export function getRecipeSections(
  topic: string,
  options: RecipeOptions = {}
): RecipeSectionInfo[] | undefined {
  const source = lookupRecipe(topic, options);
  if (source === undefined) return undefined;
  const { slots: _slots, sections: _sections, ...rest } = options;
  const rendered = renderRecipe(source.content, topic, rest);
  return splitSections(rendered).sections.map(({ name, title }) => ({
    name,
    title,
    onDemand: source.onDemand.has(name),
  }));
}

/**
 * Remove Vale's in-file directives from a recipe before anyone reads it.
 *
 * A recipe is checked by this repository's own Vale rules, and two of them
 * teach through a worked example that quotes the words a shipped rule flags.
 * `<!-- vale no-hedging.no-hedging = NO -->` marks that example so the rest of
 * the file stays covered, which is only possible because a recipe is markdown.
 *
 * The directives are configuration, not content. Stripping happens HERE, where
 * the embedded files are read into the maps, rather than at any of the three
 * render entry points: one place to be correct, and `getRawRecipe` is covered
 * by the same stroke as the rendered paths.
 *
 * The whole line goes, including its newline. Leaving a blank line behind
 * would change the markdown a reader sees, which would make the exclusion
 * mechanism visible in the output it exists to keep clean.
 */
export function stripValeDirectives(content: string): string {
  return content.replaceAll(/^[ \t]*<!--\s*vale\b.*?-->[ \t]*\r?\n?/gm, "");
}

/**
 * Which part of a topic the `agent` command serves.
 *
 * - `outline` (the default): the sections the author did not mark on demand,
 *   then a table of contents naming the rest.
 * - `section`: one section, by name.
 * - `full`: the whole recipe, byte for byte what {@link getRecipe} returns.
 */
export type RecipeSelection =
  | { kind: "outline" }
  | { kind: "section"; name: string }
  | { kind: "full" };

/** What {@link getServedRecipe} found for a known topic. */
export type ServedRecipe =
  | { kind: "text"; text: string }
  | { kind: "unknown-section"; name: string; sections: string[] };

/**
 * The text the `agent` command prints for a topic, or `undefined` for an
 * unknown one. See `./sections.ts` for why a topic is served in parts.
 *
 * A section fetch is spelled with the same variant flags that selected this
 * recipe, so the section comes from the same file.
 */
export function getServedRecipe(
  topic: string,
  options: RecipeOptions,
  selection: RecipeSelection
): ServedRecipe | undefined {
  const source = lookupRecipe(topic, options);
  if (source === undefined) return undefined;
  const rendered = renderRecipe(source.content, topic, options);
  if (selection.kind === "full") return { kind: "text", text: rendered };

  const variant =
    options.tool !== undefined && toolMap.get(topic)?.has(options.tool) === true
      ? ` --tool=${options.tool}`
      : options.anonymous === true && anonymousMap.has(topic)
        ? " --local"
        : "";
  const topicFetch = `${resolveInvocation(options)} agent ${topic}${variant}`;
  const fetch = (name: string) => `${topicFetch} --section=${name}`;
  const split = splitSections(rendered);

  if (selection.kind === "outline") {
    return {
      kind: "text",
      text: renderOutline(split, source.onDemand, fetch),
    };
  }
  const section = split.sections.find(({ name }) => name === selection.name);
  if (section === undefined) {
    return {
      kind: "unknown-section",
      name: selection.name,
      sections: split.sections.map(({ name }) => name),
    };
  }
  return {
    kind: "text",
    text: renderSection(split, section, fetch, topicFetch),
  };
}

/**
 * A topic's default output as the `agent` command prints it, for the other
 * commands that serve a recipe on their own (`onboard`, `update`) and must
 * print the same text. `undefined` for an unknown topic.
 */
export function getServedRecipeText(
  topic: string,
  options: RecipeOptions = {}
): string | undefined {
  const served = getServedRecipe(topic, options, { kind: "outline" });
  return served?.kind === "text" ? served.text : undefined;
}

/**
 * The names of the sections a topic serves on request, for the tests that
 * hold every topic's default output to a size budget.
 */
export function onDemandSections(
  topic: string,
  options: RecipeOptions = {}
): string[] {
  return [...(lookupRecipe(topic, options)?.onDemand ?? [])];
}
