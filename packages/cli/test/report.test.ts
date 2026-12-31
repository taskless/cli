import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";

import reportSchemaDocument from "../src/generated/report-v1.schema.json";
import { assembleReport } from "../src/report/assemble";
import {
  EVIDENCE_SOURCES,
  RULE_SOURCES,
  SOURCE_GROUPS,
} from "../src/report/evidence";
import type { LocalRule, ReportDraft } from "../src/report/draft";
import { NO_EXAMPLES } from "../src/report/examples";
import {
  reportFactsSchema,
  type ReportFacts,
} from "../src/schemas/report-facts";
import { deletePublishedReport, publishReport } from "../src/report/publish";
import {
  readRecord,
  recordStamp,
  reportsDirectory,
  writeRecord,
} from "../src/report/records";
import { scanText } from "../src/report/redact";
import { reportSchemaIssues } from "../src/report/schema";
import { renderPreview, renderSummary } from "../src/report/summary";
import type { ReportV1 } from "../src/report/types";
import { CLIError } from "../src/util/cli-error";
import { builtCli } from "./support/built-cli";

const execFileAsync = promisify(execFile);

function localRule(id: string, overrides: Partial<LocalRule> = {}): LocalRule {
  return {
    id,
    engine: "sg",
    tier: "cli",
    language: "TypeScript",
    tests: {
      status: "pass",
      fail: `bad_${id}()`,
      pass: `good_${id}()`,
      examples: { fail: "fires", pass: "clean" },
    },
    ...overrides,
  };
}

function draftOf(
  rules: LocalRule[],
  measured: Partial<Pick<ReportDraft, "findings" | "unmeasured">> = {}
): ReportDraft {
  return {
    ...measured,
    producer: { kind: "cli", cliVersion: "0.12.0" },
    scope: {
      provider: "github",
      // The ReportV1 schema only admits a valid GitHub login, so the
      // unresolvable `__taskless_test__` fixture cannot be used here. The
      // account we own is the next best thing to one nobody owns.
      owner: "taskless",
      repo: "widgets",
      url: "https://github.com/taskless/widgets",
    },
    rules,
    missing: [],
  };
}

function factsFor(
  ids: string[],
  overrides: Partial<Record<keyof ReportFacts, unknown>> = {}
): ReportFacts {
  return reportFactsSchema.parse({
    window: { from: "2026-07-14", to: "2026-10-11" },
    history: {
      mergedPrs: 400,
      reviewComments: 2000,
      agentAssistedPrs: 200,
      patterns: { ruleShaped: 10, judgment: 3 },
    },
    rules: ids.map((id) => ({
      id,
      title: `Rule ${id}`,
      explain: "Holding it keeps review on design instead of style.",
      surfaced: { prs: 6, reviewComments: 9 },
    })),
    ...overrides,
  });
}

/** The message of the `REPORT_INVALID` a run throws, or empty when it does not. */
function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof CLIError && error.code === "REPORT_INVALID") {
      return error.message;
    }
    throw error;
  }
  return "";
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof CLIError) return error.code;
    throw error;
  }
  return undefined;
}

describe("the vendored ReportV1 schema", () => {
  it("accepts its own example and rejects an unknown key", () => {
    const example = (reportSchemaDocument as { examples: unknown[] })
      .examples[0];
    expect(reportSchemaIssues(example)).toEqual([]);
    expect(
      reportSchemaIssues({ ...(example as object), surprise: true })
    ).not.toEqual([]);
  });
});

/** Whether the facts accept one rule carrying `extra`. */
function factsAcceptRule(extra: Record<string, unknown>): boolean {
  return reportFactsSchema.safeParse({
    ...factsFor([]),
    rules: [
      {
        id: "a",
        title: "Rule a",
        explain: "Holding it keeps review on design.",
        surfaced: { prs: 0, reviewComments: 0 },
        ...extra,
      },
    ],
  }).success;
}

describe("the kinds of rule evidence", () => {
  const ruleSchema = (
    reportSchemaDocument as unknown as {
      properties: {
        rules: {
          items: {
            properties: {
              sources: { items: { enum: string[] } };
              evidence: { properties: Record<string, unknown> };
            };
          };
        };
      };
    }
  ).properties.rules.items.properties;

  // A schema refresh that adds a kind fails here until the kind has a group:
  // otherwise its counts would be summed into neither total.
  it("are the vendored schema's, each with a group", () => {
    expect([...RULE_SOURCES]).toEqual(ruleSchema.sources.items.enum);
    expect(Object.keys(SOURCE_GROUPS).toSorted()).toEqual(
      [...RULE_SOURCES].toSorted()
    );
    expect(Object.keys(ruleSchema.evidence.properties).toSorted()).toEqual(
      [...EVIDENCE_SOURCES].toSorted()
    );
    expect(
      RULE_SOURCES.filter((s) => !EVIDENCE_SOURCES.includes(s as never))
    ).toEqual(["reviews"]);
  });

  it("are the only ones the facts accept, each counted at least once", () => {
    expect(
      factsAcceptRule({ sources: ["commits"], evidence: { commits: 2 } })
    ).toBe(true);
    expect(factsAcceptRule({ sources: ["trackers"] })).toBe(false);
    expect(factsAcceptRule({ sources: [] })).toBe(false);
    expect(factsAcceptRule({ sources: ["docs"], evidence: { docs: 0 } })).toBe(
      false
    );
    expect(
      factsAcceptRule({ sources: ["reviews"], evidence: { reviews: 3 } })
    ).toBe(false);
  });
});

describe("the vendored delete contract", () => {
  // `deletePublishedReport` is written against this contract. A refresh that
  // changes it must fail here rather than leave the client calling a method or
  // reading a status tskl.es no longer uses.
  it("is a DELETE to the deleteUrl: 204 on success, 404 when nothing answers", () => {
    const contract = (
      reportSchemaDocument as unknown as {
        "x-taskless": {
          delete: {
            method: string;
            response: { status: number };
            errors: { not_available: { status: number } };
          };
        };
      }
    )["x-taskless"].delete;
    expect(contract.method).toBe("DELETE");
    expect(contract.response.status).toBe(204);
    expect(contract.errors.not_available.status).toBe(404);
  });
});

describe("assembleReport", () => {
  const three = ["a", "b", "c"];

  it("builds a payload the vendored schema accepts", () => {
    const report = assembleReport(
      draftOf(three.map((id) => localRule(id))),
      factsFor(three)
    );
    expect(reportSchemaIssues(report)).toEqual([]);
    expect(report.scope).toMatchObject({
      provider: "github",
      retention: "private",
    });
  });

  it("sends no value inputs, and the facts cannot supply them", () => {
    // tskl.es prices reviewer time, agent tokens, and dollars itself, and its
    // schema refuses a payload that carries a projection.
    const report = assembleReport(
      draftOf(three.map((id) => localRule(id))),
      factsFor(three)
    );
    expect(report).not.toHaveProperty("projection");
    expect(reportSchemaIssues(report)).toEqual([]);
    expect(
      reportFactsSchema.safeParse({
        ...factsFor(three),
        estimates: { contextTokens: 150_000, callsPerCatch: 20 },
      }).success
    ).toBe(false);
  });

  it("marks local rules written and carries their surfaced counts", () => {
    const report = assembleReport(
      draftOf(three.map((id) => localRule(id))),
      factsFor(three)
    );
    expect(report.rules[0]).toMatchObject({
      state: "written",
      surfaced: { prs: 6, reviewComments: 9 },
    });
  });

  it("carries sources and evidence unchanged, on every tier", () => {
    const evidence = {
      sources: ["commits", "docs"],
      evidence: { commits: 4, docs: 1 },
    };
    const facts = factsFor(three, {
      rules: three.map((id) => ({
        id,
        title: `Rule ${id}`,
        explain: "Holding it keeps review on design instead of style.",
        surfaced: { prs: 0, reviewComments: 0 },
        ...evidence,
      })),
      legacy: [
        {
          id: "no-moment",
          title: "No moment",
          explain: "Moment is frozen and heavy.",
          surfaced: { prs: 1, reviewComments: 2 },
          tool: "eslint",
          language: "TypeScript",
          sources: ["reviews", "agent-files"],
        },
      ],
      cloud: [
        {
          id: "idempotent-jobs",
          title: "Jobs are idempotent",
          explain: "A retried job charges twice.",
          surfaced: { prs: 0, reviewComments: 0 },
          language: "TypeScript",
          estimatedViolations: 3,
          sources: ["issues"],
          evidence: { issues: 2 },
        },
      ],
    });
    const report = assembleReport(
      draftOf(three.map((id) => localRule(id))),
      facts
    );
    expect(reportSchemaIssues(report)).toEqual([]);
    expect(report.rules[0]).toMatchObject(evidence);
    const legacy = report.rules.find((rule) => rule.id === "no-moment");
    expect(legacy?.sources).toEqual(["reviews", "agent-files"]);
    expect(legacy).not.toHaveProperty("evidence");
    expect(
      report.rules.find((rule) => rule.id === "idempotent-jobs")
    ).toMatchObject({ sources: ["issues"], evidence: { issues: 2 } });
  });

  it("adds neither field when the facts give neither", () => {
    const report = assembleReport(
      draftOf(three.map((id) => localRule(id))),
      factsFor(three)
    );
    for (const rule of report.rules) {
      expect(rule).not.toHaveProperty("sources");
      expect(rule).not.toHaveProperty("evidence");
    }
  });

  describe("refuses evidence tskl.es would refuse, naming rule and field", () => {
    type Extra = { sources?: string[]; evidence?: Record<string, number> };
    function withEvidence(perRule: Extra[], reviewComments = 0): () => unknown {
      return () =>
        assembleReport(
          draftOf(three.map((id) => localRule(id))),
          factsFor(three, {
            rules: three.map((id, index) => ({
              id,
              title: `Rule ${id}`,
              explain: "Holding it keeps review on design instead of style.",
              surfaced: { prs: reviewComments, reviewComments },
              ...perRule[index],
            })),
          })
        );
    }
    const conventions: Extra = { sources: ["conventions"] };

    it("sources on some rules but not all", () => {
      expect(messageOf(withEvidence([conventions, conventions, {}]))).toContain(
        "every rule or on none; these rules have none: c"
      );
    });

    it("a kind listed twice", () => {
      expect(
        messageOf(
          withEvidence([
            { sources: ["conventions", "conventions"] },
            conventions,
            conventions,
          ])
        )
      ).toContain("a.sources lists conventions twice");
    });

    it("reviews without a review comment", () => {
      expect(
        messageOf(
          withEvidence([{ sources: ["reviews"] }, conventions, conventions])
        )
      ).toContain("a.sources lists reviews, so surfaced.reviewComments");
      expect(
        codeOf(
          withEvidence([{ sources: ["reviews"] }, conventions, conventions], 2)
        )
      ).toBeUndefined();
    });

    it("a counted kind without its count", () => {
      expect(
        messageOf(
          withEvidence([{ sources: ["commits"] }, conventions, conventions])
        )
      ).toContain("a.sources lists commits, so it needs evidence.commits");
    });

    it("a count without its kind", () => {
      expect(
        messageOf(
          withEvidence([
            { sources: ["conventions"], evidence: { tests: 2 } },
            conventions,
            conventions,
          ])
        )
      ).toContain("a.evidence.tests needs sources to list tests");
    });

    it("evidence without sources", () => {
      expect(
        messageOf(withEvidence([{ evidence: { docs: 1 } }, {}, {}]))
      ).toContain("a: evidence requires sources");
    });

    it("but not the original kinds listed without counts", () => {
      expect(
        codeOf(
          withEvidence([
            { sources: ["agent-files", "conventions"] },
            conventions,
            { sources: ["agent-files"] },
          ])
        )
      ).toBeUndefined();
    });
  });

  it("carries every rule's explanation, on every tier", () => {
    const facts = factsFor(["a"], {
      legacy: ["l1", "l2"].map((id) => ({
        id,
        title: `Legacy ${id}`,
        explain: `Why ${id} matters.`,
        surfaced: { prs: 1, reviewComments: 1 },
        tool: "eslint",
        language: "TypeScript",
      })),
      cloud: [
        {
          id: "c1",
          title: "Cloud c1",
          explain: "Why c1 matters.",
          surfaced: { prs: 1, reviewComments: 1 },
          language: "TypeScript",
          estimatedViolations: 2,
        },
      ],
    });
    const report = assembleReport(draftOf([localRule("a")]), facts);
    expect(report.rules.map((rule) => [rule.id, rule.explain])).toEqual([
      ["a", "Holding it keeps review on design instead of style."],
      ["l1", "Why l1 matters."],
      ["l2", "Why l2 matters."],
      ["c1", "Why c1 matters."],
    ]);
    expect(reportSchemaIssues(report)).toEqual([]);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["blank", "   "],
    ["over 1000 characters", "x".repeat(1001)],
  ])("refuses a rule whose explanation is %s", (_case, explain) => {
    const facts = {
      ...factsFor(three),
      rules: three.map((id) => ({
        id,
        title: `Rule ${id}`,
        ...(explain === undefined ? {} : { explain }),
        surfaced: { prs: 1, reviewComments: 1 },
      })),
    };
    expect(reportFactsSchema.safeParse(facts).success).toBe(false);
  });

  it.each([
    ["empty", ""],
    ["blank", "   "],
    ["over 200 characters", "x".repeat(201)],
  ])("refuses a rule whose title is %s", (_case, title) => {
    const facts = {
      ...factsFor(three),
      rules: three.map((id) => ({
        id,
        title,
        explain: "Holding it keeps review on design instead of style.",
        surfaced: { prs: 1, reviewComments: 1 },
      })),
    };
    expect(reportFactsSchema.safeParse(facts).success).toBe(false);
  });

  it("carries the draft's measured findings on every written rule", () => {
    const report = assembleReport(
      draftOf(
        [
          localRule("a", { violations: 4, files: 2 }),
          localRule("b", { violations: 0, files: 0 }),
          localRule("c", { violations: 7, files: 3 }),
        ],
        { findings: { violations: 11, files: 4 } }
      ),
      factsFor(three)
    );
    expect(reportSchemaIssues(report)).toEqual([]);
    expect(report.findings).toEqual({ violations: 11, files: 4 });
    expect(report.rules.map((rule) => [rule.violations, rule.files])).toEqual([
      [4, 2],
      [0, 0],
      [7, 3],
    ]);
  });

  it("publishes no counts when the draft could not measure", () => {
    const report = assembleReport(
      draftOf(
        three.map((id) => localRule(id)),
        {
          unmeasured: "the scan did not complete",
        }
      ),
      factsFor(three)
    );
    expect(reportSchemaIssues(report)).toEqual([]);
    expect(report.findings).toBeUndefined();
    expect(report.rules.some((rule) => "violations" in rule)).toBe(false);
  });

  it("withdraws every count when the facts add a legacy rule", () => {
    // The CLI cannot run another linter's rule, so a total over the rules it
    // can see would silently skip one.
    const report = assembleReport(
      draftOf(
        three.map((id) => localRule(id, { violations: 1, files: 1 })),
        { findings: { violations: 3, files: 1 } }
      ),
      factsFor(three, {
        legacy: [
          {
            id: "eslint-rule",
            title: "No default exports",
            explain: "Holding it keeps review on design instead of style.",
            surfaced: { prs: 1, reviewComments: 1 },
            tool: "eslint",
            language: "TypeScript",
          },
        ],
      })
    );
    expect(reportSchemaIssues(report)).toEqual([]);
    expect(report.findings).toBeUndefined();
    expect(report.rules.some((rule) => "violations" in rule)).toBe(false);
    expect(report.rules.find((rule) => rule.id === "eslint-rule")?.state).toBe(
      "written"
    );
  });

  it.each([
    ["fixed", { fixed: 3 }],
    ["fixedBasis", { fixedBasis: "measured" }],
    ["origin", { origin: { reviewComments: 1, prs: 1 } }],
    ["violations", { violations: 3 }],
    ["files", { files: 1 }],
    ["state", { state: "written" }],
  ])("refuses a rule's %s in the facts", (_field, extra) => {
    const facts = {
      ...factsFor(three),
      rules: three.map((id) => ({
        id,
        title: `Rule ${id}`,
        explain: "Holding it keeps review on design instead of style.",
        surfaced: { prs: 1, reviewComments: 1 },
        ...extra,
      })),
    };
    expect(reportFactsSchema.safeParse(facts).success).toBe(false);
  });

  it("refuses findings in the facts", () => {
    const facts = {
      ...factsFor(three),
      findings: { violations: 342, files: 118 },
    };
    expect(reportFactsSchema.safeParse(facts).success).toBe(false);
  });

  it("refuses with too few local rules, cloud candidates notwithstanding", () => {
    const facts = factsFor(["a", "b"], {
      cloud: ["x", "y", "z", "w"].map((id) => ({
        id,
        title: `Cloud ${id}`,
        explain: "Holding it keeps review on design instead of style.",
        surfaced: { prs: 1, reviewComments: 1 },
        language: "TypeScript",
        estimatedViolations: 5,
      })),
    });
    let message = "";
    try {
      assembleReport(draftOf([localRule("a"), localRule("b")]), facts);
    } catch (error) {
      expect((error as CLIError).code).toBe("REPORT_INSUFFICIENT");
      message = (error as Error).message;
    }
    expect(message).toContain("2 of 3");
  });

  it("counts legacy rules the agent wrote", () => {
    const facts = factsFor(["a"], {
      legacy: ["l1", "l2"].map((id) => ({
        id,
        title: `Legacy ${id}`,
        explain: "Holding it keeps review on design instead of style.",
        surfaced: { prs: 1, reviewComments: 1 },
        tool: "eslint",
        language: "TypeScript",
      })),
    });
    const report = assembleReport(draftOf([localRule("a")]), facts);
    expect(report.rules.filter((rule) => rule.tier === "legacy")).toHaveLength(
      2
    );
    expect(reportSchemaIssues(report)).toEqual([]);
  });

  it("does not let a failing rule count", () => {
    const rules = [
      localRule("a"),
      localRule("b"),
      localRule("c", {
        tests: { status: "fail", ...NO_EXAMPLES },
      }),
    ];
    expect(codeOf(() => assembleReport(draftOf(rules), factsFor(three)))).toBe(
      "REPORT_INSUFFICIENT"
    );
  });

  it("requires an estimate on every cloud candidate", () => {
    const candidate = {
      id: "tenant-check",
      title: "Routes call requireTenant()",
      explain: "Holding it keeps review on design instead of style.",
      surfaced: { prs: 0, reviewComments: 0 },
      language: "TypeScript",
    };
    expect(
      reportFactsSchema.safeParse({ ...factsFor(three), cloud: [candidate] })
        .success
    ).toBe(false);
    expect(
      reportFactsSchema.safeParse({
        ...factsFor(three),
        cloud: [{ ...candidate, estimatedViolations: 0 }],
      }).success
    ).toBe(true);
  });

  it("publishes cloud candidates as runtime, untested", () => {
    const facts = factsFor(three, {
      cloud: [
        {
          id: "tenant-check",
          title: "Routes call requireTenant()",
          explain: "Holding it keeps review on design instead of style.",
          surfaced: { prs: 3, reviewComments: 4 },
          language: "TypeScript",
          estimatedViolations: 12,
          fail: "export const GET = route(() => db.all())",
        },
      ],
    });
    const report = assembleReport(
      draftOf(three.map((id) => localRule(id))),
      facts
    );
    expect(
      report.rules.find((rule) => rule.id === "tenant-check")
    ).toMatchObject({
      tier: "cloud",
      engine: "runtime",
      state: "candidate",
      estimatedViolations: 12,
      tests: { status: "not-run" },
    });
    // The estimate belongs to the candidate alone; written rules carry the
    // measured `violations` instead.
    for (const rule of report.rules.filter(
      (rule) => rule.state === "written"
    )) {
      expect(rule).not.toHaveProperty("estimatedViolations");
    }
    expect(reportSchemaIssues(report)).toEqual([]);
  });

  it("refuses facts for a rule the CLI does not have", () => {
    expect(
      codeOf(() =>
        assembleReport(
          draftOf(three.map((id) => localRule(id))),
          factsFor([...three, "ghost"])
        )
      )
    ).toBe("REPORT_INVALID");
  });

  it("refuses a per-month figure in the facts", () => {
    const result = reportFactsSchema.safeParse({
      ...factsFor(three),
      perMonth: { agentCatches: { cli: 999, cloud: 0 } },
    });
    expect(result.success).toBe(false);
  });

  it("withholds a fixture holding a secret, whole", () => {
    const secret = "const key = 'AKIAIOSFODNN7EXAMPLE';";
    const rules = [
      localRule("a", {
        tests: {
          status: "pass",
          fail: secret,
          pass: "ok()",
          examples: { fail: "fires", pass: "clean" },
        },
      }),
      localRule("b"),
      localRule("c"),
    ];
    const report = assembleReport(draftOf(rules), factsFor(three));
    const a = report.rules.find((rule) => rule.id === "a");
    expect(a?.tests.fail).toBeNull();
    expect(a?.tests.withheld).toEqual(["fail"]);
    expect(report.redaction.counts.secret).toBe(1);
    expect(report.redaction.withheldFixtures).toBe(1);
    expect(JSON.stringify(report)).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });

  it("refuses an email address in a title", () => {
    const facts = factsFor(three);
    facts.rules[0]!.title = "Ask jane@acme.io before merging";
    expect(
      codeOf(() =>
        assembleReport(draftOf(three.map((id) => localRule(id))), facts)
      )
    ).toBe("REPORT_REDACTION");
  });

  it("refuses a match in a legacy or cloud rule's other strings, naming the field", () => {
    const legacy = {
      id: "l1",
      title: "Legacy l1",
      explain: "Holding it keeps review on design instead of style.",
      surfaced: { prs: 1, reviewComments: 1 },
      tool: "eslint",
      language: "TypeScript",
    };
    const cloud = {
      id: "c1",
      title: "Cloud c1",
      explain: "Holding it keeps review on design instead of style.",
      surfaced: { prs: 1, reviewComments: 1 },
      language: "TypeScript",
      estimatedViolations: 3,
    };
    const cases: [string, Partial<ReportFacts>][] = [
      [
        "legacy[l1].tool",
        { legacy: [{ ...legacy, tool: "jane@acme.io" }], cloud: [] },
      ],
      [
        "legacy[l1].language",
        { legacy: [{ ...legacy, language: "TS for api.acme.io" }], cloud: [] },
      ],
      [
        "cloud[c1].language",
        { legacy: [], cloud: [{ ...cloud, language: "jane@acme.io" }] },
      ],
      [
        "legacy[l1].explain",
        {
          legacy: [{ ...legacy, explain: "Ask jane@acme.io why it matters." }],
          cloud: [],
        },
      ],
      [
        "cloud[c1].explain",
        {
          legacy: [],
          cloud: [{ ...cloud, explain: "It broke api.acme.io last spring." }],
        },
      ],
      [
        "cloud[api.acme.io].id",
        { legacy: [], cloud: [{ ...cloud, id: "api.acme.io" }] },
      ],
    ];
    for (const [field, extra] of cases) {
      let refusal: unknown;
      try {
        assembleReport(
          draftOf(three.map((id) => localRule(id))),
          factsFor(three, extra)
        );
      } catch (error) {
        refusal = error;
      }
      expect((refusal as CLIError).code, field).toBe("REPORT_REDACTION");
      expect((refusal as Error).message, field).toContain(field);
    }
  });

  it("carries the agent's own redaction counts and withholdings", () => {
    const facts = factsFor(three, {
      redaction: {
        counts: { person: 2 },
        withheld: [{ id: "b", side: "pass" }],
      },
    });
    const report = assembleReport(
      draftOf(three.map((id) => localRule(id))),
      facts
    );
    expect(report.redaction.counts.person).toBe(2);
    expect(report.rules.find((rule) => rule.id === "b")?.tests).toMatchObject({
      pass: null,
      withheld: ["pass"],
    });
  });
});

describe("scanText", () => {
  it("ignores documentation hosts and ordinary member access", () => {
    expect(
      scanText(
        "fetch('https://api.example.com'); this.app.listen(); res.json()"
      )
    ).toEqual({});
  });

  it("finds a real host, an IP, and a phone number", () => {
    expect(scanText("db.internal 10.2.3.4 call (415) 555-0100")).toMatchObject({
      host: 1,
      ip: 1,
      phone: 1,
    });
  });
});

/** One rule's facts, carrying `extra` beside its review counts. */
function ruleWithEvidence(
  id: string,
  reviewComments: number,
  extra: Record<string, unknown>
) {
  return {
    id,
    title: `Rule ${id}`,
    explain: "Holding it keeps review on design instead of style.",
    surfaced: { prs: reviewComments, reviewComments },
    ...extra,
  };
}

function summaryOf(
  draft: ReportDraft,
  facts: ReportFacts = factsFor(["a", "b", "c"])
): string {
  return renderSummary({
    report: assembleReport(draft, facts),
    unmeasured: draft.unmeasured,
    url: "https://tskl.es/r/abc",
    expiresAt: "2026-11-12T00:00:00Z",
    record: "2026-10-13_142200.json",
    invocation: "npx @taskless/cli",
  });
}

describe("renderPreview", () => {
  it("labels a candidate's count as an estimate, and leaves an unmeasured rule without one", () => {
    const report = assembleReport(
      draftOf(["a", "b", "c"].map((id) => localRule(id))),
      factsFor(["a", "b", "c"], {
        cloud: [
          {
            id: "d",
            title: "Rule d",
            explain: "Holding it keeps every variable set.",
            language: "TypeScript",
            estimatedViolations: 5,
            surfaced: { prs: 0, reviewComments: 0 },
          },
        ],
      })
    );
    const preview = renderPreview(report, "the scan failed");
    expect(preview).toContain(
      "Rule d (Taskless Cloud candidate): estimated in the code today: 5\n"
    );
    expect(preview).toContain(
      "Rule a (Taskless ast-grep rule): 9 review comments\n"
    );
    expect(preview).toContain("not counted (the scan failed)");
  });
});

describe("renderSummary", () => {
  it("names each rule and the link, and never the delete URL", () => {
    const report = assembleReport(
      draftOf(["a", "b", "c"].map((id) => localRule(id))),
      factsFor(["a", "b", "c"])
    );
    const summary = renderSummary({
      report,
      url: "https://tskl.es/r/abc",
      expiresAt: "2026-11-12T00:00:00Z",
      record: "2026-10-13_142200.json",
      invocation: "npx @taskless/cli",
    });
    expect(summary).toContain(
      "Rule a (Taskless ast-grep rule): 9 review comments\n"
    );
    expect(summary).toContain("https://tskl.es/r/abc");
    expect(summary).toContain("can be deleted after review");
    expect(summary).not.toContain("delete/");
  });

  it("leads with what the rules found today, apart from review history", () => {
    const summary = summaryOf(
      draftOf(
        ["a", "b", "c"].map((id) =>
          localRule(id, { violations: 114, files: 40 })
        ),
        { findings: { violations: 342, files: 118 } }
      )
    );
    expect(summary).toContain(
      "Found in the code today: 342 problems in 118 files."
    );
    expect(summary).toContain(
      "Raised in review from 2026-07-14 to 2026-10-11: 27 comments across 18 pull requests."
    );
    expect(summary).not.toMatch(/month/i);
  });

  it("gives each rule its evidence counts by kind, larger first", () => {
    const report = assembleReport(
      draftOf(["a", "b", "c", "d"].map((id) => localRule(id))),
      factsFor([], {
        rules: [
          ruleWithEvidence("a", 2, {
            sources: ["reviews", "commits", "docs"],
            evidence: { commits: 4, docs: 1 },
          }),
          ruleWithEvidence("b", 0, {
            sources: ["agent-files", "tests"],
            evidence: { "agent-files": 2, tests: 3 },
          }),
          ruleWithEvidence("c", 0, { sources: ["conventions"] }),
          ruleWithEvidence("d", 1, {
            sources: ["reviews", "agent-files"],
            evidence: { "agent-files": 1 },
          }),
        ],
      })
    );
    const summary = renderSummary({
      report,
      url: "https://tskl.es/r/abc",
      expiresAt: "2026-11-12T00:00:00Z",
      record: "2026-10-13_142200.json",
      invocation: "npx @taskless/cli",
    });
    expect(summary).toContain(
      "Rule a (Taskless ast-grep rule): 4 fix-up commits, 2 review comments, 1 doc\n"
    );
    expect(summary).toContain(
      "Rule b (Taskless ast-grep rule): 3 tests, 2 agent files\n"
    );
    expect(summary).toContain("Rule c (Taskless ast-grep rule)\n");
    expect(summary).toContain(
      "Rule d (Taskless ast-grep rule): 1 review comment, 1 agent file\n"
    );
  });

  it("credits commits by kind and never says reviews when there are no review comments", () => {
    const report = assembleReport(
      draftOf(["a", "b", "c"].map((id) => localRule(id))),
      factsFor([], {
        rules: [
          ruleWithEvidence("a", 0, {
            sources: ["commits"],
            evidence: { commits: 3 },
          }),
          ruleWithEvidence("b", 0, {
            sources: ["issues"],
            evidence: { issues: 1 },
          }),
          ruleWithEvidence("c", 0, {
            sources: ["docs"],
            evidence: { docs: 2 },
          }),
        ],
      })
    );
    const summary = renderSummary({
      report,
      url: "https://tskl.es/r/abc",
      expiresAt: "2026-11-12T00:00:00Z",
      record: "2026-10-13_142200.json",
      invocation: "npx @taskless/cli",
    });
    const ruleLines = summary
      .split("\n")
      .filter((line) => line.startsWith("  - "));
    expect(ruleLines).toEqual([
      "  - Rule a (Taskless ast-grep rule): 3 fix-up commits",
      "  - Rule b (Taskless ast-grep rule): 1 issue",
      "  - Rule c (Taskless ast-grep rule): 2 docs",
    ]);
    expect(ruleLines[0]).not.toContain("reviews");
    expect(summary).not.toContain("reviews");
  });

  it("says the count is missing, and why when the draft knows", () => {
    const rules = ["a", "b", "c"].map((id) => localRule(id));
    expect(summaryOf(draftOf(rules))).toContain(
      "\nFound in the code today: not counted. The report shows no problem counts.\nRaised in review"
    );
    // An engine's multi-line output stays on the one line.
    expect(
      summaryOf(
        draftOf(rules, {
          unmeasured: "the scan did not complete: boom\n  at x",
        })
      )
    ).toContain(
      "\nFound in the code today: not counted (the scan did not complete: boom at x). The report shows no problem counts.\nRaised in review"
    );
  });

  it("names the legacy rules that withdrew the counts", () => {
    const summary = summaryOf(
      draftOf(
        ["a", "b", "c"].map((id) => localRule(id, { violations: 1, files: 1 })),
        { findings: { violations: 3, files: 1 } }
      ),
      factsFor(["a", "b", "c"], {
        legacy: [
          {
            id: "eslint-rule",
            title: "No default exports",
            explain: "Holding it keeps review on design instead of style.",
            surfaced: { prs: 1, reviewComments: 1 },
            tool: "eslint",
            language: "TypeScript",
          },
        ],
      })
    );
    expect(summary).toContain(
      "Found in the code today: not counted (the CLI does not run rules written into another linter: eslint-rule)."
    );
  });
});

interface FakeResponse {
  status: number;
  body?: unknown;
}

/**
 * A stand-in for tskl.es. `answer` decides each response from the request and
 * the fake's own base URL; every request is recorded.
 */
async function fakeTsklEs(
  answer: (
    request: { method: string; url: string },
    base: string
  ) => FakeResponse
): Promise<{
  server: Server;
  url: string;
  requests: Array<{ method: string; url: string; body: string }>;
}> {
  const requests: Array<{ method: string; url: string; body: string }> = [];
  let base = "";
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      const seen = { method: request.method ?? "", url: request.url ?? "" };
      requests.push({ ...seen, body });
      const next = answer(seen, base);
      response.writeHead(next.status, { "content-type": "application/json" });
      response.end(next.body === undefined ? "" : JSON.stringify(next.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${String(port)}`;
  return { server, url: base, requests };
}

/** Answers from a fixed script, in order. */
function scripted(responses: FakeResponse[]) {
  return () => responses.shift() ?? { status: 500 };
}

describe("publishReport", () => {
  const original = { ...process.env };
  let server: Server | undefined;

  afterEach(async () => {
    process.env = { ...original };
    if (server) await new Promise((resolve) => server!.close(resolve));
    server = undefined;
  });

  const created = {
    status: 201,
    body: {
      url: "https://tskl.es/r/abc",
      deleteUrl: "https://tskl.es/api/v1/reports/abc/key",
      expiresAt: "2026-11-12T00:00:00Z",
    },
  };

  it("retries a 502 and succeeds", async () => {
    const fake = await fakeTsklEs(scripted([{ status: 502 }, created]));
    server = fake.server;
    process.env.TASKLESS_REPORT_URL = `${fake.url}/api/v1/reports`;
    process.env.TASKLESS_REPORT_BACKOFF_MS = "1";

    await expect(publishReport("{}")).resolves.toMatchObject({
      url: "https://tskl.es/r/abc",
    });
    expect(fake.requests).toHaveLength(2);
  });

  it("surfaces a rate limit without retrying", async () => {
    const fake = await fakeTsklEs(scripted([{ status: 429 }, created]));
    server = fake.server;
    process.env.TASKLESS_REPORT_URL = `${fake.url}/api/v1/reports`;

    await expect(publishReport("{}")).rejects.toMatchObject({
      code: "REPORT_RATE_LIMITED",
    });
    expect(fake.requests).toHaveLength(1);
  });

  it("does not retry a dropped connection", async () => {
    // A port nothing listens on: the request fails before any response, which
    // is the case where a report may or may not exist.
    const fake = await fakeTsklEs(scripted([]));
    const closedUrl = `${fake.url}/api/v1/reports`;
    await new Promise((resolve) => fake.server.close(resolve));
    process.env.TASKLESS_REPORT_URL = closedUrl;

    await expect(publishReport("{}")).rejects.toMatchObject({
      code: "REPORT_PUBLISH_UNKNOWN",
    });
  });
});

/** The report records under `.taskless/reports/`, the stub README excluded. */
async function recordsIn(cwd: string): Promise<string[]> {
  const names = await readdir(join(cwd, ".taskless", "reports"));
  return names.filter((name) => name.endsWith(".json"));
}

describe("deletePublishedReport", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) await new Promise((resolve) => server!.close(resolve));
    server = undefined;
  });

  it("resolves on a 204", async () => {
    const fake = await fakeTsklEs(scripted([{ status: 204 }]));
    server = fake.server;
    await expect(
      deletePublishedReport(`${fake.url}/api/v1/reports/abc/key`)
    ).resolves.toBeUndefined();
    expect(fake.requests[0]).toMatchObject({ method: "DELETE" });
  });

  it("reports a 404 as not available, once", async () => {
    const fake = await fakeTsklEs(scripted([{ status: 404 }, { status: 204 }]));
    server = fake.server;
    await expect(
      deletePublishedReport(`${fake.url}/api/v1/reports/abc/key`)
    ).rejects.toMatchObject({ code: "REPORT_NOT_AVAILABLE" });
    // Not retryable, per the contract.
    expect(fake.requests).toHaveLength(1);
  });
});

// #622: the record holds the only credential that deletes a live report, and
// it is written after the publish succeeded. Failing to write it must never
// lose that credential.
describe("writeRecord", () => {
  const published = {
    url: "https://tskl.es/r/abc",
    deleteUrl: "https://tskl.es/api/v1/reports/abc/secret-key",
    expiresAt: "2026-11-12T00:00:00Z",
  };
  const now = new Date("2026-10-13T14:22:00.500Z");
  let cwd: string;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "tskl-record-"));
  });

  afterEach(async () => {
    await chmod(reportsDirectory(cwd), 0o755).catch(() => {});
    await rm(cwd, { recursive: true, force: true });
  });

  it("moves to a suffixed name when the stamp is taken, overwriting nothing", async () => {
    const directory = reportsDirectory(cwd);
    await mkdir(directory, { recursive: true });
    const taken = `${recordStamp(now)}.json`;
    await writeFile(join(directory, taken), "earlier\n", "utf8");

    const second = await writeRecord(cwd, published, now);
    const third = await writeRecord(cwd, published, now);

    expect(second).toBe("2026-10-13_142200_2.json");
    expect(third).toBe("2026-10-13_142200_3.json");
    await expect(readFile(join(directory, taken), "utf8")).resolves.toBe(
      "earlier\n"
    );
    // `--delete` resolves the suffixed name like any other.
    await expect(readRecord(cwd, second)).resolves.toMatchObject({
      published: { deleteUrl: published.deleteUrl },
    });
    // And it still sorts after the record it collided with.
    expect([second, taken].toSorted()).toEqual([taken, second]);
  });

  it("keeps the credential in the error when the record cannot be written", async () => {
    const directory = reportsDirectory(cwd);
    await mkdir(directory, { recursive: true });
    await chmod(directory, 0o555);

    const failure = await writeRecord(cwd, published, now).then(
      () => "written",
      (error: unknown) => error
    );
    expect(failure).toBeInstanceOf(CLIError);
    const error = failure as CLIError;
    expect(error.code).toBe("REPORT_RECORD_FAILED");
    expect(error.message).toContain(published.url);
    expect(error.message).toContain(published.deleteUrl);
    expect(error.details).toEqual(published);
  });
});

/** End to end, through the built CLI, against a fake tskl.es. */
describe("taskless report", () => {
  const binPath = builtCli();
  let cwd: string;
  let server: Server | undefined;

  async function run(
    args: string[],
    env: Record<string, string> = {}
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    try {
      const { stdout, stderr } = await execFileAsync(
        "node",
        [binPath, ...args, `--dir=${cwd}`],
        {
          env: {
            ...process.env,
            DO_NOT_TRACK: "1",
            TASKLESS_TELEMETRY_DISABLED: "1",
            ...env,
          },
        }
      );
      return { stdout, stderr, exitCode: 0 };
    } catch (error) {
      const failure = error as {
        stdout?: string;
        stderr?: string;
        code?: number;
      };
      return {
        stdout: failure.stdout ?? "",
        stderr: failure.stderr ?? "",
        exitCode: failure.code ?? 1,
      };
    }
  }

  async function sgRule(id: string): Promise<void> {
    const directory = join(cwd, ".taskless", "rules", "sg", id);
    await mkdir(join(directory, "tests", "pass", "clean"), {
      recursive: true,
    });
    await mkdir(join(directory, "tests", "fail", "fires"), {
      recursive: true,
    });
    await writeFile(
      join(directory, `${id}.yml`),
      stringify({
        id,
        language: "TypeScript",
        severity: "error",
        message: `no ${id}`,
        rule: { pattern: `${id}($$$)` },
      })
    );
    await writeFile(
      join(directory, "tests", "pass", "clean", "clean.ts"),
      "const a = 1;\n"
    );
    await writeFile(
      join(directory, "tests", "fail", "fires", "fires.ts"),
      `${id}(x);\n`
    );
  }

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), "tskl-report-"));
    await run(["init"]);
    for (const id of ["alpha", "beta", "gamma"]) await sgRule(id);
    // Three matches across two files: alpha twice in one, beta once in each
    // file, gamma nowhere.
    await writeFile(join(cwd, "one.ts"), "alpha(1);\nalpha(2);\nbeta(3);\n");
    await writeFile(join(cwd, "two.ts"), "beta(4);\n");
  });

  afterEach(async () => {
    if (server) await new Promise((resolve) => server!.close(resolve));
    server = undefined;
    await rm(cwd, { recursive: true, force: true });
  });

  it("drafts offline, listing every rule and what is missing", async () => {
    const { stdout, exitCode } = await run(["report"], {
      TASKLESS_REPORT_URL: "http://127.0.0.1:9/unreachable",
    });
    expect(exitCode).toBe(0);
    const draft = JSON.parse(stdout) as ReportDraft;
    expect(draft.rules.map((rule) => rule.id)).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
    expect(draft.rules.every((rule) => rule.tests.status === "pass")).toBe(
      true
    );
    expect(draft.scope.provider).toBe("none");
    expect(draft.findings).toEqual({ violations: 4, files: 2 });
    expect(
      draft.rules.map((rule) => [rule.id, rule.violations, rule.files])
    ).toEqual([
      ["alpha", 2, 1],
      ["beta", 2, 2],
      ["gamma", 0, 0],
    ]);
    expect(draft.missing).toContain("history");
    expect(draft.missing).toContain("rules[alpha]");
  });

  it("keeps the counts when a directive suppresses nothing", async () => {
    // A directive for a rule Taskless does not run, as any repository with its
    // own ast-grep setup has. ast-grep answers with a hint of its own.
    await writeFile(
      join(cwd, "three.ts"),
      "// ast-grep-ignore: their-own-rule\nconst a = 1;\n"
    );
    const { stdout, exitCode } = await run(["report"]);
    expect(exitCode).toBe(0);
    const draft = JSON.parse(stdout) as ReportDraft;
    expect(draft.unmeasured).toBeUndefined();
    expect(draft.findings).toEqual({ violations: 4, files: 2 });
  });

  /** Write files into one of a rule's fixture cases, and its scope if given. */
  async function fixtureCase(
    rule: string,
    path: string,
    files: Record<string, string>
  ): Promise<void> {
    for (const [name, content] of Object.entries(files)) {
      const file = join(cwd, ".taskless", "rules", rule, "tests", path, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
    }
  }

  async function draftedTests(id: string): Promise<LocalRule["tests"]> {
    const { stdout, exitCode } = await run(["report"]);
    expect(exitCode).toBe(0);
    const draft = JSON.parse(stdout) as ReportDraft;
    return draft.rules.find((rule) => rule.id === id)!.tests;
  }

  /** Scope alpha away from `legacy/`, so a case can show the exclusion. */
  async function scopeAlpha(): Promise<void> {
    await writeFile(
      join(cwd, ".taskless", "rules", "sg", "alpha", "alpha.yml"),
      stringify({
        id: "alpha",
        language: "TypeScript",
        severity: "error",
        message: "no alpha",
        ignores: ["legacy/**"],
        rule: { pattern: "alpha($$$)" },
      })
    );
  }

  const EXCLUSION = {
    "legacy/a.ts": "alpha(1);\n",
    "src/b.ts": "const admitted = 1;\n",
  };

  it("never drafts a file the rule's scope excludes as the pass example", async () => {
    await scopeAlpha();
    await rm(join(cwd, ".taskless/rules/sg/alpha/tests/pass/clean"), {
      recursive: true,
    });
    await fixtureCase("sg/alpha", "pass/excluded", EXCLUSION);
    expect(await draftedTests("alpha")).toMatchObject({
      status: "pass",
      pass: "const admitted = 1;",
      examples: { pass: "excluded", fail: "fires" },
    });
  });

  it("prefers an ordinary pass case over an earlier scope-exclusion case", async () => {
    await scopeAlpha();
    await fixtureCase("sg/alpha", "pass/a-excluded", EXCLUSION);
    expect(await draftedTests("alpha")).toMatchObject({
      status: "pass",
      pass: "const a = 1;",
      examples: { pass: "clean", fail: "fires" },
    });
  });

  it("reads a Vale rule's matchers the same way", async () => {
    const directory = join(cwd, ".taskless", "rules", "vale", "no-simply");
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, "no-simply.yml"),
      'extends: existence\nmessage: "Avoid"\nlevel: warning\ntokens:\n  - simply\n'
    );
    await writeFile(
      join(directory, ".vale.ini"),
      "[docs/**.md]\ntskl) rule = no-simply\nno-simply.no-simply = YES\n"
    );
    await fixtureCase("vale/no-simply", "fail/fires", {
      "docs/a.md": "You simply do it.\n",
    });
    await fixtureCase("vale/no-simply", "pass/excluded", {
      "blog/a.md": "You simply do it.\n",
      "docs/b.md": "Admitted.\n",
    });
    expect(await draftedTests("no-simply")).toMatchObject({
      status: "pass",
      pass: "Admitted.",
      examples: { pass: "excluded" },
    });
    await fixtureCase("vale/no-simply", "pass/plain", {
      "docs/a.md": "You do it.\n",
    });
    expect(await draftedTests("no-simply")).toMatchObject({
      pass: "You do it.",
      examples: { pass: "plain" },
    });
  });

  it("publishes the case the facts name, and refuses one it cannot", async () => {
    const { factsPath, env, requests } = await publishable();
    await fixtureCase("sg/alpha", "pass/wanted", {
      "a.ts": "const wanted = 1;\n",
    });
    const publishNaming = async (examples: Record<string, string>) => {
      const facts = factsFor(["alpha", "beta", "gamma"]);
      facts.rules[0]!.examples = examples;
      await writeFile(factsPath, JSON.stringify(facts), "utf8");
      return run(["report", `--from=${factsPath}`], env);
    };

    const missing = await publishNaming({ pass: "absent" });
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain("REPORT_INVALID");
    expect(missing.stderr).toContain("rules[alpha].examples.pass");
    expect(missing.stderr).toContain("clean, wanted");
    expect(requests).toHaveLength(0);

    const published = await publishNaming({ pass: "wanted" });
    expect(published.exitCode).toBe(0);
    const sent = JSON.parse(requests[0]!.body) as ReportV1;
    expect(reportSchemaIssues(sent)).toEqual([]);
    expect(sent.rules[0]?.tests).toEqual({
      status: "pass",
      fail: { code: "alpha(x);" },
      pass: { code: "const wanted = 1;" },
      withheld: [],
    });
  });

  it("publishes, records, summarizes, and deletes", async () => {
    const fake = await fakeTsklEs((request, base) =>
      request.method === "POST"
        ? {
            status: 201,
            body: {
              url: "https://tskl.es/r/abc",
              deleteUrl: `${base}/api/v1/reports/abc/secret-key`,
              expiresAt: "2026-11-12T00:00:00Z",
            },
          }
        : { status: 204 }
    );
    server = fake.server;
    const deleteUrl = `${fake.url}/api/v1/reports/abc/secret-key`;

    const factsPath = join(cwd, ".taskless", ".tmp-report.json");
    await writeFile(
      factsPath,
      JSON.stringify(factsFor(["alpha", "beta", "gamma"])),
      "utf8"
    );
    const env = { TASKLESS_REPORT_URL: `${fake.url}/api/v1/reports` };

    const published = await run(["report", `--from=${factsPath}`], env);
    expect(published.exitCode).toBe(0);
    expect(published.stdout).toContain("https://tskl.es/r/abc");
    expect(published.stdout).toContain("can be deleted after review");
    expect(published.stdout).not.toContain("secret-key");

    const sent = JSON.parse(fake.requests[0]!.body) as Record<string, unknown>;
    expect(reportSchemaIssues(sent)).toEqual([]);
    expect(sent.findings).toEqual({ violations: 4, files: 2 });
    expect(published.stdout).toContain(
      "Found in the code today: 4 problems in 2 files."
    );

    const records = await recordsIn(cwd);
    expect(records).toHaveLength(1);
    const record = JSON.parse(
      await readFile(join(cwd, ".taskless", "reports", records[0]!), "utf8")
    ) as { deleteUrl: string };
    expect(record.deleteUrl).toBe(deleteUrl);

    const deleted = await run(["report", `--delete=${records[0]!}`], env);
    expect(deleted.exitCode).toBe(0);
    expect(fake.requests.at(-1)).toMatchObject({
      method: "DELETE",
      url: "/api/v1/reports/abc/secret-key",
    });
    await expect(recordsIn(cwd)).resolves.toEqual([]);
  });

  /** A fake tskl.es that publishes one report, and the facts to send it. */
  async function publishable(): Promise<{
    factsPath: string;
    env: Record<string, string>;
    deleteUrl: string;
    requests: { body: string }[];
  }> {
    const fake = await fakeTsklEs((_request, base) => ({
      status: 201,
      body: {
        url: "https://tskl.es/r/abc",
        deleteUrl: `${base}/api/v1/reports/abc/secret-key`,
        expiresAt: "2026-11-12T00:00:00Z",
      },
    }));
    server = fake.server;
    const factsPath = join(cwd, ".taskless", ".tmp-report.json");
    await writeFile(
      factsPath,
      JSON.stringify(factsFor(["alpha", "beta", "gamma"])),
      "utf8"
    );
    return {
      factsPath,
      env: { TASKLESS_REPORT_URL: `${fake.url}/api/v1/reports` },
      deleteUrl: `${fake.url}/api/v1/reports/abc/secret-key`,
      requests: fake.requests,
    };
  }

  // #622: two publishes in one second used to collide on the record name, and
  // the second report went live with its delete credential lost.
  it("records a publish whose stamp is already taken under another name", async () => {
    const { factsPath, env, deleteUrl } = await publishable();
    // Take every stamp the run could land on, so it collides wherever it does.
    const directory = reportsDirectory(cwd);
    const start = Date.now();
    const taken: string[] = [];
    for (let second = 0; second < 120; second += 1) {
      const name = `${recordStamp(new Date(start + second * 1000))}.json`;
      taken.push(name);
      await writeFile(join(directory, name), "{}\n", "utf8");
    }

    const published = await run(
      ["report", `--from=${factsPath}`, "--json"],
      env
    );
    expect(published.exitCode).toBe(0);
    const result = JSON.parse(published.stdout) as { record: string };
    expect(result.record).toMatch(/_2\.json$/);

    const name = result.record.replace(".taskless/reports/", "");
    expect(taken).toContain(name.replace("_2.json", ".json"));
    const record = JSON.parse(
      await readFile(join(directory, name), "utf8")
    ) as { deleteUrl: string };
    expect(record.deleteUrl).toBe(deleteUrl);
  });

  it("prints the live report's credential when the record cannot be written", async () => {
    const { factsPath, env, deleteUrl } = await publishable();
    const directory = reportsDirectory(cwd);
    await chmod(directory, 0o555);
    try {
      const human = await run(["report", `--from=${factsPath}`], env);
      expect(human.exitCode).not.toBe(0);
      expect(human.stderr).toContain("REPORT_RECORD_FAILED");
      expect(human.stderr).toContain("https://tskl.es/r/abc");
      expect(human.stderr).toContain(deleteUrl);

      const json = await run(["report", `--from=${factsPath}`, "--json"], env);
      expect(json.exitCode).not.toBe(0);
      expect(JSON.parse(json.stdout)).toMatchObject({
        ok: false,
        code: "REPORT_RECORD_FAILED",
        url: "https://tskl.es/r/abc",
        deleteUrl,
        expiresAt: "2026-11-12T00:00:00Z",
      });
    } finally {
      await chmod(directory, 0o755);
    }
  });

  it("refuses too few rules without touching the network", async () => {
    await rm(join(cwd, ".taskless", "rules", "sg", "gamma"), {
      recursive: true,
    });
    const factsPath = join(cwd, ".taskless", ".tmp-report.json");
    await writeFile(
      factsPath,
      JSON.stringify(factsFor(["alpha", "beta"])),
      "utf8"
    );
    const { stderr, exitCode } = await run(["report", `--from=${factsPath}`], {
      TASKLESS_REPORT_URL: "http://127.0.0.1:9/unreachable",
    });
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("REPORT_INSUFFICIENT");
  });

  it("reports a missing record", async () => {
    const { stderr, exitCode } = await run(["report", "--delete=nope.json"]);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("REPORT_NOT_FOUND");
  });

  it("refuses a record outside .taskless/reports/", async () => {
    for (const record of [
      "../outside.json",
      "/tmp/outside.json",
      "notes.txt",
    ]) {
      const { stderr, exitCode } = await run(["report", `--delete=${record}`]);
      expect(exitCode, record).not.toBe(0);
      expect(stderr, record).toContain("INVALID_INPUT");
    }
  });

  // #520: review comments are the only thing `surfaced` counts, and value is
  // tskl.es's to estimate. The agent supplies a candidate's instances and no
  // pricing input at all.
  it("counts only review comments, and asks for a candidate estimate, not pricing", async () => {
    // The counting and estimating guidance is on demand (#672); --full prints it.
    const { stdout, exitCode } = await run(["agent", "report", "--full"]);
    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/^# Topic: report {5}\(CLI v.+ \/ topic v15\)/m);
    const flat = stdout.replaceAll(/\s+/g, " ");
    const counting = flat.slice(flat.indexOf("## Counting evidence"));
    expect(counting).toContain(
      "**Only review comments count toward `surfaced`.**"
    );
    expect(counting).toContain(
      "A fix-up commit, a `git blame` date, or a finding in the code today is not a review comment"
    );
    const supply = flat.slice(
      flat.indexOf("**Supply what is missing.**"),
      flat.indexOf("**Show the results.**")
    );
    expect(supply).toContain("`estimatedViolations`");
    expect(supply).toContain("[Estimating violations](#estimating-violations)");
    expect(supply).not.toContain("saw no instance");
    expect(supply).not.toContain("contextTokens");
    expect(supply).not.toContain("callsPerCatch");
    const show = flat.slice(
      flat.indexOf("**Show the results.**"),
      flat.indexOf("**Ask before publishing.**")
    );
    expect(show).toContain("which are **your estimate**");
  });

  // taskless/cli#681: evidence beyond review comments had no field.
  it("defines one call-out for every kind evidence counts, never paths", async () => {
    const { stdout, exitCode } = await run([
      "agent",
      "report",
      "--section=counting-evidence",
    ]);
    expect(exitCode).toBe(0);
    for (const kind of RULE_SOURCES) {
      expect(stdout).toMatch(new RegExp(`^\\| \`${kind}\` +\\| \\S`, "m"));
    }
    const flat = stdout.replaceAll(/\s+/g, " ");
    expect(flat).toContain(
      "Code that merely follows a pattern is not a call-out"
    );
    expect(flat).toContain("Commits count inside `window`");
    expect(flat).toContain(
      "No path, file name, commit, or issue title goes in the facts"
    );
  });

  // An agent grepped for the escape helper, found where escaping already
  // happens, and published zero for a pattern fixed four times. Zero stays a
  // valid answer, but only after a search for the problem itself.
  it("asks for a searched estimate of a cloud candidate's violations", async () => {
    const { stdout, exitCode } = await run([
      "agent",
      "report",
      "--section=estimating-violations",
    ]);
    expect(exitCode).toBe(0);
    const flat = stdout.replaceAll(/\s+/g, " ");
    const estimating = flat.slice(flat.indexOf("## Estimating violations"));
    expect(estimating).not.toContain("## Facts schema");
    expect(estimating).toContain(
      "Zero is a fine answer, but only after you have looked."
    );
    expect(estimating).toContain(
      "**Search for the problem, not the protection.**"
    );
    expect(estimating).toContain("**Start from the real shape.**");
    expect(estimating).toContain("**Write the low end of your range.**");
  });

  // "Show it exactly as printed" read as verbatim, so agents fenced the
  // summary and its link stopped being clickable. The summary already says it
  // can be deleted, so the recipe no longer asks for that line again.
  it("relays the summary as chat text, not a code block", async () => {
    const { stdout, exitCode } = await run(["agent", "report"]);
    expect(exitCode).toBe(0);
    const flat = stdout.replaceAll(/\s+/g, " ");
    const show = flat.slice(
      flat.indexOf("**Show the results.**"),
      flat.indexOf("**Ask before publishing.**")
    );
    expect(show).toContain(
      "Relay it to the user as ordinary chat text, NOT inside a code block or quote"
    );
    expect(show).not.toContain("exactly as printed");
    const publish = flat.slice(
      flat.indexOf("**Publish, on a yes.**"),
      flat.indexOf("**Clean up.**")
    );
    expect(publish).toContain("give the link on its own line");
    expect(publish).toContain("NOT inside a code block");
  });

  // #768: the page is public to anyone with the link, so it needs its own yes.
  it("asks before publishing, after the results", async () => {
    const { stdout } = await run(["agent", "report"]);
    const question =
      "\n\n   Would you like a webpage version of this report? I'd publish it to tskl.es as an unlisted page: anyone with the link can read it, with no login. It names this repository and shows the rules, their example code, and the counts above. It expires after 30 days, and I can delete it sooner if you ask.\n\n";
    expect(stdout).toContain(question);
    const places = [
      stdout.indexOf("report --from=.taskless/.tmp-report.json --preview\n"),
      stdout.indexOf(question),
      stdout.indexOf("report --from=.taskless/.tmp-report.json\n"),
    ];
    expect(places).not.toContain(-1);
    expect(places).toEqual(places.toSorted((x, y) => x - y));
    const flat = stdout.replaceAll(/\s+/g, " ");
    expect(flat).toContain("Only a yes to this question publishes.");
  });

  it("previews the finished results and publishes nothing", async () => {
    const { factsPath, env, requests } = await publishable();
    const preview = await run(
      ["report", `--from=${factsPath}`, "--preview"],
      env
    );
    expect(preview.exitCode).toBe(0);
    expect(preview.stdout).toContain(
      "Rule alpha (Taskless ast-grep rule): 9 review comments; found today: 2 problems in 1 file\n"
    );
    expect(preview.stdout).toContain(
      "Found in the code today: 4 problems in 2 files."
    );
    expect(preview.stdout).toContain("This report has not been published.");

    const json = await run(
      ["report", `--from=${factsPath}`, "--preview", "--json"],
      env
    );
    expect(JSON.parse(json.stdout)).toEqual({
      ok: true,
      published: false,
      summary: preview.stdout.trimEnd(),
    });
    expect(requests).toEqual([]);
    await expect(recordsIn(cwd)).resolves.toEqual([]);

    // The same facts publish afterwards.
    const published = await run(["report", `--from=${factsPath}`], env);
    expect(published.exitCode).toBe(0);
    expect(requests).toHaveLength(1);
  });

  it("refuses a preview of too few rules, as a publish would", async () => {
    const { factsPath, env } = await publishable();
    await rm(join(cwd, ".taskless", "rules", "sg", "gamma"), {
      recursive: true,
    });
    await writeFile(factsPath, JSON.stringify(factsFor(["alpha", "beta"])));
    const { stderr, exitCode } = await run(
      ["report", `--from=${factsPath}`, "--preview"],
      env
    );
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("REPORT_INSUFFICIENT");
  });

  it("refuses --preview without --from", async () => {
    for (const args of [[], ["--delete=2026-10-13_142200.json"]]) {
      const { stdout, stderr, exitCode } = await run([
        "report",
        "--preview",
        ...args,
      ]);
      expect(exitCode).not.toBe(0);
      expect(stderr).toContain("INVALID_INPUT");
      expect(stdout).toBe("");
    }
  });

  it("refuses --from and --delete together", async () => {
    const { stderr, exitCode } = await run([
      "report",
      "--from=x.json",
      "--delete=y.json",
    ]);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("INVALID_INPUT");
  });
});
