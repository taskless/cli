import { sourceCounts, type RuleSource } from "./evidence";
import type { ReportRule, ReportV1 } from "./types";

/**
 * The brief rule summaries: one printed after a publish, and one for a report
 * that is only shown.
 *
 * A CLI template rather than prose the agent writes, so every report reads the
 * same and the recipe only has to say "show it". The page on tskl.es carries
 * the visual treatment; this is the companion a terminal can hold.
 *
 * The delete URL is deliberately absent. The summary names the record the CLI
 * can delete from, never the credential in it.
 *
 * No monthly rate either. tskl.es derives those, and a second copy of its
 * formula here is a number that drifts from the page without anyone noticing.
 * The summary states the two kinds of count it has, labelled apart: what the
 * CLI found in the code today, and what review raised over the window.
 *
 * Each rule also carries its non-zero evidence counts by kind, larger first
 * with the `reviews` group first on a tie, matching the counts in the facts
 * file rather than folding them into group totals.
 */

function tierLabel(rule: ReportRule): string {
  switch (rule.tier) {
    case "cli": {
      return `Taskless ${rule.engine === "vale" ? "Vale" : "ast-grep"} rule`;
    }
    case "legacy": {
      return `rule in ${rule.tool ?? "your linter"}`;
    }
    case "cloud": {
      return "Taskless Cloud candidate";
    }
  }
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

const SOURCE_LABELS: Record<RuleSource, readonly [string, string]> = {
  reviews: ["review comment", "review comments"],
  commits: ["fix-up commit", "fix-up commits"],
  issues: ["issue", "issues"],
  "agent-files": ["agent file", "agent files"],
  conventions: ["convention", "conventions"],
  docs: ["doc", "docs"],
  tests: ["test", "tests"],
};

/**
 * "4 fix-up commits, 2 review comments, 1 doc": each kind above zero,
 * larger first, reviews group first on a tie. Empty when the rule has none.
 */
function evidenceSuffix(rule: ReportRule): string {
  const parts = sourceCounts(rule).map(({ source, count }) => {
    const [one, many] = SOURCE_LABELS[source];
    return plural(count, one, many);
  });
  return parts.length === 0 ? "" : `: ${parts.join(", ")}`;
}

/** What review raised over the window, summed across every rule. */
function surfacedLine(report: ReportV1): string {
  let prs = 0;
  let comments = 0;
  for (const rule of report.rules) {
    prs += rule.surfaced?.prs ?? 0;
    comments += rule.surfaced?.reviewComments ?? 0;
  }
  const { from, to } = report.scope.window;
  return `Raised in review from ${from} to ${to}: ${plural(comments, "comment", "comments")} across ${plural(prs, "pull request", "pull requests")}.`;
}

/**
 * What the rules found, or that it was not counted and why.
 *
 * Never silent: a report without counts reads as one whose rules found
 * nothing unless the summary says otherwise. The reason is the draft's when
 * the scan was not countable, and the legacy rules' when the facts added some.
 */
function findingsLine(
  report: ReportV1,
  unmeasured: string | undefined
): string {
  const { findings, rules } = report;
  if (findings !== undefined) {
    return `Found in the code today: ${plural(findings.violations, "problem", "problems")} in ${plural(findings.files, "file", "files")}.`;
  }
  const reasons: string[] = [];
  if (unmeasured !== undefined) {
    // An engine failure can carry the engine's own multi-line output.
    reasons.push(unmeasured.replaceAll(/\s+/g, " ").trim());
  }
  const legacy = rules.filter((rule) => rule.tier === "legacy");
  if (legacy.length > 0) {
    reasons.push(
      `the CLI does not run rules written into another linter: ${legacy.map((rule) => rule.id).join(", ")}`
    );
  }
  const why = reasons.length === 0 ? "" : ` (${reasons.join("; ")})`;
  return `Found in the code today: not counted${why}. The report shows no problem counts.`;
}

/** What one rule found, or for a candidate what it is estimated to find. */
function foundText(rule: ReportRule): string {
  if (rule.violations !== undefined) {
    return `found today: ${plural(rule.violations, "problem", "problems")} in ${plural(rule.files ?? 0, "file", "files")}`;
  }
  if (rule.estimatedViolations !== undefined) {
    return `estimated in the code today: ${String(rule.estimatedViolations)}`;
  }
  return "";
}

/**
 * The results without a page.
 *
 * Each rule carries what it found, which the published summary leaves to the
 * page: a user who declines the page has only this. The last line is a fact
 * the agent relays, so the user is told there is no page yet.
 */
export function renderPreview(report: ReportV1, unmeasured?: string): string {
  return [
    "Taskless report",
    "",
    `Rules (${String(report.rules.length)}):`,
    ...report.rules.map((rule) => {
      const evidence = evidenceSuffix(rule);
      const found = foundText(rule);
      const separator = evidence === "" ? ": " : "; ";
      return `  - ${rule.title} (${tierLabel(rule)})${evidence}${found === "" ? "" : separator + found}`;
    }),
    "",
    findingsLine(report, unmeasured),
    surfacedLine(report),
    "",
    "This report has not been published.",
  ].join("\n");
}

export function renderSummary(options: {
  report: ReportV1;
  /** The draft's reason for having no counts, when it has none. */
  unmeasured?: string;
  url: string;
  expiresAt: string;
  record: string;
  invocation: string;
}): string {
  const { report, unmeasured, url, expiresAt, record, invocation } = options;
  const lines = [
    "Taskless report published",
    "",
    `Rules (${String(report.rules.length)}):`,
    ...report.rules.map(
      (rule) => `  - ${rule.title} (${tierLabel(rule)})${evidenceSuffix(rule)}`
    ),
    "",
    findingsLine(report, unmeasured),
    surfacedLine(report),
    "",
    `View it: ${url}`,
    `Expires: ${expiresAt.slice(0, 10)}`,
    "",
    "The report is unlisted: anyone with the link can view it.",
    `It can be deleted after review. Ask, or run \`${invocation} report --delete=${record}\`.`,
  ];
  return lines.join("\n");
}
