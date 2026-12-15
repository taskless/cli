import { describe, expect, it } from "vitest";

import { strictFailures } from "../src/rules/strict";

const skipped = [
  { rule: "demo", reason: "not authenticated, so it was not verified" },
  { rule: "other", reason: "not authenticated, so it was not verified" },
];
const ran = { engine: "vale" as const, results: [], notices: [] };

describe("strictFailures", () => {
  it("is empty when every rule ran", () => {
    expect(strictFailures([], [ran])).toEqual([]);
  });

  it("names each skipped rule with its reason, in one entry", () => {
    expect(strictFailures(skipped, [ran])).toEqual([
      "`--strict` is set and 2 runtime rules did not run: demo (not authenticated, so it was not verified), other (not authenticated, so it was not verified).",
    ]);
  });

  it("counts only the rules --rule selected", () => {
    expect(strictFailures(skipped, [ran], [])).toEqual([]);
    expect(strictFailures(skipped, [ran], ["demo"])).toEqual([
      "`--strict` is set and 1 runtime rule did not run: demo (not authenticated, so it was not verified).",
    ]);
  });

  it("fails for an engine that could not run", () => {
    expect(
      strictFailures([], [{ ...ran, unavailable: "Vale is not available." }])
    ).toEqual([
      "`--strict` is set and no vale rule ran: Vale is not available.",
    ]);
  });
});
