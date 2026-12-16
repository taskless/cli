import { z } from "zod";

import { ENGINES } from "../rules/layout";

/** Output schema for `taskless rule list --json` on success */
export const outputSchema = z.object({
  success: z.literal(true),
  rules: z
    .array(
      z.object({
        ruleId: z
          .string()
          .describe(
            "The rule's id: its directory name under `.taskless/rules/<engine>/`"
          ),
        engine: z.enum(ENGINES).describe("The engine that runs the rule"),
        path: z
          .string()
          .describe(
            "The rule's directory, relative to the project root. `validate` and `verify` take it"
          ),
      })
    )
    .describe(
      "Every rule on disk, grouped by engine and sorted by id. Empty when the project has none"
    ),
});
