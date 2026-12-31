import { relative, resolve } from "node:path";

import type { CheckSummary } from "../schemas/check";
import type { CheckResult } from "../types/check";
import type { SuppressedFinding } from "./apply-ignores";
import { RUNTIME_SOURCE } from "./runtime/harness";

type Severity = CheckResult["severity"];
type RuleSummary = CheckSummary["rules"][number];
type Engine = NonNullable<RuleSummary["engine"]>;

/** The engine directory each finding `source` comes from. */
const ENGINE_OF_SOURCE: Record<string, Engine | undefined> = {
  "ast-grep": "sg",
  vale: "vale",
  [RUNTIME_SOURCE]: "runtime",
};

function zeroSeverities(): Record<Severity, number> {
  return { error: 0, warning: 0, info: 0, hint: 0 };
}

/**
 * Count `results` overall and per rule, for `check --json`'s `summary`.
 *
 * Grouped by `source` and `ruleId` together, never by id alone: two engines
 * can hold a rule with the same id, and folding them into one entry would
 * report a count neither rule has. Files are counted in one spelling relative
 * to `cwd`, so `./a.ts` and `a.ts` are one file.
 *
 * Only rules with findings appear. A rule with none is not listed, because
 * `results` cannot tell a rule that found nothing from one that did not run,
 * and a listed zero would claim the first.
 */
export function summarizeFindings(
  cwd: string,
  results: readonly CheckResult[]
): CheckSummary {
  const severities = zeroSeverities();
  const allFiles = new Set<string>();
  const byRule = new Map<
    string,
    { summary: RuleSummary; files: Set<string> }
  >();

  for (const result of results) {
    const file = relative(cwd, resolve(cwd, result.file));
    severities[result.severity]++;
    allFiles.add(file);

    const key = JSON.stringify([result.source, result.ruleId]);
    let entry = byRule.get(key);
    if (entry === undefined) {
      const engine = ENGINE_OF_SOURCE[result.source];
      entry = {
        summary: {
          ...(engine === undefined ? {} : { engine }),
          ruleId: result.ruleId,
          total: 0,
          files: 0,
          severities: zeroSeverities(),
        },
        files: new Set(),
      };
      byRule.set(key, entry);
    }
    entry.summary.total++;
    entry.summary.severities[result.severity]++;
    entry.files.add(file);
  }

  const rules = [...byRule.values()]
    .map(({ summary, files }) => ({ ...summary, files: files.size }))
    .toSorted(
      (a, b) =>
        b.total - a.total ||
        a.ruleId.localeCompare(b.ruleId) ||
        (a.engine ?? "").localeCompare(b.engine ?? "")
    );

  return {
    total: results.length,
    files: allFiles.size,
    severities,
    rules,
  };
}

/** Findings ignored by a comment, counted per rule for the run report. */
export interface SuppressedSummary {
  total: number;
  /**
   * One entry per rule id. `engine` is absent when rules of two engines share
   * the id, or when the engine is not known.
   */
  rules: Array<{ engine?: Engine; ruleId: string; total: number }>;
}

/**
 * Count what `taskless-ignore` comments removed, most ignored rule first.
 *
 * `total` is always the sum of `rules`, and an id appears once even when two
 * engines hold it: the service refuses a report where either is not so.
 */
export function summarizeSuppressed(
  suppressed: readonly SuppressedFinding[]
): SuppressedSummary {
  const byId = new Map<string, SuppressedSummary["rules"][number]>();
  for (const { finding } of suppressed) {
    const { ruleId } = finding;
    const engine = ENGINE_OF_SOURCE[finding.source];
    const entry = byId.get(ruleId);
    const isOneEngine =
      engine !== undefined && (entry === undefined || entry.engine === engine);
    byId.set(ruleId, {
      ...(isOneEngine ? { engine } : {}),
      ruleId,
      total: (entry?.total ?? 0) + 1,
    });
  }
  return {
    total: suppressed.length,
    rules: [...byId.values()].toSorted(
      (a, b) => b.total - a.total || a.ruleId.localeCompare(b.ruleId)
    ),
  };
}
