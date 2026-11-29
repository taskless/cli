import { describe, expect, it } from "vitest";

import { findSgTraps } from "../src/rules/sg-traps";

/** The notices `validate` would print for a rule. */
function trapNotices(rule: Record<string, unknown>): string[] {
  return findSgTraps(rule).notices;
}

/** A TypeScript rule around the given `rule:` body. */
function typescript(rule: unknown, language = "TypeScript") {
  return {
    id: "probe",
    language,
    severity: "error",
    message: "m",
    rule,
  };
}

describe("$$$ beside a comma", () => {
  it("notices the trailing form in a plain pattern", () => {
    const notices = trapNotices(typescript({ pattern: "foo($A, $$$)" }));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("foo($A, $$$)");
    expect(notices[0]).toContain("strictness: ast");
  });

  it("is silent when the pattern object already declares strictness: ast", () => {
    const notices = trapNotices(
      typescript({
        pattern: {
          context: "foo($A, $$$)",
          selector: "call_expression",
          strictness: "ast",
        },
      })
    );
    expect(notices).toEqual([]);
  });

  // The mirror case: the recipe says `strictness: ast` does not rescue it, so
  // declaring it must not silence the notice.
  it("notices the leading form even under strictness: ast", () => {
    const notices = trapNotices(
      typescript({
        pattern: {
          context: "foo($$$REST, $LAST)",
          selector: "call_expression",
          strictness: "ast",
        },
      })
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("any");
  });

  // Two traps with different remedies in one pattern. Returning after the
  // first would leave an author who fixes the leading form with no word of the
  // trailing one.
  it("notices both forms when one pattern holds both", () => {
    const notices = trapNotices(
      typescript({ pattern: "foo($$$HEAD, $A, $$$TAIL)" })
    );
    expect(notices).toHaveLength(2);
    expect(notices.some((notice) => notice.includes("any"))).toBe(true);
    expect(notices.some((notice) => notice.includes("strictness: ast"))).toBe(
      true
    );
  });

  it("is silent for a standalone $$$", () => {
    expect(trapNotices(typescript({ pattern: "foo($$$)" }))).toEqual([]);
  });

  it("finds a pattern nested inside a relation", () => {
    const notices = trapNotices(
      typescript({
        kind: "expression_statement",
        has: { pattern: "foo($A, $$$)", stopBy: "end" },
      })
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("rule.has.pattern");
  });
});

describe("a sibling relation without stopBy", () => {
  it("notices follows with no stopBy", () => {
    const notices = trapNotices(
      typescript({ kind: "number", follows: { kind: "number" } })
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("follows");
    expect(notices[0]).toContain("stopBy: end");
  });

  it("notices precedes the same way", () => {
    const notices = trapNotices(
      typescript({ kind: "number", precedes: { kind: "number" } })
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("precedes");
  });

  it("is silent once stopBy is declared", () => {
    expect(
      trapNotices(
        typescript({
          kind: "number",
          follows: { kind: "number", stopBy: "end" },
        })
      )
    ).toEqual([]);
  });
});

describe("a descent relation without stopBy", () => {
  it("notices inside with no stopBy", () => {
    const notices = trapNotices(
      typescript({
        kind: "call_expression",
        not: { inside: { kind: "try_statement" } },
      })
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("rule.not.inside");
    expect(notices[0]).toContain("direct parent");
    expect(notices[0]).toContain("the `not` around it excludes nothing");
    expect(notices[0]).toContain("stopBy: end");
  });

  it("notices has with no stopBy", () => {
    const notices = trapNotices(
      typescript({
        kind: "template_string",
        has: { kind: "template_substitution" },
      })
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("rule.has");
    expect(notices[0]).toContain("direct children");
    expect(notices[0]).not.toContain("`not`");
    expect(notices[0]).toContain("stopBy: end");
  });

  it("finds one nested under constraints and utils", () => {
    const notices = trapNotices({
      ...typescript({ pattern: "$F()" }),
      constraints: { F: { kind: "identifier", inside: { kind: "program" } } },
      utils: { u: { kind: "identifier", has: { kind: "identifier" } } },
    });
    expect(notices).toHaveLength(2);
    expect(notices[0]).toContain("constraints.F.inside");
    expect(notices[1]).toContain("utils.u.has");
  });

  it("is silent once stopBy is declared, end or neighbor", () => {
    expect(
      trapNotices(
        typescript({
          kind: "call_expression",
          not: { inside: { kind: "try_statement", stopBy: "end" } },
          has: { kind: "arguments", stopBy: "neighbor" },
        })
      )
    ).toEqual([]);
  });

  // A field pins one parent-child link, which is what the default reads, so
  // the author has already said how far to look.
  it("is silent when the relation names a field", () => {
    expect(
      trapNotices(
        typescript({
          kind: "variable_declarator",
          has: { field: "name", kind: "identifier" },
        })
      )
    ).toEqual([]);
    expect(
      trapNotices(
        typescript({
          kind: "statement_block",
          inside: { field: "body", kind: "function_declaration" },
        })
      )
    ).toEqual([]);
  });
});

describe("an awaited generic call hides its callee", () => {
  const plain = {
    kind: "call_expression",
    has: { field: "function", kind: "identifier", regex: "^rpc$" },
  };

  it("notices a callee regex under TypeScript", () => {
    const notices = trapNotices(typescript(plain));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("await_expression");
  });

  it("notices it under Tsx", () => {
    expect(trapNotices(typescript(plain, "Tsx"))).toHaveLength(1);
  });

  it("is silent under any other language", () => {
    expect(trapNotices(typescript(plain, "JavaScript"))).toEqual([]);
  });

  it("notices a method callee", () => {
    const notices = trapNotices(
      typescript({
        kind: "call_expression",
        has: {
          field: "function",
          kind: "member_expression",
          has: {
            field: "property",
            kind: "property_identifier",
            regex: "^rpc$",
          },
        },
      })
    );
    expect(notices).toHaveLength(1);
  });

  // The two workarounds `create-sg-rule` recommends, verbatim. A detector that
  // flagged the recipe's own fix would teach authors to ignore it.
  it("is silent for the recipe's function workaround", () => {
    expect(
      trapNotices(
        typescript({
          kind: "call_expression",
          has: {
            field: "function",
            any: [
              { kind: "identifier", regex: "^rpc$" },
              {
                kind: "await_expression",
                has: { kind: "identifier", regex: "^rpc$", stopBy: "neighbor" },
              },
            ],
          },
        })
      )
    ).toEqual([]);
  });

  it("is silent for the recipe's method workaround", () => {
    expect(
      trapNotices(
        typescript({
          kind: "call_expression",
          has: {
            field: "function",
            any: [
              {
                kind: "member_expression",
                has: {
                  field: "property",
                  kind: "property_identifier",
                  regex: "^rpc$",
                },
              },
              {
                kind: "await_expression",
                has: {
                  kind: "member_expression",
                  stopBy: "neighbor",
                  has: {
                    field: "property",
                    kind: "property_identifier",
                    regex: "^rpc$",
                  },
                },
              },
            ],
          },
        })
      )
    ).toEqual([]);
  });

  it("is silent when the callee is matched without a regex", () => {
    expect(
      trapNotices(
        typescript({
          kind: "call_expression",
          has: { field: "function", pattern: "rpc" },
        })
      )
    ).toEqual([]);
  });
});

describe("a rule with none of the traps", () => {
  it("carries no notices", () => {
    expect(trapNotices(typescript({ pattern: "eval($ARG)" }))).toEqual([]);
  });
});

/** A TypeScript rule that acknowledges `acknowledge` in its metadata. */
function acknowledging(rule: unknown, acknowledge: unknown) {
  return {
    ...typescript(rule),
    metadata: { taskless: { acknowledge } },
  };
}

describe("acknowledging a trap", () => {
  /** The issue's reproduction: a member callee never called with type arguments. */
  const updateMany = {
    kind: "call_expression",
    has: {
      field: "function",
      kind: "member_expression",
      regex: String.raw`\.updateMany$`,
    },
  };

  it("still notices the callee without an acknowledgement", () => {
    const report = findSgTraps(typescript(updateMany));
    expect(report.notices).toHaveLength(1);
    expect(report.notices[0]).toContain("await_expression");
    expect(report.notices[0]).toContain("metadata.taskless.acknowledge");
    expect(report.acknowledged).toEqual([]);
  });

  it("moves an acknowledged notice out of the printed list", () => {
    const report = findSgTraps(
      acknowledging(updateMany, ["awaited-generic-callee"])
    );
    expect(report.notices).toEqual([]);
    expect(report.acknowledged).toHaveLength(1);
    expect(report.acknowledged[0]?.id).toBe("awaited-generic-callee");
    expect(report.acknowledged[0]?.notice).toContain("await_expression");
  });

  it("leaves another trap on the same rule audible", () => {
    const report = findSgTraps(
      acknowledging({ ...updateMany, follows: { kind: "number" } }, [
        "awaited-generic-callee",
      ])
    );
    expect(report.notices).toHaveLength(1);
    expect(report.notices[0]).toContain("follows");
    expect(report.acknowledged.map((trap) => trap.id)).toEqual([
      "awaited-generic-callee",
    ]);
  });

  it("keeps the two $$$ forms apart", () => {
    const report = findSgTraps(
      acknowledging({ pattern: "foo($$$HEAD, $A, $$$TAIL)" }, [
        "comma-before-ellipsis",
      ])
    );
    expect(report.notices).toHaveLength(1);
    expect(report.notices[0]).toContain("before a `,`");
    expect(report.acknowledged.map((trap) => trap.id)).toEqual([
      "comma-before-ellipsis",
    ]);
  });

  it("keeps the sibling and descent stopBy traps apart", () => {
    const report = findSgTraps(
      acknowledging(
        {
          kind: "number",
          follows: { kind: "number" },
          inside: { kind: "array" },
        },
        ["descent-without-stopby"]
      )
    );
    expect(report.notices).toHaveLength(1);
    expect(report.notices[0]).toContain("follows");
  });

  it("notices an id no trap carries, naming the known ids", () => {
    const report = findSgTraps(acknowledging(updateMany, ["missing-stopby"]));
    expect(report.acknowledged).toEqual([]);
    expect(report.notices).toHaveLength(2);
    expect(report.notices[1]).toContain("`missing-stopby`");
    expect(report.notices[1]).toContain("`awaited-generic-callee`");
  });

  it("notices an acknowledgement that is not a list of strings", () => {
    const report = findSgTraps(
      acknowledging(updateMany, "awaited-generic-callee")
    );
    expect(report.acknowledged).toEqual([]);
    expect(report.notices).toHaveLength(2);
    expect(report.notices[1]).toContain("must be a list");
  });

  it.each([
    ["a list", ["awaited-generic-callee"]],
    ["a string", "awaited-generic-callee"],
    ["an object with no acknowledge", { acknowledges: ["x"] }],
  ])("notices a taskless block that is %s", (_label, taskless) => {
    const report = findSgTraps({
      ...typescript(updateMany),
      metadata: { taskless },
    });
    expect(report.acknowledged).toEqual([]);
    expect(report.notices).toHaveLength(2);
    expect(report.notices[1]).toContain("holds no `acknowledge` list");
  });

  it("ignores metadata that says nothing about Taskless", () => {
    const report = findSgTraps({
      ...typescript(updateMany),
      metadata: { owner: "payments" },
    });
    expect(report.notices).toHaveLength(1);
    expect(report.acknowledged).toEqual([]);
  });
});
