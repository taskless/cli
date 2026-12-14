import { readFileSync } from "node:fs";

import { generateAstGrepZodModule } from "./ast-grep-zod-codegen";
import { packageFile, writeSourceArtifact } from "./artifacts";

/**
 * Regenerate `src/generated/ast-grep-rule-zod.ts` from the vendored
 * `ast-grep-rule-schema.json`, without fetching. `fetch-ast-grep-schema.ts`
 * does this too after every fetch; this is for a change to the generator
 * itself.
 */
const schema = JSON.parse(
  readFileSync(
    packageFile("src", "generated", "ast-grep-rule-schema.json"),
    "utf8"
  )
) as Record<string, unknown>;
const output = packageFile("src", "generated", "ast-grep-rule-zod.ts");
await writeSourceArtifact(
  output,
  generateAstGrepZodModule(schema, String(schema["$comment"]))
);
console.log(`Written to: ${output}`);
