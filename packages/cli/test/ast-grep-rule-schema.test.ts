import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

import { formatSourceArtifact } from "../scripts/artifacts";
import { generateAstGrepZodModule } from "../scripts/ast-grep-zod-codegen";
import upstreamSchema from "../src/generated/ast-grep-rule-schema.json";
import { astGrepRule } from "../src/generated/ast-grep-rule-zod";
import {
  astGrepRuleJsonSchema,
  astGrepRuleSchema,
  findRegexWithoutKind,
  upstreamAstGrepRuleJsonSchema,
} from "../src/schemas/ast-grep-rule";

/**
 * The regex/kind pairing (`sg-regex-needs-kind`), stated once in the JSON
 * Schema and mirrored by the zod check `validate` runs. See taskless/cli#671.
 */

const BASE = {
  id: "probe",
  language: "TypeScript",
  severity: "error",
  message: "probe",
};

/** The dotted paths `validate` would refuse, for a rule file body. */
function refused(file: Record<string, unknown>): string[] {
  return findRegexWithoutKind({ ...BASE, ...file }).map(({ path }) =>
    path.join(".")
  );
}

describe("findRegexWithoutKind", () => {
  it("accepts a regex with a sibling kind", () => {
    expect(refused({ rule: { kind: "identifier", regex: "^a$" } })).toEqual([]);
  });

  it("refuses a regex at the top of `rule`", () => {
    expect(refused({ rule: { regex: "^a$" } })).toEqual(["rule"]);
  });

  it("refuses a regex inside `constraints.<VAR>`", () => {
    expect(
      refused({
        rule: { pattern: "foo($A)" },
        constraints: { A: { regex: "^a$" } },
      })
    ).toEqual(["constraints.A"]);
  });

  it("refuses a regex inside `utils.<name>`", () => {
    expect(
      refused({
        rule: { matches: "is-a" },
        utils: { "is-a": { regex: "^a$" } },
      })
    ).toEqual(["utils.is-a"]);
  });

  it("refuses a regex inside `not`", () => {
    expect(
      refused({ rule: { kind: "identifier", not: { regex: "^a$" } } })
    ).toEqual(["rule.not"]);
  });

  it("refuses a regex in nested `has` and `inside` sub-rules", () => {
    expect(
      refused({
        rule: {
          kind: "call_expression",
          has: {
            field: "function",
            kind: "member_expression",
            has: { regex: "^rpc$" },
          },
          inside: { regex: "^async" },
        },
      })
    ).toEqual(["rule.has.has", "rule.inside"]);
  });

  it("refuses a regex in `precedes`, `follows`, and `any`/`all` items", () => {
    expect(
      refused({
        rule: {
          kind: "identifier",
          precedes: { regex: "a" },
          follows: { regex: "b" },
          any: [{ kind: "x" }, { regex: "c" }],
          all: [{ kind: "x" }, { regex: "d" }],
        },
      })
    ).toEqual(["rule.precedes", "rule.follows", "rule.any.1", "rule.all.1"]);
  });

  it("reaches every other rule position the schema allows", () => {
    expect(
      refused({
        rule: {
          kind: "identifier",
          has: { kind: "x", stopBy: { regex: "a" } },
          nthChild: { position: 1, ofRule: { regex: "b" } },
          matches: { "util-call": { ARG: { regex: "c" } } },
        },
        fix: { template: "", expandEnd: { regex: "d" } },
        rewriters: [{ id: "rw", rule: { regex: "e" } }],
      })
    ).toEqual([
      "rule.has.stopBy",
      "rule.nthChild.ofRule",
      "rule.matches.util-call.ARG",
      "fix.expandEnd",
      "rewriters.0.rule",
    ]);
  });

  describe("kind supplied through a sibling `any` or `all`", () => {
    it("accepts a sibling `any` whose every branch pins a kind", () => {
      expect(
        refused({
          rule: { pattern: "foo($X)" },
          constraints: {
            X: {
              any: [{ kind: "identifier" }, { kind: "property_identifier" }],
              regex: "^rpc$",
            },
          },
        })
      ).toEqual([]);
    });

    it("refuses a sibling `any` with a branch that pins no kind", () => {
      expect(
        refused({
          rule: { pattern: "foo($X)" },
          constraints: {
            X: {
              any: [{ kind: "identifier" }, { pattern: "$A.$B" }],
              regex: "^rpc$",
            },
          },
        })
      ).toEqual(["constraints.X"]);
    });

    it("refuses an empty sibling `any`", () => {
      expect(refused({ rule: { any: [], regex: "^a$" } })).toEqual(["rule"]);
    });

    it("accepts a sibling `all` with one branch that pins a kind", () => {
      expect(
        refused({
          rule: {
            all: [{ pattern: "$A" }, { kind: "identifier" }],
            regex: "a",
          },
        })
      ).toEqual([]);
    });

    it("accepts kinds pinned through nested `any`/`all`", () => {
      expect(
        refused({
          rule: {
            any: [
              { kind: "identifier" },
              { all: [{ has: { kind: "x" } }, { kind: "member_expression" }] },
              { any: [{ kind: "a" }, { kind: "b" }] },
            ],
            regex: "^rpc",
          },
        })
      ).toEqual([]);
    });

    it("does not count a kind inside `not` or a relation", () => {
      expect(
        refused({
          rule: {
            all: [{ not: { kind: "x" } }, { has: { kind: "y" } }],
            regex: "a",
          },
        })
      ).toEqual(["rule"]);
    });
  });
});

describe("astGrepRuleSchema", () => {
  it("reports every unanchored regex as an attributed issue", () => {
    const result = astGrepRuleSchema.safeParse({
      ...BASE,
      rule: { kind: "identifier", has: { regex: "a" } },
      constraints: { A: { regex: "b" } },
    });
    expect(result.success).toBe(false);
    const issues = result.error?.issues ?? [];
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "rule.has",
      "constraints.A",
    ]);
    for (const issue of issues) {
      expect(issue.code).toBe("custom");
      expect(issue.message).toMatch(/--debug-query=ast/);
      expect(issue.code === "custom" && issue.params).toEqual({
        constraintId: "sg-regex-needs-kind",
      });
    }
  });

  // zod skips a refinement attached to a schema that already failed, so the
  // pairing must not hang off the upstream schema: a rule with an unrelated
  // mistake would hide its regex problem for a whole extra round.
  it("still reports the pairing when another field fails the schema", () => {
    const result = astGrepRuleSchema.safeParse({
      ...BASE,
      severity: 3,
      rule: { regex: "a" },
    });
    expect(result.success).toBe(false);
    const issues = result.error?.issues ?? [];
    expect(
      issues.map((issue) => [
        issue.path.join("."),
        issue.code,
        issue.code === "custom" ? issue.params : undefined,
      ])
    ).toEqual([
      ["severity", "invalid_union", undefined],
      ["rule", "custom", { constraintId: "sg-regex-needs-kind" }],
    ]);
  });

  it("still reports the pairing when the rule is missing a required field", () => {
    const { language: _language, ...withoutLanguage } = BASE;
    const result = astGrepRuleSchema.safeParse({
      ...withoutLanguage,
      rule: { regex: "a" },
    });
    const issues = result.error?.issues ?? [];
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "language",
      "rule",
    ]);
    const last = issues.at(-1);
    expect(last?.code === "custom" && last.params).toEqual({
      constraintId: "sg-regex-needs-kind",
    });
  });

  it("reports upstream schema failures unchanged when no regex is involved", () => {
    const upstream = z
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      .fromJSONSchema(upstreamSchema as any);
    for (const input of [
      { ...BASE, severity: 3, rule: { kind: "identifier" } },
      { ...BASE, rule: { kind: 3 } },
      { id: "probe", rule: { kind: "identifier" } },
    ]) {
      const result = astGrepRuleSchema.safeParse(input);
      expect(result.success).toBe(false);
      expect(result.error?.issues).toEqual(
        upstream.safeParse(input).error?.issues
      );
    }
  });

  it("refuses input that is not a rule object at all", () => {
    for (const input of [undefined, null, "rule", []]) {
      expect(astGrepRuleSchema.safeParse(input).success).toBe(false);
    }
  });

  it("returns the rule unchanged when it passes", () => {
    const rule = { ...BASE, rule: { kind: "identifier", regex: "^a$" } };
    expect(astGrepRuleSchema.parse(rule)).toEqual(rule);
  });

  it("accepts a regex anchored by a sibling `any` of kinds", () => {
    expect(
      astGrepRuleSchema.safeParse({
        ...BASE,
        rule: { any: [{ kind: "a" }, { kind: "b" }], regex: "x" },
      }).success
    ).toBe(true);
  });
});

describe("astGrepRuleJsonSchema", () => {
  const definitions = astGrepRuleJsonSchema.$defs as Record<
    string,
    Record<string, unknown>
  >;

  it("states the pairing on every rule definition", () => {
    for (const name of ["SerializableRule", "Relation"]) {
      expect(definitions[name]?.if).toEqual({ required: ["regex"] });
      expect(definitions[name]?.then).toEqual({
        $ref: "#/$defs/TasklessPinsKind",
      });
    }
    expect(definitions.TasklessPinsKind?.description).toMatch(
      /sg-regex-needs-kind/
    );
  });

  it("changes nothing else about the upstream schema", () => {
    const stripped = structuredClone(astGrepRuleJsonSchema) as {
      $defs: Record<string, Record<string, unknown>>;
    };
    delete stripped.$defs.TasklessPinsKind;
    for (const name of ["SerializableRule", "Relation"]) {
      delete stripped.$defs[name]?.if;
      delete stripped.$defs[name]?.then;
    }
    expect(stripped).toEqual(upstreamAstGrepRuleJsonSchema);
  });
});

type Node = Record<string, unknown>;

/** Annotations zod writes beside a nullable union rather than inside it. */
const OUTER = new Set(["description", "default", "example", "format", "title"]);
const SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

/**
 * Rewrite a JSON Schema into one spelling of what it says, so upstream's file
 * and the schema compiled from zod can be compared for meaning:
 *
 * - `type: [T, "null"]` becomes `anyOf: [{ type: T, … }, { type: "null" }]`,
 *   zod's spelling, with annotations kept outside the union as zod keeps them;
 * - `propertyNames: { type: "string" }`, `additionalProperties: true` and
 *   `properties: {}` go, since every object key is a string and both admit
 *   unknown keys already;
 * - the safe-integer bounds `z.int()` adds go, since no rule file reaches
 *   them.
 */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonical(item));
  if (typeof value !== "object" || value === null) return value;
  const node: Node = {};
  for (const [key, child] of Object.entries(value as Node)) {
    node[key] = canonical(child);
  }
  if (Array.isArray(node.type) && node.type.includes("null")) {
    const type = (node.type as string[]).find((t) => t !== "null");
    const outer: Node = {};
    const inner: Node = { type };
    for (const [key, child] of Object.entries(node)) {
      if (key === "type") continue;
      (OUTER.has(key) ? outer : inner)[key] = child;
    }
    return { ...outer, anyOf: [inner, { type: "null" }] };
  }
  if (
    typeof node.propertyNames === "object" &&
    (node.propertyNames as Node).type === "string"
  ) {
    delete node.propertyNames;
  }
  if (node.additionalProperties === true) delete node.additionalProperties;
  if (
    typeof node.properties === "object" &&
    Object.keys(node.properties as Node).length === 0
  ) {
    delete node.properties;
  }
  if (node.maximum === SAFE_INTEGER) delete node.maximum;
  if (node.minimum === -SAFE_INTEGER) delete node.minimum;
  return node;
}

describe("the generated zod schema", () => {
  const packageRoot = resolve(import.meta.dirname, "..");

  it("is what the generator makes of the vendored upstream schema", async () => {
    // The zod module is committed, and generated from the JSON beside it.
    // Regenerate with `pnpm --filter @taskless/cli generate:ast-grep-zod`.
    const path = join(packageRoot, "src/generated/ast-grep-rule-zod.ts");
    const expected = await formatSourceArtifact(
      path,
      generateAstGrepZodModule(upstreamSchema, upstreamSchema.$comment)
    );
    expect(readFileSync(path, "utf8")).toBe(expected);
  });

  it("compiles to a JSON Schema that says what upstream's says", () => {
    // Same definitions under the same names, same properties, same
    // constraints and annotations; only spelling differs (see `canonical`).
    expect(Object.keys(upstreamAstGrepRuleJsonSchema.$defs as Node)).toEqual(
      Object.keys(upstreamSchema.$defs)
    );
    expect(canonical(upstreamAstGrepRuleJsonSchema)).toEqual(
      canonical(upstreamSchema)
    );
  });

  it("parses every rule in this repository as upstream's schema does", () => {
    const fromUpstream = z
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      .fromJSONSchema(upstreamSchema as any);
    const rules = join(packageRoot, "../../.taskless/rules/sg");
    const ids = readdirSync(rules);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const rule: unknown = parseYaml(
        readFileSync(join(rules, id, `${id}.yml`), "utf8")
      );
      expect(astGrepRule.safeParse(rule).success, id).toBe(
        fromUpstream.safeParse(rule).success
      );
      expect(astGrepRule.safeParse(rule).success, id).toBe(true);
    }
  });
});
