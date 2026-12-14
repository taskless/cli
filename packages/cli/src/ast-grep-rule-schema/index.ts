/**
 * Public entry for `@taskless/cli/ast-grep-rule-schema`.
 *
 * The ast-grep rule schema this CLI validates rules against. A host that
 * generates ast-grep rules (the Taskless cloud generator hands it to a model
 * as its tool input schema) works from the schema `validate` applies, rather
 * than a copy fetched from some other ast-grep release.
 *
 * ## One source: zod
 *
 * The rule shape is a zod schema generated from ast-grep's own `rule.json`
 * (`src/generated/ast-grep-rule-zod.ts`, regenerated with every ast-grep
 * upgrade). Every other form here is derived from it:
 *
 * - {@link upstreamAstGrepRuleSchema}: that zod schema, ast-grep's shape
 *   alone. Its inferred type is {@link AstGrepRule}.
 * - {@link astGrepRuleSchema}: the same plus the Taskless constraints, as
 *   `validate` parses with it. Today that is `sg-regex-needs-kind`.
 * - {@link upstreamAstGrepRuleJsonSchema}: the first, compiled with
 *   `z.toJSONSchema`. It keeps ast-grep's definition names
 *   (`$defs.SerializableRule`, `$defs.Relation`, …) and carries no
 *   `if`/`then`, for tooling that cannot read them (JSON-Schema-to-Zod
 *   converters, strict tool-input schemas).
 * - {@link astGrepRuleJsonSchema}: the same with the constraints written in
 *   as `if: { required: [regex] }, then: { $ref: "#/$defs/TasklessPinsKind" }`
 *   on `$defs.SerializableRule` and `$defs.Relation`. What an editor, or a
 *   model, should be given.
 *
 * A host using the upstream forms keeps the dropped constraint with
 * {@link findRegexWithoutKind}, the function `validate` uses for it.
 * {@link withTasklessConstraints} turns the upstream JSON Schema into the
 * constrained one.
 *
 * Both schemas come from ast-grep {@link AST_GREP_VERSION}, the release this
 * CLI pins and runs.
 *
 * The JSON Schema objects are deeply frozen, because they are the objects the
 * CLI itself uses. A tool that rewrites a schema in place (adding
 * `additionalProperties: false` for a strict tool schema, say) must work on a
 * `structuredClone`.
 *
 * Nothing here reaches the filesystem, a process, the network or the command
 * tree, so a Worker can import it; the build fails rather than emitting an
 * entry whose graph reaches a host capability. It bundles its own zod, as
 * `@taskless/cli/schemas` does, so a parse means the same thing wherever it
 * runs.
 */

// The `.js` extensions are deliberate, for the reason they are on the prompts
// and layout entries: `tsc` copies these specifiers verbatim into
// `dist/ast-grep-rule-schema/index.d.ts`, and an extensionless one fails to
// resolve for a consumer on `moduleResolution: node16`/`nodenext`.
import {
  astGrepRuleJsonSchema as constrained,
  upstreamAstGrepRuleJsonSchema as upstream,
} from "../schemas/ast-grep-rule.js";

export {
  astGrepRuleSchema,
  findRegexWithoutKind,
  REGEX_NEEDS_KIND,
  REGEX_NEEDS_KIND_HINT,
  withTasklessConstraints,
  type JsonObject,
  type RegexWithoutKind,
} from "../schemas/ast-grep-rule.js";

export {
  /** ast-grep's rule shape as zod, without the Taskless constraints. */
  astGrepRule as upstreamAstGrepRuleSchema,
  type AstGrepRule,
  type Relation,
  type SerializableRule,
} from "../generated/ast-grep-rule-zod.js";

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
 * ast-grep's rule JSON Schema without the Taskless constraints. Check the
 * dropped `sg-regex-needs-kind` with {@link findRegexWithoutKind}.
 */
export const upstreamAstGrepRuleJsonSchema: Readonly<Record<string, unknown>> =
  deepFreeze(upstream);
