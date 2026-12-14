import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { AST_GREP_VERSION } from "../src/rules/capabilities";
import {
  astGrepRuleJsonSchema,
  upstreamAstGrepRuleJsonSchema,
} from "../src/schemas/ast-grep-rule";
import { builtDirectory } from "./support/built-cli";

const distributionDirectory = builtDirectory();
const entryPath = resolve(distributionDirectory, "ast-grep-rule-schema.js");

/**
 * Import the BUILT entry, the way a consumer of
 * `@taskless/cli/ast-grep-rule-schema` does, so a published entry that fails
 * to load or loads something the source did not shows up here.
 */
async function importBuilt(): Promise<Record<string, unknown>> {
  const url = pathToFileURL(entryPath).href;
  return (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
}

/**
 * The exact public surface, hand-maintained: an exported name is a promise,
 * and the module behind this entry is one the CLI also uses internally.
 */
const PUBLIC_EXPORTS = [
  "AST_GREP_VERSION",
  "REGEX_NEEDS_KIND",
  "REGEX_NEEDS_KIND_HINT",
  "astGrepRuleJsonSchema",
  "astGrepRuleSchema",
  "findRegexWithoutKind",
  "upstreamAstGrepRuleJsonSchema",
  "upstreamAstGrepRuleSchema",
  "withTasklessConstraints",
] as const;

type Schema = Record<string, unknown> & { $defs: Record<string, unknown> };

describe("the published ast-grep rule schema entry", () => {
  it("exports exactly the promised surface", async () => {
    const built = await importBuilt();
    expect(Object.keys(built).toSorted()).toEqual(
      [...PUBLIC_EXPORTS].toSorted()
    );
  });

  it("publishes the schema validate applies, constraints included", async () => {
    const built = await importBuilt();
    expect(built.astGrepRuleJsonSchema).toEqual(astGrepRuleJsonSchema);
    const definitions = (built.astGrepRuleJsonSchema as Schema).$defs;
    expect(definitions).toHaveProperty("TasklessPinsKind");
    for (const name of ["SerializableRule", "Relation"]) {
      expect(definitions[name]).toMatchObject({
        if: { required: ["regex"] },
        // A JSON Schema keyword in an expected value, never awaited.
        // eslint-disable-next-line unicorn/no-thenable
        then: { $ref: "#/$defs/TasklessPinsKind" },
      });
    }
  });

  it("publishes the upstream schema compiled from zod, without if/then", async () => {
    const built = await importBuilt();
    expect(built.upstreamAstGrepRuleJsonSchema).toEqual(
      upstreamAstGrepRuleJsonSchema
    );
    expect(JSON.stringify(built.upstreamAstGrepRuleJsonSchema)).not.toMatch(
      /"(if|then)":|TasklessPinsKind/
    );
  });

  it("rebuilds the constrained schema from the upstream one", async () => {
    const built = await importBuilt();
    const add = built.withTasklessConstraints as (
      schema: Record<string, unknown>
    ) => Record<string, unknown>;
    expect(add(built.upstreamAstGrepRuleJsonSchema as Schema)).toEqual(
      built.astGrepRuleJsonSchema
    );
  });

  it("names the ast-grep release it came from", async () => {
    const built = await importBuilt();
    expect(built.AST_GREP_VERSION).toBe(AST_GREP_VERSION);
    // The vendored file records the release it was fetched from; the
    // published constant must agree with it, or a consumer is told one
    // version and handed another's schema.
    for (const key of [
      "astGrepRuleJsonSchema",
      "upstreamAstGrepRuleJsonSchema",
    ]) {
      expect((built[key] as Schema).$comment).toContain(
        `ast-grep v${AST_GREP_VERSION} `
      );
    }
  });

  it("freezes the schemas so a consumer cannot edit the CLI's copy", async () => {
    const built = await importBuilt();
    const schema = built.astGrepRuleJsonSchema as Schema;
    expect(Object.isFrozen(schema)).toBe(true);
    expect(Object.isFrozen(schema.$defs.SerializableRule)).toBe(true);
    // A tool that rewrites schemas in place works on a clone.
    const copy = structuredClone(schema);
    copy.additionalProperties = false;
    expect(copy.additionalProperties).toBe(false);
  });

  it("publishes the zod schemas the JSON Schemas are compiled from", async () => {
    const built = await importBuilt();
    type Parser = { safeParse: (value: unknown) => { success: boolean } };
    const upstream = built.upstreamAstGrepRuleSchema as Parser;
    const constrained = built.astGrepRuleSchema as Parser;
    const unanchored = {
      id: "x",
      language: "TypeScript",
      rule: { regex: "^foo" },
    };
    // ast-grep accepts a bare regex; Taskless does not.
    expect(upstream.safeParse(unanchored).success).toBe(true);
    expect(constrained.safeParse(unanchored).success).toBe(false);
    expect(
      constrained.safeParse({
        ...unanchored,
        rule: { kind: "string", regex: "^foo" },
      }).success
    ).toBe(true);
  });

  it("reports a regex without a kind where validate does", async () => {
    const built = await importBuilt();
    const find = built.findRegexWithoutKind as (
      rule: unknown
    ) => { path: (string | number)[] }[];
    expect(
      find({
        id: "x",
        language: "TypeScript",
        rule: { kind: "identifier", has: { regex: "^foo" } },
      }).map(({ path }) => path)
    ).toEqual([["rule", "has"]]);
    expect(
      find({ rule: { kind: "string", regex: "^foo" } }).map(({ path }) => path)
    ).toEqual([]);
    expect(built.REGEX_NEEDS_KIND).toBe("sg-regex-needs-kind");
  });

  it("is typed for consumers", async () => {
    const types = await readFile(
      resolve(distributionDirectory, "ast-grep-rule-schema/index.d.ts"),
      "utf8"
    );
    expect(types).toContain("upstreamAstGrepRuleJsonSchema");
    expect(types).toContain("findRegexWithoutKind");
    expect(types).toContain("AstGrepRule");
  });

  it("is a library module, not an executable script", async () => {
    const source = await readFile(entryPath, "utf8");
    expect(source.startsWith("#!")).toBe(false);
  });
});
