// The `.js` extension is deliberate and is the only import in the package that
// carries one. This module is the published entry for `@taskless/cli/prompts`,
// so `tsc` copies this specifier verbatim into `dist/prompts/index.d.ts`. An
// extensionless specifier there fails to resolve for a consumer on
// `moduleResolution: node16`/`nodenext`, which is a trap we would be shipping
// rather than hitting ourselves. Both the type-checker and Vite map `.js` back
// to this `.ts` source, so nothing else changes.
import {
  getRawRecipe,
  getRecipe,
  getRecipeSections,
  getRecipeSlots,
  getRenderedRecipe,
  TASKLESS_CLI_MARKER,
  type RecipeOptions,
  type RecipeSectionInfo,
  type RecipeSlot,
  type RawRecipeText,
  type RecipeText,
} from "./recipes.js";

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
 * Two of them let a host assemble a recipe from parts rather than restate
 * what it must ignore:
 *
 * - `slots` replaces a named passage (an extension point) with the host's
 *   own text, or transforms it with a function. {@link listPromptSlots}
 *   names a topic's slots and shows each one's text.
 * - `sections` prints only some `## ` sections. {@link listPromptSections}
 *   names them.
 *
 * Both are applied after the recipe renders, so a host's text is printed
 * verbatim. Neither changes anything when omitted: the text stays
 * byte-identical to the same options without them.
 */
export type PromptOptions = RecipeOptions;

/** {@link PromptOptions} for {@link getRawInstructions}, which fills no slots. */
export type RawPromptOptions = Omit<PromptOptions, "slots" | "sections">;

/**
 * What a host supplies for one slot: the passage to print in its place, or a
 * function from the recipe's own passage to the one to print. An empty
 * result removes the passage. A slot over a numbered step keeps the step's
 * number, so the text is the step without it. A slot may sit inside another:
 * the inner one is filled first, and replacing the outer one replaces both.
 */
export type { SlotContent as PromptSlot } from "./slots.js";

/** Which sections {@link PromptOptions.sections} prints. */
export type { SectionFilter as PromptSectionFilter } from "./sections.js";

/** One slot of a topic, from {@link listPromptSlots}. */
export type PromptSlotInfo = RecipeSlot;

/** One section of a topic, from {@link listPromptSections}. */
export type PromptSectionInfo = RecipeSectionInfo;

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
  return required(getRecipe(topic, forHost(options)), topic);
}

/**
 * A prompt's text together with the sprintf variable names its template
 * contains. The names come from `sprintf-js`'s own parse, not from a pattern
 * match over the text.
 */
export type Instructions = RecipeText;

/**
 * Render a prompt and report which variables its template carries.
 *
 * `text` is byte-identical to {@link getPrompt} for the same arguments; the
 * addition is `variables`, which tells a consumer what this topic's template
 * was parameterized by without making them parse it.
 *
 * @throws when the topic has no canonical recipe in the build.
 */
export function getInstructions(
  topic: PromptTopic,
  options?: PromptOptions
): Instructions {
  return required(getRenderedRecipe(topic, forHost(options)), topic);
}

/**
 * An unrendered prompt: {@link Instructions} plus `defaults`, the package's
 * value for each of its `variables`.
 */
export type RawInstructions = RawRecipeText;

/**
 * The **unrendered** template for a prompt, the variables it contains, and
 * the package's default value for each.
 *
 * Use this when the host knows a value the package cannot: which launcher the
 * reader will actually use, which package manager the target repository runs.
 * Render it with `sprintf-js`'s named-argument form, spreading `defaults`
 * first so the host supplies only what it overrides:
 *
 * ```ts
 * const { text, defaults } = getRawInstructions("route");
 * const prompt = sprintf(text, {
 *   ...defaults,
 *   PACKAGE_MANAGER_DLX: "pnpm dlx",
 * });
 * ```
 *
 * `defaults` covers every variable, including the version pins, the
 * custom-rule threshold and the invocation markers, so
 * `sprintf(text, defaults)` is {@link getPrompt}'s text for the same options.
 * The text is the source template verbatim, so its `%%` escapes are intact and
 * it is safe to render exactly once.
 *
 * @throws when the topic has no canonical recipe in the build.
 */
export function getRawInstructions(
  topic: PromptTopic,
  options?: RawPromptOptions
): RawInstructions {
  return required(getRawRecipe(topic, forHost(options)), topic);
}

/**
 * The extension points a topic carries, in recipe order, each with the text
 * the recipe prints there for these options: what a `slots` function
 * receives, and what a string replaces.
 *
 * Slot names are stable across releases the way exported topic names are. A
 * renamed or removed slot is a breaking change, and a host passing a name the
 * recipe no longer carries gets a throw rather than silently ignored text.
 *
 * @throws when the topic has no canonical recipe in the build.
 */
export function listPromptSlots(
  topic: PromptTopic,
  options?: RawPromptOptions
): PromptSlotInfo[] {
  return required(getRecipeSlots(topic, forHost(options)), topic);
}

/**
 * The `## ` sections a topic carries, in recipe order, by the names
 * {@link PromptOptions.sections} takes.
 *
 * Section names are the slugs of their headings, so a reworded heading
 * renames its section. Pin the ones a host depends on in its own tests.
 *
 * @throws when the topic has no canonical recipe in the build.
 */
export function listPromptSections(
  topic: PromptTopic,
  options?: RawPromptOptions
): PromptSectionInfo[] {
  return required(getRecipeSections(topic, forHost(options)), topic);
}

/**
 * Default the invocation to the agent-fill marker for a host that passed none.
 *
 * The shared render path falls back to THIS BUILD's invocation, which is right
 * for `taskless agent <topic>` and wrong here. A host that imported this
 * package never launched it, so a nightly's
 * `npx @taskless/cli-nightly@<version>` names a command its reader does not
 * have, and puts the version back into a `header: false` render whose whole
 * point is a body that stays the same across CLI versions (taskless/cli#469).
 * A release build already rendered the marker, which is why the defect only
 * showed on a nightly.
 */
function forHost(options: PromptOptions = {}): PromptOptions {
  return { ...options, invocation: options.invocation ?? TASKLESS_CLI_MARKER };
}

/**
 * Turn a missing topic into the same packaging-fault error {@link getPrompt}
 * raises. `getRecipe` keeps its `undefined` contract because the `agent`
 * command must tell an unknown topic apart from a failure; the public
 * accessors do not, because an unknown `PromptTopic` cannot type-check.
 */
function required<T>(value: T | undefined, topic: string): T {
  if (value === undefined) {
    throw new Error(
      `No recipe is embedded for prompt topic "${topic}". This is a packaging fault: TOPICS lists a topic with no agent/${topic}.md behind it.`
    );
  }
  return value;
}

/** Every exported topic as a render function, keyed by topic name. */
export const PROMPTS: Record<PromptTopic, (options?: PromptOptions) => string> =
  Object.fromEntries(
    TOPICS.map((topic) => [
      topic,
      (options?: PromptOptions) => getPrompt(topic, options),
    ])
  ) as Record<PromptTopic, (options?: PromptOptions) => string>;
