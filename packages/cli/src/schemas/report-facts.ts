import { z } from "zod";

import { EVIDENCE_SOURCES, RULE_SOURCES } from "../report/evidence";

/**
 * What the agent knows that the CLI cannot: the facts `taskless report --from`
 * reads.
 *
 * NOT A REPORTV1. The CLI builds the report; the agent supplies only what its
 * session taught it. Every object is strict, so a field someone else owns —
 * the `violations` and `files` the CLI measures, the value tskl.es estimates —
 * is refused rather than quietly merged, and the agent hears that it
 * tried to set something it does not own.
 *
 * Embedded into the `report` recipe as JSON Schema, so the recipe and this
 * file cannot describe two different shapes.
 */

const count = z.number().int().min(0);

const isoDate = z.iso.date().describe("A calendar date, YYYY-MM-DD");

const ruleId = z
  .string()
  .regex(/^[\dA-Za-z][\w.-]*$/)
  .max(128)
  .describe(
    "The rule's id: its directory name, or one you choose for a rule outside .taskless/"
  );

const surfaced = z
  .object({
    prs: count.describe(
      "Pull or merge requests merged in the window with at least one review comment asking for what this rule enforces"
    ),
    reviewComments: count.describe(
      "Review comments on those pull requests that ask for what this rule enforces, judged by reading each one. Bot and author comments count"
    ),
  })
  .strict()
  .describe("How often review raised this rule's pattern over the window");

const sources = z
  .array(z.enum(RULE_SOURCES))
  .min(1)
  .describe(
    "The kinds of source this rule came from, each once, never paths or file names. Conventions: `agent-files` (AGENTS.md, CLAUDE.md and the like), `conventions` (a pattern the code follows, or a TODO/FIXME-style comment asking for it), `docs` (documentation, `@deprecated` included), `tests` (tests that pin the behaviour). Reviews: `reviews` (review comments, counted in `surfaced`), `commits` (commits in the window that made the fix), `issues` (issues, tickets, recorded decisions, and comments on them). Give it on every rule or on none"
  );

const evidence = z
  .object(
    Object.fromEntries(
      EVIDENCE_SOURCES.map((source) => [
        source,
        z.number().int().min(1).optional(),
      ])
    ) as Record<(typeof EVIDENCE_SOURCES)[number], z.ZodOptional<z.ZodNumber>>
  )
  .strict()
  .describe(
    "How many explicit call-outs of this rule's pattern each listed kind holds: places that state or ask for it, never code that merely follows it. Each at least 1; leave a kind out for none. `reviews` has no key: `surfaced.reviewComments` is its count. Every key must be listed in `sources`, and `commits`, `issues`, `docs` and `tests` need a count when listed"
  );

const outcome = {
  title: z
    .string()
    .min(1)
    .max(200)
    .regex(/\S/)
    .describe(
      "What the rule enforces, in a phrase a reader of the report understands"
    ),
  // Optional in ReportV1, required here: a report whose rules do not say why
  // they matter is a list of titles.
  explain: z
    .string()
    .min(1)
    .max(1000)
    .regex(/\S/)
    .describe(
      "Why this rule is worth holding in this codebase, in one or two sentences: what goes wrong without it, and what holding it buys"
    ),
  surfaced,
  sources: sources.optional(),
  evidence: evidence.optional(),
};

const fixture = z
  .string()
  .min(1)
  .describe(
    "A short code sample; withheld if it holds anything you cannot vouch for"
  );

const exampleCase = z
  .string()
  .min(1)
  .describe(
    "A case's directory name under the rule's tests/pass/ or tests/fail/"
  );

/** Facts about a rule already under `.taskless/rules/`. */
const localRuleFacts = z
  .object({
    id: ruleId,
    ...outcome,
    examples: z
      .object({ pass: exampleCase.optional(), fail: exampleCase.optional() })
      .strict()
      .optional()
      .describe(
        "Which fixture case to publish on each side, when the one the draft names in `tests.examples` is not the one that best shows the rule"
      ),
  })
  .strict();

/** A rule the agent wrote into the repository's own linter. */
const legacyRuleFacts = z
  .object({
    id: ruleId,
    ...outcome,
    tool: z
      .string()
      .regex(/^[\w@./+-]+$/)
      .max(64)
      .describe("The linter it lives in, e.g. eslint, ruff, rubocop"),
    language: z.string().min(1).max(40),
    fail: fixture.optional().describe("Code the rule flags"),
    pass: fixture.optional().describe("Code the rule accepts"),
  })
  .strict();

/** A runtime-shaped candidate the agent did not author. */
const cloudCandidateFacts = z
  .object({
    id: ruleId,
    ...outcome,
    language: z.string().min(1).max(40),
    estimatedViolations: count.describe(
      "How many instances of this pattern you estimate are in the code today, from a quick search for the problem itself. An estimate, not a measurement: no rule has run. A zero means you searched and found none"
    ),
    fail: fixture.optional().describe("Code the rule would flag"),
    pass: fixture.optional().describe("Code the rule would accept"),
  })
  .strict();

export const reportFactsSchema = z
  .object({
    window: z
      .object({ from: isoDate, to: isoDate })
      .strict()
      .describe("The span of history you mined"),
    label: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "A name for the repository when it has no GitHub origin; defaults to its directory name"
      ),
    history: z
      .object({
        mergedPrs: count,
        reviewComments: count,
        agentAssistedPrs: count.describe(
          "Merged pull requests an agent helped write, as far as you can tell"
        ),
        patterns: z
          .object({
            ruleShaped: count.describe(
              "Recurring review patterns a rule could enforce"
            ),
            judgment: count.describe(
              "Recurring review patterns that need human judgment"
            ),
          })
          .strict(),
      })
      .strict()
      .describe(
        "What the window's history held. A zero is honest only for a source you read and found empty"
      ),
    rules: z
      .array(localRuleFacts)
      .describe("One entry per rule the draft listed under `rules`"),
    legacy: z
      .array(legacyRuleFacts)
      .default([])
      .describe("Rules you wrote into the repository's own linter"),
    cloud: z
      .array(cloudCandidateFacts)
      .default([])
      .describe("Runtime-shaped candidates you did not author"),
    redaction: z
      .object({
        counts: z
          .object({
            secret: count,
            email: count,
            person: count,
            customer: count,
            host: count,
            ip: count,
            phone: count,
            text: count,
          })
          .partial()
          .strict()
          .default({})
          .describe("What you removed or withheld yourself, by kind"),
        withheld: z
          .array(
            z.object({ id: ruleId, side: z.enum(["fail", "pass"]) }).strict()
          )
          .default([])
          .describe("Fixtures you chose not to publish"),
      })
      .strict()
      .default({ counts: {}, withheld: [] }),
  })
  .strict();

export type ReportFacts = z.infer<typeof reportFactsSchema>;
