import { readFile } from "node:fs/promises";
import { basename } from "node:path";

import { parseDocument } from "yaml";

import { listRuleIds, ruleFilePath } from "../rules/engines";
import { verifyOneRule } from "../rules/inspect";
import { scanProject } from "../rules/scan-project";
import { resolveRepositoryContext } from "../util/git-remote";
import { CLIError } from "../util/cli-error";
import { CLI_VERSION } from "../version";
import {
  caseExamples,
  NO_EXAMPLES,
  type CaseExamples,
  type NamedExamples,
} from "./examples";
import { countFindings, type Measurement } from "./findings";
import type { Findings, TestStatus } from "./types";

/**
 * Everything about a report the CLI can establish on its own, without the
 * network and without the agent.
 *
 * `taskless report` prints this, and `taskless report --from` builds on it, so
 * the two can never disagree about what a rule's engine, language or test
 * status is: the CLI's answer is the one published, whatever the facts say.
 */

/** A rule under `.taskless/rules/`, as the CLI sees it. */
export interface LocalRule {
  id: string;
  engine: "sg" | "vale" | "runtime";
  tier: "cli" | "cloud";
  language: string;
  /** The test status, with the example of each side the report shows. */
  tests: { status: TestStatus } & CaseExamples;
  /** Matches in the code today, from the CLI's own scan; absent when unmeasured. */
  violations?: number;
  /** Files holding those matches. */
  files?: number;
}

export interface DraftScope {
  provider: "github" | "none";
  owner?: string;
  repo?: string;
  url?: string;
  /** For `provider: "none"`: the default label, the directory name. */
  label?: string;
}

export interface ReportDraft {
  producer: { kind: "cli"; cliVersion: string };
  scope: DraftScope;
  rules: LocalRule[];
  /**
   * What the rules find in the code today, across every rule, from the CLI's
   * own scan. Absent when any rule could not be measured; `unmeasured` says why.
   */
  findings?: Findings;
  unmeasured?: string;
  /** The facts the agent must still supply, by facts-file key. */
  missing: string[];
}

/**
 * What a Vale rule's language is reported as. Vale lints prose, not a
 * programming language, and the schema requires a language for every rule.
 */
const VALE_LANGUAGE = "Prose";

/** What a runtime rule's checks are written in. */
const RUNTIME_LANGUAGE = "TypeScript";

/** An sg rule's `language:`, as ast-grep spells it. */
async function sgLanguage(cwd: string, id: string): Promise<string> {
  try {
    const source = await readFile(ruleFilePath(cwd, "sg", id), "utf8");
    const parsed: unknown = parseDocument(source).toJS();
    const language = (parsed as { language?: unknown } | null)?.language;
    if (typeof language === "string" && language !== "") return language;
  } catch {
    // An unreadable rule is `validate`'s finding to report. Here it only
    // costs the language, which falls back below.
  }
  return "Unknown";
}

async function testStatus(
  cwd: string,
  engine: "sg" | "vale",
  id: string
): Promise<TestStatus> {
  const { status } = await verifyOneRule(cwd, { engine, ruleId: id });
  switch (status) {
    case "passed": {
      return "pass";
    }
    case "refused": {
      return "refused";
    }
    // A rule that failed before its tests ran is reported as failing, not as
    // `not-run`: the report's `not-run` means nothing tried to test it, and
    // here something did and found it broken.
    case "failed":
    case "not-run": {
      return "fail";
    }
  }
}

/**
 * Every rule under `.taskless/rules/`, with its tests run.
 *
 * @param named The fixture cases the facts name to publish, by rule id.
 */
export async function collectLocalRules(
  cwd: string,
  named: ReadonlyMap<string, NamedExamples> = new Map()
): Promise<LocalRule[]> {
  const rules: LocalRule[] = [];
  for (const id of await listRuleIds(cwd, "sg")) {
    rules.push({
      id,
      engine: "sg",
      tier: "cli",
      language: await sgLanguage(cwd, id),
      tests: {
        status: await testStatus(cwd, "sg", id),
        ...(await caseExamples(cwd, "sg", id, named.get(id))),
      },
    });
  }
  for (const id of await listRuleIds(cwd, "vale")) {
    rules.push({
      id,
      engine: "vale",
      tier: "cli",
      language: VALE_LANGUAGE,
      tests: {
        status: await testStatus(cwd, "vale", id),
        ...(await caseExamples(cwd, "vale", id, named.get(id))),
      },
    });
  }
  // A runtime rule runs only where Taskless Cloud blessed it, and a report is
  // published logged out, so it is reported as the cloud tier, untested.
  for (const id of await listRuleIds(cwd, "runtime")) {
    if (named.has(id)) {
      throw new CLIError(
        `rules[${id}].examples is set, but the report publishes no fixtures for a runtime rule. Remove it.`,
        "REPORT_INVALID"
      );
    }
    rules.push({
      id,
      engine: "runtime",
      tier: "cloud",
      language: RUNTIME_LANGUAGE,
      tests: { status: "not-run", ...NO_EXAMPLES },
    });
  }
  return rules;
}

export async function resolveDraftScope(cwd: string): Promise<DraftScope> {
  const { repositoryUrl } = await resolveRepositoryContext(cwd);
  if (repositoryUrl !== null) {
    // `resolveRepositoryContext` returns the canonical
    // `https://github.com/{owner}/{repo}`, so both are positional.
    const segments = repositoryUrl.split("/");
    const owner = segments[3];
    const repo = segments[4];
    if (owner !== undefined && repo !== undefined) {
      return { provider: "github", owner, repo, url: repositoryUrl };
    }
  }
  return { provider: "none", label: basename(cwd) };
}

/** The facts-file keys the agent must supply for this draft. */
function missingFacts(rules: LocalRule[]): string[] {
  return ["window", "history", ...rules.map((rule) => `rules[${rule.id}]`)];
}

/**
 * Scan the project as `check --local` would and count each rule's matches.
 *
 * Anonymous keeps the draft offline: no reconcile, so no request. A scan that
 * throws leaves the report unmeasured rather than failing the draft, since
 * every other fact in it is still worth printing.
 */
async function measureLocalRules(
  cwd: string,
  rules: LocalRule[]
): Promise<Measurement> {
  const counted = rules.map(({ id, engine }) => ({ id, engine }));
  // Nothing to scan, or a rule no anonymous scan runs: the count is decided
  // without spending a scan on it.
  if (rules.length === 0 || rules.some((rule) => rule.engine === "runtime")) {
    return countFindings({ cwd, rules: counted, failures: [], results: [] });
  }
  try {
    const { plan, dispatched } = await scanProject(cwd, {
      paths: [],
      anonymous: true,
      dangerouslyRunScripts: false,
    });
    return countFindings({
      cwd,
      rules: counted,
      failures: [...plan.failures, ...dispatched.failures],
      results: dispatched.results,
    });
  } catch (error) {
    return {
      measured: false,
      reason: `the scan failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * @param named The fixture cases the facts name to publish, by rule id. A case
 * that cannot be published is refused with `REPORT_INVALID`.
 */
export async function buildDraft(
  cwd: string,
  named?: ReadonlyMap<string, NamedExamples>
): Promise<ReportDraft> {
  const [scope, collected] = await Promise.all([
    resolveDraftScope(cwd),
    collectLocalRules(cwd, named),
  ]);
  const measurement = await measureLocalRules(cwd, collected);
  const rules = measurement.measured
    ? collected.map((rule) => ({
        ...rule,
        ...measurement.perRule.get(rule.id),
      }))
    : collected;
  return {
    producer: { kind: "cli", cliVersion: CLI_VERSION },
    scope,
    rules,
    ...(measurement.measured
      ? { findings: measurement.findings }
      : { unmeasured: measurement.reason }),
    missing: missingFacts(rules),
  };
}
