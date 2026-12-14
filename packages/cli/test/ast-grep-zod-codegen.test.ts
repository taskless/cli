import { describe, expect, it } from "vitest";

import { generateAstGrepZodModule } from "../scripts/ast-grep-zod-codegen";

/**
 * The generator's refusals. Its promise is that an upstream schema using
 * anything outside the subset it handles fails the ast-grep upgrade loudly
 * rather than generating a weaker schema; the freshness and fidelity tests
 * only ever run it on today's `rule.json`, so these feed it fragments that
 * break each rule directly.
 */
function generate(schema: Record<string, unknown>): string {
  return generateAstGrepZodModule(schema, "test");
}

const RULE = {
  type: "object",
  properties: { rule: { $ref: "#/$defs/Rule" } },
  required: ["rule"],
};

describe("generateAstGrepZodModule", () => {
  it("generates the subset it handles", () => {
    const source = generate({
      ...RULE,
      $defs: {
        Rule: {
          description: "a rule",
          type: "object",
          properties: {
            kind: { type: ["string", "null"] },
            all: { type: "array", items: { $ref: "#/$defs/Rule" } },
            stopBy: {
              oneOf: [{ type: "string", enum: ["end"] }, { const: 1 }],
            },
          },
        },
      },
    });
    expect(source).toContain("export type Rule =");
    expect(source).toContain("export const Rule: z.ZodType<Rule> =");
    expect(source).toContain("get all()");
    expect(source).toContain("z.xor(");
    expect(source).toContain('astGrepRuleRegistry.add(Rule, {"id":"Rule"');
  });

  it("refuses a keyword outside the subset, wherever it appears", () => {
    expect(() =>
      generate({ ...RULE, $defs: { Rule: { type: "string", pattern: "^a" } } })
    ).toThrow('unsupported keyword "pattern"');
    expect(() =>
      generate({
        ...RULE,
        $defs: { Rule: { type: "object" } },
        properties: { rule: { $ref: "#/$defs/Rule" }, x: { allOf: [] } },
      })
    ).toThrow('unsupported keyword "allOf"');
    expect(() => generate({ ...RULE, $defs: { Rule: true }, if: {} })).toThrow(
      'unsupported root keyword "if"'
    );
  });

  it("refuses a type it does not handle", () => {
    expect(() =>
      generate({ ...RULE, $defs: { Rule: { type: "number" } } })
    ).toThrow('unsupported type "number"');
    expect(() =>
      generate({ ...RULE, $defs: { Rule: { type: ["string", "integer"] } } })
    ).toThrow("unsupported type");
  });

  it("refuses a reference it cannot resolve", () => {
    expect(() => generate({ ...RULE, $defs: {} })).toThrow(
      "unknown $ref #/$defs/Rule"
    );
    expect(() =>
      generate({
        ...RULE,
        properties: { rule: { $ref: "https://example.com/rule.json" } },
        $defs: {},
      })
    ).toThrow("unsupported $ref");
  });

  it("refuses definitions that read each other directly", () => {
    // Inside an object property a reference is a getter, read on first use.
    // In a union it is read when the module loads, so a cycle there has no
    // order to declare it in.
    expect(() =>
      generate({
        ...RULE,
        $defs: {
          Rule: { anyOf: [{ type: "string" }, { $ref: "#/$defs/Other" }] },
          Other: { anyOf: [{ type: "boolean" }, { $ref: "#/$defs/Rule" }] },
        },
      })
    ).toThrow("definitions read each other directly");
  });
});
