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
  applyPieces,
  checkPieces,
  expandIncludes,
  parsePieces,
  pieceMap,
  pieceText,
  type PieceMap,
  type Pieces,
} from "./pieces";
import {
  parseRecipeSource,
  renderOutline,
  renderSection,
  sectionSlug,
  splitSections,
  unlinkMissing,
  type RecipeSource,
} from "./sections";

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

// Prose more than one recipe prints, pulled in with
// `<!-- include: caseSources -->`. The file's name is the piece's name.
const sharedFiles: Record<string, string> = import.meta.glob(
  "../agent/shared/*.md",
  {
    query: "?raw",
    import: "default",
    eager: true,
  }
);

/** Each shared file by name, without Vale's directives. */
const sharedMap: ReadonlyMap<string, string> = new Map(
  Object.entries(sharedFiles).map(([path, content]) => [
    path.split("/").pop()?.replace(/\.md$/, "") ?? path,
    stripValeDirectives(content),
  ])
);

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
      expandIncludes(
        stripValeDirectives(rawContent),
        sharedMap,
        `${filename}.md`
      ),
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

/** A variant of a recipe, for {@link RecipeOptions.variant}. */
export type RecipeVariant = "local";

/** Options accepted by the shared render path. */
export interface RecipeOptions {
  /**
   * Select a variant of the topic, falling back to the canonical recipe when
   * the topic has none. `local` is the recipe for working without the
   * Taskless service (`<topic>.anonymous.md`).
   */
  variant?: RecipeVariant;
  /**
   * Select the topic's variant for one tool, named as `detect` reports it
   * (`create-legacy-rule` with `ruff` serves `create-legacy-rule.ruff.md`).
   * Takes precedence over {@link variant}, and falls back the same way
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
    /**
     * What a newer CLI changes, already worded (`src/install/freshness.ts`).
     * Printed after everything the passage says without it, and only beside a
     * `cli` step.
     */
    changes?: string;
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
   * Parts of the recipe to replace, transform or remove, nested as the recipe
   * nests them. See `./pieces.ts`. A name the recipe does not carry at that
   * place throws.
   *
   * Applied after the recipe is rendered, so a host's text is printed as
   * written and is never read as a template.
   */
  pieces?: Pieces;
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
 * for — `recipeVariables(topic)` reports what sprintf's own parse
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
run \`${invocation} agent ok\` again to confirm.${afterUser}${declined}${
    upgradeOwed && environment.changes !== undefined
      ? `\n\n${environment.changes}`
      : ""
  }`;
}

/**
 * The linters `route` has a paragraph for, by the name `detect` reports, and
 * the piece of its `legacyLinters` section that holds the paragraph.
 */
const LEGACY_LINTER_PIECES: ReadonlyMap<string, string> = new Map([
  ["eslint", "linterEslint"],
  ["biome", "linterBiome"],
  ["oxlint", "linterOxlint"],
  ["ruff", "linterRuff"],
  ["pylint", "linterPylint"],
  ["flake8", "linterFlake8"],
  ["golangci-lint", "linterGolangciLint"],
]);

/**
 * The pieces the package itself leaves out: the paragraphs for linters a scan
 * did not find. Nothing is left out when nobody scanned. A host that fills
 * one of these pieces gets its own text whatever the scan said.
 */
function undetectedLinters(linters: string[] | undefined): Pieces {
  if (linters === undefined) return {};
  return {
    legacyLinters: Object.fromEntries(
      [...LEGACY_LINTER_PIECES]
        .filter(([name]) => !linters.includes(name))
        .map(([, piece]) => [piece, ""])
    ),
  };
}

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
 * What `route` says above its linter paragraphs, from the scan.
 *
 * `undefined` means nobody scanned, which prints every paragraph: a consumer
 * of `@taskless/cli/prompts` has no repository to describe, and omitting a
 * linter there would read as "this one does not apply".
 *
 * A detected tool with no paragraph is named here and sent to the generic
 * recipe, because the ladder's first step applies to it all the same. Leaving
 * it out would tell the agent the repository does not run it.
 */
function legacyLintersBlock(linters: string[] | undefined): string {
  if (linters === undefined) {
    return "   Linters with a legacy recipe, and what step 1 always checks:";
  }
  const described = linters.some((name) => LEGACY_LINTER_PIECES.has(name));
  const unguided = linters.filter(
    (name) => !LEGACY_LINTER_PIECES.has(name) && !NOT_A_LEGACY_HOST.has(name)
  );
  const parts: string[] = [];
  if (!described && unguided.length === 0) {
    parts.push(`   \`detect\` found no linter here that can host a rule, so step 1 and
   step 2 do not apply. Continue from step 3.`);
  }
  if (unguided.length > 0) {
    const names = unguided.map((name) => `\`${name}\``).join(", ");
    const fetches = unguided
      .map((name) => `Fetch \`create-legacy-rule --tool=${name}\`.`)
      .join(" ");
    parts.push(`   Detected here, with no guide of their own: ${names}. Steps 1 and
   2 still apply to them. ${fetches}`);
  }
  parts.push(`   \`detect\` recognizes a fixed list of tools, so this repository may run
   others it does not know about.`);
  if (described) {
    parts.push(
      "   The linters `detect` found here, and what step 1 always checks:"
    );
  }
  return parts.join("\n\n");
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
 * A WHOLE ITEM, connective included: the bullet's own marker and label are part of what changes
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
 * The end of the one-command-per-call rule (`shared/commandRule.md`) when the
 * CLI runs through a project launcher. That is a path relative to the project
 * root, so it only resolves from there, and the `cd` that would get there
 * cannot share its line.
 */
function projectRootNote(invocation: string): string {
  return invocation.startsWith("./.taskless/bin/")
    ? ` Run it from the directory that contains \`.taskless/\`; if your shell is elsewhere, \`cd\` there in a separate call first.`
    : "";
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
    // Three steps, in descending order of how much the resolver actually
    // knows: the caller was told how the CLI was launched; the build is a
    // nightly/dev/self that knows what it is; nobody knows, so ask the agent.
    TASKLESS_CLI: resolveInvocation(options),
    PROJECT_ROOT_NOTE: projectRootNote(resolveInvocation(options)),
    // Conditional blocks: one of a fixed set of whole passages, chosen by
    // state the CALLER measured. Substituted whole — bullet marker, step
    // title and all, so no fragment of it is left behind,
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
    LEGACY_LINTERS: legacyLintersBlock(options.linters),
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
 * an escaped `%%` to a literal `%` while parsing, irreversibly, so text that
 * has been through it is no longer a valid template.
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

/** A recipe template with its values in and its pieces in place. */
function renderRecipe(
  content: string,
  topic: string,
  options: RecipeOptions = {}
): string {
  const template = applyCliInvocation(content);
  const rendered = sprintf(template, buildVariables(template, topic, options));
  const nodes = parsePieces(rendered, topic, sectionSlug);
  const base = undetectedLinters(options.linters);
  if (options.pieces === undefined) {
    return applyPieces(rendered, nodes, {}, base);
  }
  checkPieces(options.pieces, nodes, topic);
  return unlinkMissing(
    applyPieces(rendered, nodes, options.pieces, base),
    rendered
  );
}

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
 * The pieces of a recipe the CLI serves as a fetch: its header, with the
 * fetch-time directive beneath. The prompts export does not add it, because a
 * consumer embedding a recipe in its own prompt has no CLI to re-run.
 */
export function fetchedPieces(
  options: Pick<RecipeOptions, "invocation">
): Pieces {
  return {
    header: (original) =>
      `${original}\n${fetchTimeDirective(resolveInvocation(options))}`,
  };
}

/**
 * Look up an agent recipe topic from the embedded recipe map and return the
 * rendered text, or `undefined` when the topic is unknown.
 */
export function getRecipe(
  topic: string,
  options: RecipeOptions = {}
): string | undefined {
  const source = lookupRecipe(topic, options);
  if (source === undefined) return undefined;
  return renderRecipe(source.content, topic, options);
}

/** The embedded source text for a topic, honoring the variant fallback. */
function lookupRecipe(
  topic: string,
  options: RecipeOptions
): RecipeSource | undefined {
  const toolVariant =
    options.tool === undefined
      ? undefined
      : toolMap.get(topic)?.get(options.tool);
  if (toolVariant !== undefined) return toolVariant;
  return options.variant === "local"
    ? (anonymousMap.get(topic) ?? recipeMap.get(topic))
    : recipeMap.get(topic);
}

/**
 * The template behind a topic or a shared file, with its markers still in it
 * and the build-target invocation rewrite applied. `undefined` when there is
 * neither by that name. A topic is kebab-case and a shared file camelCase.
 */
function lookupTemplate(
  file: string,
  options: RecipeOptions = {}
): string | undefined {
  const content = lookupRecipe(file, options)?.content ?? sharedMap.get(file);
  return content === undefined ? undefined : applyCliInvocation(content);
}

/** The shared files a recipe can include, each addressable by its name. */
export function sharedFileNames(): string[] {
  return [...sharedMap.keys()];
}

/**
 * The sprintf variables a topic's template contains, so a caller can tell
 * which measurements its passages need. `undefined` for an unknown topic.
 */
export function recipeVariables(
  topic: string,
  options: RecipeOptions = {}
): string[] | undefined {
  const template = lookupTemplate(topic, options);
  return template === undefined ? undefined : collectVariables(template);
}

/** The package's own value for every variable in some topics' templates. */
export function packageValues(
  topics: readonly string[],
  options: RecipeOptions
): Record<string, string> {
  const names = new Set(
    topics.flatMap((topic) => recipeVariables(topic) ?? [])
  );
  return Object.fromEntries(
    Object.entries(buildVariables("", "", options)).filter(([name]) =>
      names.has(name)
    )
  );
}

/** The pieces of a topic or shared file, nested as it nests them. */
export function getPieceMap(
  file: string,
  options: RecipeOptions = {}
): PieceMap | undefined {
  const template = lookupTemplate(file, options);
  return template === undefined
    ? undefined
    : pieceMap(parsePieces(template, file, sectionSlug));
}

/**
 * A topic, a shared file, or one piece of either, with no markers in it.
 *
 * `raw` is the source template: every `%(KEY)s` standing and every `%%`
 * escape intact, so it renders with sprintf exactly once. Otherwise the
 * values are in. A link to a section that is not in the text keeps its label.
 */
export function getPieceText(
  file: string,
  path: string | undefined,
  raw: boolean,
  options: RecipeOptions = {}
): string | undefined {
  const template = lookupTemplate(file, options);
  if (template === undefined) return undefined;
  const text = raw
    ? template
    : sprintf(template, buildVariables(template, file, options));
  const nodes = parsePieces(text, file, sectionSlug);
  return path === undefined
    ? applyPieces(text, nodes)
    : unlinkMissing(pieceText(text, nodes, path, file), text);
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
 * the embedded files are read into the maps, rather than at any of the render
 * entry points: one place to be correct for rendered and raw text alike.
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
      : options.variant === "local" && anonymousMap.has(topic)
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
