import type { CheckResult } from "../types/check";
import type { EngineOutcome } from "./dispatch";
import { projectPath, type IgnoreComment } from "./ignore-comments";
import { pairRegions, type RegionProblem } from "./ignore-regions";
import type { EngineName } from "./layout";
import { isUnusedSuppressionHint } from "./unused-suppression";

/** The `source` of a finding Taskless itself reports. */
export const TASKLESS_SOURCE = "taskless";

/** A finding a `taskless-ignore` comment removed. */
export interface SuppressedFinding {
  finding: CheckResult;
  /** The comment's reason, when it gives one. */
  reason?: string;
}

/** Which rules exist, and which of them this run asked about every file. */
export interface RulesOfRun {
  /** Every rule id in the project, whatever its engine. */
  known: ReadonlySet<string>;
  /**
   * The rules whose silence means there is nothing to report. A rule that was
   * skipped, failed or left out of the run is absent, so a comment naming it
   * is never called unused.
   */
  ran: ReadonlySet<string>;
}

/**
 * Work out {@link RulesOfRun} from what each engine had to run and how it went.
 *
 * An id two engines hold has run only when both did.
 */
export function rulesOfRun(options: {
  /** Rule ids by engine, as they are in the project. */
  project: Record<EngineName, readonly string[]>;
  /** Rule ids by engine that this run executed. */
  executed: Record<EngineName, readonly string[]>;
  /** `check --rule`: the only rules this run asked about. */
  selection?: Record<EngineName, readonly string[]>;
  outcomes: readonly EngineOutcome[];
  /**
   * The run covers part of the project. A runtime rule can match in one file
   * and report in another, so its silence then says nothing.
   */
  scoped: boolean;
}): RulesOfRun {
  const { project, executed, selection, outcomes, scoped } = options;
  const known = new Set<string>();
  const notRun = new Set<string>();
  for (const engine of Object.keys(project) as EngineName[]) {
    const outcome = outcomes.find((entry) => entry.engine === engine);
    const engineRan =
      outcome?.failure === undefined &&
      outcome?.unavailable === undefined &&
      !(scoped && engine === "runtime");
    const ids = new Set(engineRan ? executed[engine] : []);
    for (const result of outcome?.results ?? []) {
      if (result.about === "not-checked") ids.delete(result.ruleId);
    }
    for (const id of project[engine]) {
      known.add(id);
      const isSelected = selection?.[engine].includes(id) ?? true;
      if (!ids.has(id) || !isSelected) notRun.add(id);
    }
  }
  return {
    known,
    ran: new Set([...known].filter((id) => !notRun.has(id))),
  };
}

/**
 * The lines `comment` covers for one rule. A start with no end, and an end,
 * cover none.
 */
type LinesCovered = (
  comment: IgnoreComment,
  id: string
) => { from: number; to: number } | undefined;

/** Whether `comment` covers `finding`, which is in its file. */
function covers(
  comment: IgnoreComment,
  finding: CheckResult,
  linesCovered: LinesCovered
): boolean {
  if (!comment.ids.includes(finding.ruleId)) return false;
  if (comment.form === "file") return true;
  if (finding.about === "whole-file") return false;
  const lines = linesCovered(comment, finding.ruleId);
  const { line } = finding.range.start;
  return lines !== undefined && line >= lines.from && line <= lines.to;
}

/**
 * Remove the findings that `taskless-ignore` comments cover, and report the
 * comments that do nothing.
 *
 * A finding that says something could not be checked is never removed: a check
 * that did not happen must not read as a clean one.
 */
export function applyIgnores(options: {
  cwd: string;
  results: readonly CheckResult[];
  comments: readonly IgnoreComment[];
  rules: RulesOfRun;
}): { results: CheckResult[]; suppressed: SuppressedFinding[] } {
  const { cwd, results, comments, rules } = options;
  const byFile = new Map<string, IgnoreComment[]>();
  for (const comment of comments) {
    byFile.set(comment.file, [...(byFile.get(comment.file) ?? []), comment]);
  }
  const regions = pairRegions(comments);
  const linesCovered: LinesCovered = (comment, id) =>
    comment.form === "line"
      ? comment.covers
      : regions.regions.get(comment)?.get(id);
  const used = new Map<IgnoreComment, Set<string>>();
  const unchecked = new Set<string>();
  const kept: CheckResult[] = [];
  const suppressed: SuppressedFinding[] = [];

  for (const finding of results) {
    const file = projectPath(cwd, finding.file);
    if (finding.about === "not-checked") {
      unchecked.add(file);
      kept.push(finding);
      continue;
    }
    const isEngineHint =
      finding.source === "ast-grep" && isUnusedSuppressionHint(finding);
    const covering = isEngineHint
      ? []
      : (byFile.get(file) ?? []).filter((comment) =>
          covers(comment, finding, linesCovered)
        );
    if (covering.length === 0) {
      kept.push(finding);
      continue;
    }
    for (const comment of covering) {
      const ids = used.get(comment) ?? new Set();
      used.set(comment, ids.add(finding.ruleId));
    }
    const reason = covering.find((comment) => comment.reason)?.reason;
    suppressed.push({ finding, ...(reason === undefined ? {} : { reason }) });
  }

  for (const comment of comments) {
    for (const message of problems(comment, {
      rules,
      used: used.get(comment) ?? new Set(),
      unpaired: regions.unpaired.get(comment) ?? new Map(),
      fileChecked: !unchecked.has(comment.file),
    })) {
      kept.push(unusedHint(comment, message));
    }
  }
  return { results: kept, suppressed };
}

const DIRECTIVES: Record<IgnoreComment["form"], string> = {
  line: "taskless-ignore",
  file: "taskless-ignore-file",
  start: "taskless-ignore-start",
  end: "taskless-ignore-end",
};

/** What is wrong with a comment, one message for each id that does nothing. */
function problems(
  comment: IgnoreComment,
  context: {
    rules: RulesOfRun;
    used: ReadonlySet<string>;
    /** The ids for which a region comment has no other half. */
    unpaired: ReadonlyMap<string, RegionProblem>;
    fileChecked: boolean;
  }
): string[] {
  const { rules, used, unpaired, fileChecked } = context;
  const directive = DIRECTIVES[comment.form];
  // Text that only looks like a comment may be an example. A half pair that
  // names a real rule is still worth saying, since it ignores nothing.
  if (!comment.parsed) {
    return [...unpaired]
      .filter(([id]) => rules.known.has(id))
      .map(([id, problem]) => unpairedMessage(id, problem));
  }
  if (comment.ids.length === 0) {
    const effect = comment.form === "end" ? "ends" : "suppresses";
    return [
      `This comment names no rule, so it ${effect} nothing. Write \`${directive}: <rule-id>\`.`,
    ];
  }
  return [...new Set(comment.ids)].flatMap((id) => {
    if (used.has(id)) return [];
    const problem = unpaired.get(id);
    // Its start says whatever is wrong with the pair.
    if (comment.form === "end" && problem === undefined) return [];
    if (!rules.known.has(id)) {
      const effect = comment.form === "end" ? "ends" : "suppresses";
      return [
        `\`${directive}: ${id}\` ${effect} nothing: no rule has the id \`${id}\`.`,
      ];
    }
    if (problem !== undefined) return [unpairedMessage(id, problem)];
    if (!fileChecked || !rules.ran.has(id)) return [];
    if (comment.form === "start") {
      return [
        `\`${directive}: ${id}\` suppresses nothing: \`${id}\` has no finding on the lines between it and its \`${DIRECTIVES.end}\`. Remove both comments, or move them to lines of their own around the finding.`,
      ];
    }
    const where = comment.form === "file" ? "in this file" : "here";
    return [
      `\`${directive}: ${id}\` suppresses nothing: \`${id}\` has no finding ${where}. Remove the comment, or move it to the line the finding starts on.`,
    ];
  });
}

/** Why half a pair does nothing, and what to write. */
function unpairedMessage(id: string, problem: RegionProblem): string {
  const start = `\`${DIRECTIVES.start}: ${id}\``;
  const end = `\`${DIRECTIVES.end}: ${id}\``;
  if (problem.kind === "no-start") {
    return `${end} ends nothing: no ${start} is open above it. Remove the comment, or add the start.`;
  }
  const before =
    problem.restartedAt === undefined
      ? "follows it"
      : `comes before the next start on line ${String(problem.restartedAt + 1)}`;
  return `${start} suppresses nothing: no ${end} ${before}. Add the end after the last line to ignore.`;
}

function unusedHint(comment: IgnoreComment, message: string): CheckResult {
  return {
    source: TASKLESS_SOURCE,
    ruleId: "unused-suppression",
    severity: "hint",
    message,
    file: comment.file,
    range: { start: comment.start, end: comment.end },
    matchedText: comment.text,
  };
}
