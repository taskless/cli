import { describe, expect, it } from "vitest";

import { getRecipe } from "../src/prompts/recipes";

const check = getRecipe("check");
if (check === undefined) throw new Error("no recipe for check");

describe("the check recipe", () => {
  it("is topic v17", () => {
    expect(check).toMatch(/^# Topic: check {5}\(CLI v.+ \/ topic v17\)/m);
  });

  it("documents --strict where a skip is said to leave the exit code alone", () => {
    expect(check).toContain("- `--strict`:");
    expect(check).toContain("unless `--strict` is set");
  });

  it("documents --changes-only and what it misses", () => {
    expect(check).toContain("- `--changes-only`:");
    expect(check).toContain("on a line it did not touch");
    expect(check).toMatch(/A full\s+`check` on the main branch/);
  });

  it("lists --rule among its flags", () => {
    const flags = check.slice(
      check.indexOf("## Flags"),
      check.indexOf("## Steps")
    );
    expect(flags).toContain("- `--rule=<id>`:");
    expect(flags).toContain("repeatable");
  });

  it("orders a large repository as summary first, then one rule", () => {
    const summary = check.indexOf("run `check --json --summary` first");
    const rule = check.indexOf("`check --json --rule=<id>`");
    expect(summary).toBeGreaterThan(-1);
    expect(rule).toBeGreaterThan(summary);
  });

  it("lists RULE_NOT_FOUND for an unknown --rule id", () => {
    const errors = check.slice(check.indexOf("## Errors"));
    expect(errors).toContain(
      "| `RULE_NOT_FOUND` | a `--rule` id names no rule"
    );
  });
});
