import { readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  readRuleFixtures,
  type CaseReach,
  type FixtureBucket,
  type FixtureCase,
} from "../rules/fixtures";
import { withSgCaseReach } from "../rules/sg-fixtures";
import { withValeCaseReach } from "../rules/vale/verify";
import type { ReportFacts } from "../schemas/report-facts";
import { CLIError } from "../util/cli-error";

/** The fixture cases the facts name for one rule, by side. */
export type NamedExamples = NonNullable<
  ReportFacts["rules"][number]["examples"]
>;

/** One side's example: its code, and the case it came from. */
interface Example {
  code: string;
  name: string;
}

/** What a rule's report entry shows of its fixtures. */
export interface CaseExamples {
  fail: string | null;
  pass: string | null;
  /** The case each side came from, so the facts can name another. */
  examples: Record<FixtureBucket, string | null>;
}

export const NO_EXAMPLES: CaseExamples = {
  fail: null,
  pass: null,
  examples: { fail: null, pass: null },
};

/** The first file that holds more than whitespace, in path order. */
async function firstCode(
  fixture: FixtureCase,
  files: readonly string[]
): Promise<Example | undefined> {
  for (const file of files.toSorted((a, b) => a.localeCompare(b))) {
    const raw = await readFile(join(fixture.root, file), "utf8");
    const code = raw.trim();
    if (code !== "") return { code, name: fixture.name };
  }
  return undefined;
}

/**
 * The case that best shows what a bucket is about.
 *
 * Only a file the rule reads can be the example: a `pass/` case may hold an
 * offending file the rule's scope skips, and that file is violating code. A
 * case holding such a file is there to show the exclusion, so it is used only
 * when no ordinary case has anything to show. Cases are tried in name order,
 * and the first ordinary one ends the search, since each costs engine runs.
 */
async function chooseExample(
  cases: readonly FixtureCase[],
  reachOf: (fixture: FixtureCase) => Promise<CaseReach>
): Promise<Example | undefined> {
  let exclusion: Example | undefined;
  for (const fixture of cases) {
    const { read, excluded } = await reachOf(fixture);
    const example = await firstCode(fixture, read);
    if (example === undefined) continue;
    if (excluded.length === 0) return example;
    exclusion ??= example;
  }
  return exclusion;
}

function refuse(ruleId: string, bucket: FixtureBucket, why: string): CLIError {
  return new CLIError(
    `rules[${ruleId}].examples.${bucket} ${why}`,
    "REPORT_INVALID"
  );
}

/**
 * A rule's published examples: the cases the facts name, or the CLI's choice.
 *
 * With no named case, fixtures that cannot be read or an engine that cannot
 * run leave the side without an example, since nothing then says which file is
 * safe to show; the rule's test status already reports the failure. A case the
 * facts name is a request, so one that cannot be honored refuses the publish.
 */
export async function caseExamples(
  cwd: string,
  engine: "sg" | "vale",
  ruleId: string,
  named: NamedExamples = {}
): Promise<CaseExamples> {
  const withReach = engine === "sg" ? withSgCaseReach : withValeCaseReach;
  const choose = async (
    bucket: FixtureBucket
  ): Promise<Example | undefined> => {
    const name = named[bucket];
    try {
      const { cases } = await readRuleFixtures(cwd, engine, ruleId);
      const inBucket = cases.filter((fixture) => fixture.bucket === bucket);
      if (name === undefined) {
        return await withReach(cwd, ruleId, (reachOf) =>
          chooseExample(inBucket, reachOf)
        );
      }
      const wanted = inBucket.filter((fixture) => fixture.name === name);
      if (wanted.length === 0) {
        throw refuse(
          ruleId,
          bucket,
          `names "${name}", which is not a case under tests/${bucket}/. Its cases: ${inBucket.map((fixture) => fixture.name).join(", ") || "none"}.`
        );
      }
      const example = await withReach(cwd, ruleId, (reachOf) =>
        chooseExample(wanted, reachOf)
      );
      if (example === undefined) {
        throw refuse(
          ruleId,
          bucket,
          `names "${name}", which holds no file the rule reads, so it has nothing to publish.`
        );
      }
      return example;
    } catch (error) {
      if (error instanceof CLIError) throw error;
      if (name === undefined) return undefined;
      throw refuse(
        ruleId,
        bucket,
        `could not be read: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };
  const fail = await choose("fail");
  const pass = await choose("pass");
  return {
    fail: fail?.code ?? null,
    pass: pass?.code ?? null,
    examples: { fail: fail?.name ?? null, pass: pass?.name ?? null },
  };
}
