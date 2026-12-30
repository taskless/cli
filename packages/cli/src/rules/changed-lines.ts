import { resolve } from "node:path";

import type { CheckResult } from "../types/check";
import type { LineRange } from "../util/unified-diff";

/**
 * The lines a finding covers, one-based and inclusive, as a diff counts them.
 *
 * `range` alone is not enough in two cases. ast-grep's end is exclusive, so a
 * match that ends at column 0 does not reach that line. And a Vale finding's
 * range names its first line only, however many lines the match crosses, so
 * the matched text's own newlines extend it.
 */
function findingLines(result: CheckResult): LineRange {
  const { start, end } = result.range;
  const lastOfRange =
    end.line > start.line && end.column === 0 ? end.line - 1 : end.line;
  // Newlines around the text are not lines it covers: a `raw` Vale match
  // conventionally opens on one, and its `range` is already corrected for it.
  const text = result.matchedText.replaceAll(/^[\r\n]+|[\r\n]+$/g, "");
  const lastOfText = start.line + text.split("\n").length - 1;
  return {
    start: start.line + 1,
    end: Math.max(lastOfRange, lastOfText) + 1,
  };
}

/**
 * Split findings for `check --diff --changes-only`: `reported` overlap a line
 * the diff added or modified, `leftOut` do not.
 *
 * Two kinds of finding have no line to compare. One about a whole file is
 * reported when any line of that file changed. One that says a rule or file
 * could not be checked is always reported: leaving it out would turn a check
 * that did not run into a clean result.
 *
 * `changedLines` is keyed by path relative to `cwd`, as the diff names it.
 */
export function splitByChangedLines(
  cwd: string,
  results: readonly CheckResult[],
  changedLines: ReadonlyMap<string, readonly LineRange[]>
): { reported: CheckResult[]; leftOut: CheckResult[] } {
  const byFile = new Map(
    [...changedLines].map(([path, ranges]) => [resolve(cwd, path), ranges])
  );
  const reported: CheckResult[] = [];
  const leftOut: CheckResult[] = [];
  for (const result of results) {
    const ranges = byFile.get(resolve(cwd, result.file)) ?? [];
    const lines = findingLines(result);
    const isReported =
      result.about === "not-checked" ||
      (result.about === "whole-file"
        ? ranges.length > 0
        : ranges.some(
            (range) => range.start <= lines.end && range.end >= lines.start
          ));
    (isReported ? reported : leftOut).push(result);
  }
  return { reported, leftOut };
}
