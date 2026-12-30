import { describe, expect, it } from "vitest";

import { splitByChangedLines } from "../src/rules/changed-lines";
import type { CheckResult } from "../src/types/check";

function finding(overrides: Partial<CheckResult> = {}): CheckResult {
  return {
    source: "ast-grep",
    ruleId: "demo",
    severity: "error",
    message: "demo",
    file: "src/a.ts",
    range: { start: { line: 4, column: 2 }, end: { line: 4, column: 8 } },
    matchedText: "eval()",
    ...overrides,
  };
}

/** Whether `result` is reported when `lines` (one-based) of `src/a.ts` changed. */
function isReported(
  result: CheckResult,
  ...lines: Array<[number, number]>
): boolean {
  const changed = new Map([
    ["src/a.ts", lines.map(([start, end]) => ({ start, end }))],
  ]);
  return (
    splitByChangedLines("/project", [result], changed).reported.length === 1
  );
}

describe("splitByChangedLines", () => {
  it("compares a finding's zero-based line with the diff's one-based one", () => {
    expect(isReported(finding(), [5, 5])).toBe(true);
    expect(isReported(finding(), [4, 4])).toBe(false);
    expect(isReported(finding(), [6, 6])).toBe(false);
  });

  it("reports a finding over several lines when any of them changed", () => {
    const result = finding({
      range: { start: { line: 4, column: 0 }, end: { line: 6, column: 1 } },
      matchedText: "eval(\n  x\n)",
    });
    expect(isReported(result, [5, 5])).toBe(true);
    expect(isReported(result, [6, 6])).toBe(true);
    expect(isReported(result, [7, 7])).toBe(true);
    expect(isReported(result, [1, 4], [8, 9])).toBe(false);
  });

  it("does not count the line a match ends before", () => {
    const result = finding({
      range: { start: { line: 4, column: 0 }, end: { line: 5, column: 0 } },
      matchedText: "eval()\n",
    });
    expect(isReported(result, [5, 5])).toBe(true);
    expect(isReported(result, [6, 6])).toBe(false);
  });

  it("extends a Vale finding over the lines its match crosses", () => {
    // Vale's range names the first line only.
    const result = finding({ source: "vale", matchedText: "one\ntwo" });
    expect(isReported(result, [6, 6])).toBe(true);
    expect(isReported(result, [7, 7])).toBe(false);
  });

  it("does not count the newline a raw Vale match opens on", () => {
    const result = finding({ source: "vale", matchedText: "\n**Bold**\n" });
    expect(isReported(result, [5, 5])).toBe(true);
    expect(isReported(result, [6, 6])).toBe(false);
  });

  it("reports a whole-file finding when any line of the file changed", () => {
    const result = finding({ about: "whole-file" });
    expect(isReported(result, [90, 90])).toBe(true);
    expect(isReported(result)).toBe(false);
  });

  it("always reports that a rule or file could not be checked", () => {
    const result = finding({
      about: "not-checked",
      file: ".taskless/rules/runtime/demo/check.ts",
    });
    expect(isReported(result)).toBe(true);
  });

  it("leaves out a finding in a file the diff does not name", () => {
    const { reported, leftOut } = splitByChangedLines(
      "/project",
      [finding({ file: "src/b.ts" }), finding({ file: "./src/a.ts" })],
      new Map([["src/a.ts", [{ start: 5, end: 5 }]]])
    );
    expect(reported.map((result) => result.file)).toEqual(["./src/a.ts"]);
    expect(leftOut.map((result) => result.file)).toEqual(["src/b.ts"]);
  });
});
