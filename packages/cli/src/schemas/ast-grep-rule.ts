import { z } from "zod";

import upstreamSchema from "../generated/ast-grep-rule-schema.json";
import { findRegexWithoutKind, REGEX_NEEDS_KIND } from "./ast-grep-rule-json";

// The JSON Schema half lives in `./ast-grep-rule-json`, which carries no zod,
// so `@taskless/cli/ast-grep-rule-schema` can publish it without bundling a
// validator a consumer did not ask for. Re-exported here so the CLI's own
// imports keep one address.
export {
  astGrepRuleJsonSchema,
  findRegexWithoutKind,
  REGEX_NEEDS_KIND,
  REGEX_NEEDS_KIND_HINT,
  type RegexWithoutKind,
} from "./ast-grep-rule-json";

/** ast-grep's rule schema as zod reads it, without the regex/kind pairing. */
const upstreamRuleSchema = z
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
  .fromJSONSchema(upstreamSchema as any);

/**
 * Zod schema for ast-grep rule validation: the official ast-grep JSON Schema
 * via `z.fromJSONSchema()`, plus the regex/kind pairing
 * {@link astGrepRuleJsonSchema} adds. zod cannot read the `if`/`then` that
 * states it there, so the pairing is checked here by hand.
 *
 * The two run side by side rather than as `upstream.superRefine(pairing)`,
 * because zod skips a refinement once the schema it is attached to has
 * failed: a rule with a mistyped `severity` would hide its regex problem
 * until the next round, which is the round this check exists to save. So the
 * outer schema accepts any input, and its one check reports the upstream
 * schema's issues first, then one issue per path
 * {@link findRegexWithoutKind} reports, each carrying `params.constraintId`
 * so `validate` can attribute it to `sg-regex-needs-kind` without matching on
 * wording.
 */
export const astGrepRuleSchema = z.unknown().superRefine((value, context) => {
  const upstream = upstreamRuleSchema.safeParse(value);
  for (const issue of upstream.error?.issues ?? []) {
    // `continue: false` keeps zod's default for a schema's own issues, which
    // `addIssue` would otherwise flip to `true`.
    context.addIssue({ ...issue, continue: false });
  }
  for (const { path, message } of findRegexWithoutKind(value)) {
    context.addIssue({
      code: "custom",
      path,
      message,
      continue: false,
      params: { constraintId: REGEX_NEEDS_KIND },
    });
  }
});

/**
 * Taskless-specific required fields, beyond what ast-grep requires.
 * ast-grep only requires `rule` + `language`; Taskless also requires
 * `id`, `severity`, and `message` for meaningful rule output.
 */
export const TASKLESS_REQUIRED_FIELDS = [
  "id",
  "language",
  "severity",
  "message",
  "rule",
] as const;
