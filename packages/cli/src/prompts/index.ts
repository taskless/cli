// The `.js` extension is deliberate and is the only import in the package that
// carries one. This module is the published entry for `@taskless/cli/prompts`,
// so `tsc` copies this specifier verbatim into `dist/prompts/index.d.ts`. An
// extensionless specifier there fails to resolve for a consumer on
// `moduleResolution: node16`/`nodenext`, which is a trap we would be shipping
// rather than hitting ourselves. Both the type-checker and Vite map `.js` back
// to this `.ts` source, so nothing else changes.
import {
  getPieceMap,
  getPieceText,
  getRecipe,
  packageValues,
  sharedFileNames,
  TASKLESS_CLI_MARKER,
  type RecipeOptions,
} from "./recipes.js";
import type { PieceMap } from "./pieces.js";

/**
 * Public entry for `@taskless/cli/prompts`.
 *
 * Everything here renders through the same embedded recipe text and the same
 * render path `taskless agent <topic>` serves, so the two surfaces cannot emit
 * different guidance. Nothing in this graph reaches the CLI runtime: no citty
 * command tree, no telemetry, no filesystem or network, so a Worker can import
 * it without dragging the CLI in behind it.
 */

/**
 * Topics exported as public API. Hand-maintained rather than derived from the
 * recipe files, because an exported name is a promise held for a major version
 * and a new `agent/*.md` must not be able to publish one by existing. The
 * completeness check in `test/prompts.test.ts` asserts this list plus
 * {@link INTERNAL_TOPICS} accounts for every canonical recipe on disk.
 *
 * The list starts at what a consumer has actually asked for and grows on
 * demand. It is the authoring recipe for each engine a rule can be routed to,
 * so a consumer that can decide a rule belongs to an engine can also reach the
 * procedure for writing one. Exporting a chooser without its destinations
 * reproduces, for the platform generator, the dead end this surface exists to
 * remove.
 *
 * `engine-selection` used to be exported alongside them. It no longer exists:
 * the criterion it carried now lives in `route`, stated once.
 *
 * `route` was withheld on the grounds that it still contains local mechanics
 * (`taskless detect`, on-device authoring) a Worker cannot run, and that a
 * consumer could adjudicate ambiguous calls from the three destinations. Both
 * halves were wrong in the same way.
 *
 * The mechanics are true and do not defeat it: a service consumer ignores
 * them, which is a smaller adaptation than restating the criteria. And
 * adjudicating from the destinations is what the platform generator actually
 * tried. It hand-wrote the same judgement, arrived at `static | runtime` with
 * nowhere to put `vale`, and generated every prose rule as an ast-grep rule
 * while its own delivery layer could already serve a Vale one. `route` warns
 * about exactly that conflation: whether a rule is static or runtime is one
 * axis, and which engine authors it is another.
 *
 * That is the dead end named two paragraphs up, mirrored. Exporting a chooser
 * without its destinations strands a consumer that can route but not author;
 * exporting destinations without the chooser strands one that can author but
 * not route, and it will write its own chooser rather than stop.
 */
export const TOPICS = [
  "create-sg-rule",
  "create-vale-rule",
  "create-runtime-rule",
  "route",
] as const;

/**
 * Recipes deliberately withheld from the export, recorded so they stay visible
 * decisions rather than oversights. Three groups:
 *
 * - Command recipes (`auth` … `update`) walk an agent through running a CLI
 *   subcommand on a developer's machine. There is no caller for them outside
 *   the CLI that hosts those commands.
 * - Authoring recipes are unreachable server-side: `create-remote-rule` states
 *   the boundary from the client's side, `detect` documents a CLI subprocess a
 *   Worker cannot spawn, `create-legacy-rule` targets a local toolchain, and
 *   `rule-meta` describes a local sidecar file the CLI never writes.
 * - The feedback recipes send a response through the CLI on a developer's
 *   machine. `rule-feedback` and `feedback-invite` belong to the survey the
 *   CLI appends to a served recipe: the invite is a fragment the `agent`
 *   command renders header-less and attaches after a recipe's last section;
 *   it lives here as a recipe so Vale and the cross-reference tests cover its
 *   prose, and it is servable by name only as a side effect of that.
 *   `feedback` and `bug-report` are the channels a user asks for. None has a
 *   reader outside the CLI that sends the response.
 */
export const INTERNAL_TOPICS = [
  "auth",
  "bug-report",
  "check",
  "ci",
  "create-legacy-rule",
  "create-remote-rule",
  "delete-rule",
  "detect",
  "feedback",
  "feedback-invite",
  "hooks",
  "improve-rule",
  "info",
  "init",
  "ok",
  "onboard",
  "recover-rule",
  "report",
  "rule",
  "rule-feedback",
  "rule-meta",
  "update",
  "validate-rule",
] as const;

/** A topic name the package exports. Unknown names fail to type-check. */
export type PromptTopic = (typeof TOPICS)[number];

/**
 * Options accepted by every prompt render function.
 *
 * `pieces` lets a host assemble a recipe from parts rather than restate what
 * it must ignore. It has the shape of the recipe, which {@link listPieces}
 * returns:
 *
 * ```ts
 * getPrompt("create-sg-rule", {
 *   pieces: {
 *     header: "",
 *     steps: { learnFormat: "**Learn the format** from the tool schema." },
 *     fixtures: { caseSources: { caseLinters: "" } },
 *     quirks: { findKind: (original) => withoutCommands(original) },
 *     readingKinds: "",
 *   },
 * });
 * ```
 *
 * A string replaces a piece, an empty one removes it, a function transforms
 * the recipe's own text, and an object goes inside. Text is printed verbatim.
 */
export type PromptOptions = RecipeOptions;

/** The type of {@link PromptOptions.variant}. */
export type { RecipeVariant as PromptVariant } from "./recipes.js";

/** What a host supplies for pieces, and what {@link listPieces} returns. */
export type { PieceContent, PieceMap, Pieces } from "./pieces.js";

/**
 * One command-line tool the CALLER measured on its host, for
 * {@link PromptOptions.hostTools}.
 *
 * Re-exported rather than left implicit: `declaration: true` requires every
 * type reachable from an exported signature to be exported itself, and a
 * consumer building the array needs the shape by name.
 */
export type { HostTool } from "./recipes.js";

/**
 * Render a prompt to finished text. Every `%(KEY)s` placeholder is resolved
 * from values the package already holds, so the caller never handles a
 * template dialect.
 *
 * @throws when the topic has no canonical recipe in the build, which means
 * {@link TOPICS} and the recipe files have diverged.
 */
export function getPrompt(topic: PromptTopic, options?: PromptOptions): string {
  return getRecipe(topic, forHost(options)) ?? missing(topic);
}

/**
 * The text of a recipe, of one of its pieces, or of a shared passage, to build
 * a prompt from at any size.
 *
 * ```ts
 * getPiece("create-sg-rule"); // the whole recipe
 * getPiece("create-sg-rule", "quirks"); // one section's body
 * getPiece("create-sg-rule", "fixtures/caseSources/caseLinters");
 * getPiece("caseSources"); // a passage several recipes include
 * ```
 *
 * A piece comes without what places it in its recipe: a section's heading, a
 * step's number and indentation. Values are filled in as {@link getPrompt}
 * fills them. With `raw` the text is the sprintf template instead, for a host
 * that knows a value better than the package does:
 *
 * ```ts
 * sprintf(getPiece("route", "steps", true), { ...values, TASKLESS_CLI: "…" });
 * ```
 *
 * @param file a name in {@link TOPICS}, or of a shared passage
 * @param slot the piece's path, its names joined with `/`
 * @throws on a name that does not exist, naming the ones that do.
 */
export function getPiece(file: string, slot?: string, raw = false): string {
  return getPieceText(knownFile(file), slot, raw, forHost()) ?? missing(file);
}

/**
 * The names of every piece of a recipe or shared passage, nested the way
 * {@link PromptOptions.pieces} addresses them. A piece with nothing named
 * inside it is an empty object.
 *
 * The names are stable across releases the way topic names are, and a host
 * that passes one the recipe no longer carries gets a throw. A section is
 * named for its heading, so rewording a heading renames it.
 */
export function listPieces(file: string): PieceMap {
  return getPieceMap(knownFile(file)) ?? missing(file);
}

/**
 * The package's value for every `%(KEY)s` in the exported recipes, to render
 * a raw {@link getPiece} with. Spread it first and override what the host
 * knows better.
 */
export const values: Readonly<Record<string, string>> = packageValues(
  TOPICS,
  forHost()
);

/** Refuse a file the package does not export, naming the ones it does. */
function knownFile(file: string): string {
  const known: readonly string[] = [...TOPICS, ...sharedFileNames()];
  if (known.includes(file)) return file;
  throw new Error(
    `There is no prompt file "${file}". There are: ${known.join(", ")}.`
  );
}

/**
 * Default the invocation to the agent-fill marker for a host that passed none.
 *
 * The shared render path falls back to THIS BUILD's invocation, which is right
 * for `taskless agent <topic>` and wrong here. A host that imported this
 * package never launched it, so a nightly's
 * `npx @taskless/cli-nightly@<version>` names a command its reader does not
 * have, and puts the version back into a render without its `header` piece, whose whole
 * point is a body that stays the same across CLI versions (taskless/cli#469).
 * A release build already rendered the marker, which is why the defect only
 * showed on a nightly.
 */
function forHost(options: PromptOptions = {}): PromptOptions {
  return { ...options, invocation: options.invocation ?? TASKLESS_CLI_MARKER };
}

/**
 * Report a name the package exports with no recipe behind it. `getRecipe`
 * returns `undefined` instead, because the `agent` command must tell an
 * unknown topic apart from a failure.
 */
function missing(file: string): never {
  throw new Error(
    `No recipe is embedded for prompt topic "${file}". This is a packaging fault: TOPICS lists a topic with no agent/${file}.md behind it.`
  );
}

/** Every exported topic as a render function, keyed by topic name. */
export const PROMPTS: Record<PromptTopic, (options?: PromptOptions) => string> =
  Object.fromEntries(
    TOPICS.map((topic) => [
      topic,
      (options?: PromptOptions) => getPrompt(topic, options),
    ])
  ) as Record<PromptTopic, (options?: PromptOptions) => string>;
