/**
 * Public entry for `@taskless/cli/ast-grep-rule-schema`.
 *
 * The ast-grep rule JSON Schema this CLI validates rules against, as data. A
 * host that generates ast-grep rules (the Taskless cloud generator hands this
 * schema to a model as its tool input schema) reads the schema `validate`
 * applies, rather than a copy fetched from some other ast-grep release.
 *
 * Two forms, because not every consumer can take the second keyword pair:
 *
 * - {@link astGrepRuleJsonSchema}: upstream's schema with the Taskless
 *   constraints folded in. Today that is `sg-regex-needs-kind`, stated as
 *   `if: { required: [regex] }, then: { $ref: "#/$defs/TasklessPinsKind" }`
 *   on `$defs.SerializableRule` and `$defs.Relation`. This is what `taskless
 *   validate` and `verify` enforce, and what an editor should be given.
 * - {@link upstreamAstGrepRuleJsonSchema}: the vendored upstream schema,
 *   verbatim. For tooling that cannot read `if`/`then` (JSON-Schema-to-Zod
 *   converters, strict tool-input schemas). The constraint it drops is still
 *   checkable with {@link findRegexWithoutKind}, the same function `validate`
 *   uses, so a host need not re-implement it.
 *
 * {@link withTasklessConstraints} is the function that turns the second into
 * the first, for a host that has transformed the upstream schema first.
 *
 * Both schemas are from ast-grep {@link AST_GREP_VERSION}, the release this
 * CLI pins and runs. `$comment` on each names the source URL as well.
 *
 * The schema objects are deeply frozen: they are the very objects the CLI
 * validates with, and a tool that rewrites a schema in place (adding
 * `additionalProperties: false` for a strict tool schema, say) must work on a
 * `structuredClone` rather than change what every other import sees.
 *
 * Nothing here reaches the filesystem, a process, the network or the command
 * tree, so a Worker can import it; the build fails rather than emitting an
 * entry whose graph reaches a host capability. Unlike `@taskless/cli/schemas`
 * it bundles no zod either: it is JSON and the one walker above.
 */

// The `.js` extensions are deliberate, for the reason they are on the prompts
// and layout entries: `tsc` copies these specifiers verbatim into
// `dist/ast-grep-rule-schema/index.d.ts`, and an extensionless one fails to
// resolve for a consumer on `moduleResolution: node16`/`nodenext`.
import {
  astGrepRuleJsonSchema as constrained,
  upstreamAstGrepRuleJsonSchema as upstream,
} from "../schemas/ast-grep-rule-json.js";

export {
  findRegexWithoutKind,
  REGEX_NEEDS_KIND,
  REGEX_NEEDS_KIND_HINT,
  withTasklessConstraints,
  type JsonObject,
  type RegexWithoutKind,
} from "../schemas/ast-grep-rule-json.js";

export {
  /**
   * The ast-grep release both schemas come from, and the one this CLI runs.
   * The same constant `@taskless/cli/node/runtimes` publishes.
   */
  AST_GREP_VERSION,
} from "../rules/capabilities.js";

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * ast-grep's rule JSON Schema plus the Taskless constraints, as `validate`
 * applies it. Uses `if`/`then`; see {@link upstreamAstGrepRuleJsonSchema} for
 * tooling that cannot.
 */
export const astGrepRuleJsonSchema: Readonly<Record<string, unknown>> =
  deepFreeze(constrained);

/**
 * ast-grep's rule JSON Schema verbatim, without the Taskless constraints.
 * Check the dropped `sg-regex-needs-kind` with {@link findRegexWithoutKind}.
 */
export const upstreamAstGrepRuleJsonSchema: Readonly<Record<string, unknown>> =
  deepFreeze(upstream);
