import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import process from "node:process";

import {
  reportRun,
  type RunReportBody,
  type RunReportResult,
  type V2Outcome,
} from "../api/v2";
import { resolveActingOrg } from "../auth/org";
import { getToken } from "../auth/token";
import type { CheckSummary } from "../schemas/check";
import { resolveRunEnvironment } from "../util/adoption-dimensions";
import { resolveRepositoryUrl } from "../util/git-remote";
import type { SuppressedSummary } from "./summarize-findings";
import { CLI_VERSION } from "../version";

/**
 * The run log: one report to the organization per authenticated `check`
 * (taskless/taskless#772), so it can see what its rules catch.
 *
 * This is NOT telemetry. It goes to the organization the token belongs to,
 * not to anonymous product analytics, so `TASKLESS_TELEMETRY_DISABLED` and
 * `"telemetry": false` do not reach it, and it has no opt-out of its own: a
 * logged-out run sends nothing, and `--local` (no API call of any kind) sends
 * nothing.
 *
 * Counts only. The body carries the `check --json` `summary` and the run's
 * shape, never a path, a line of code, or a finding's message.
 *
 * Best-effort in every direction: nothing here prints, throws, or touches the
 * exit code, and the whole exchange is bounded by {@link RUN_REPORT_TIMEOUT_MS}.
 */

/** The longest a finished `check` waits for its report, every step included. */
export const RUN_REPORT_TIMEOUT_MS = 3000;

/** What the service accepts in `suppressed`. */
const MAX_SUPPRESSED_RULES = 2000;
const MAX_RULE_ID_LENGTH = 255;

/** What `check` knows about a finished run. */
export interface CheckRunFacts {
  exitCode: number;
  durationMs: number;
  /** The same value `cli_check_completed` carries. */
  ruleCount: number;
  summary: CheckSummary;
  /** What `taskless-ignore` comments removed from the run. */
  suppressed: SuppressedSummary;
  scope: { diff: boolean; rules: boolean };
}

/** The checked-out commit and branch, each only when git can say. */
export async function resolveGitState(
  cwd: string,
  environment: NodeJS.ProcessEnv = process.env
): Promise<{ commit?: string; branch?: string }> {
  const [commit, head] = await Promise.all([
    git(cwd, ["rev-parse", "HEAD"]),
    // Names the branch of an unborn HEAD too, and nothing for a detached one.
    git(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
  ]);
  // A CI checkout is usually a detached HEAD, which names no branch. The
  // provider still knows which branch the job is for.
  const branch =
    head ??
    nonEmpty(environment.GITHUB_HEAD_REF) ??
    nonEmpty(environment.GITHUB_REF_NAME) ??
    nonEmpty(environment.CI_COMMIT_REF_NAME);
  return {
    ...(commit === undefined ? {} : { commit }),
    ...(branch === undefined ? {} : { branch }),
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

function git(cwd: string, arguments_: string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("git", arguments_, { cwd, timeout: 1000 }, (error, stdout) => {
      const value = stdout.trim();
      resolve(error || value === "" ? undefined : value);
    });
  });
}

/**
 * Whether the report may carry `suppressed`.
 *
 * The service refuses the whole report over a count it does not accept, so one
 * that is empty or does not fit is left out and the run is still recorded.
 */
function isSendable({ total, rules }: SuppressedSummary): boolean {
  return (
    total > 0 &&
    rules.length <= MAX_SUPPRESSED_RULES &&
    rules.every(
      ({ ruleId }) => ruleId !== "" && ruleId.length <= MAX_RULE_ID_LENGTH
    )
  );
}

/** Assemble the report body from a run's facts and where it ran. */
export function buildRunReport(
  facts: CheckRunFacts,
  context: {
    orgId: string | number;
    repositoryUrl: string;
    runId: string;
    git: { commit?: string; branch?: string };
    environment?: { ci: boolean; provider?: string };
  }
): RunReportBody {
  const hasGit =
    context.git.commit !== undefined || context.git.branch !== undefined;
  return {
    orgId: context.orgId,
    repositoryUrl: context.repositoryUrl,
    runId: context.runId,
    cliVersion: CLI_VERSION,
    environment: context.environment ?? resolveRunEnvironment(),
    ...(hasGit ? { git: context.git } : {}),
    scope: facts.scope,
    exitCode: facts.exitCode,
    durationMs: Math.max(0, Math.round(facts.durationMs)),
    ruleCount: facts.ruleCount,
    summary: facts.summary,
    ...(isSendable(facts.suppressed) ? { suppressed: facts.suppressed } : {}),
  };
}

/**
 * Send the run report, when there is anyone to send it to.
 *
 * Returns the last outcome for tests, or `undefined` when nothing was sent
 * (logged out, no resolvable repository, or the time ran out). Never throws.
 */
export async function sendRunReport(
  cwd: string,
  facts: CheckRunFacts,
  options: { timeoutMs?: number } = {}
): Promise<V2Outcome<RunReportResult, never> | undefined> {
  const timeoutMs = options.timeoutMs ?? RUN_REPORT_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve();
    }, timeoutMs);
  });
  try {
    const outcome = await Promise.race([
      attempt(cwd, facts, controller.signal),
      expired,
    ]);
    return outcome ?? undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    // Anything still in flight (a git process, a request) is abandoned, not
    // awaited: the run is over.
    controller.abort();
  }
}

async function attempt(
  cwd: string,
  facts: CheckRunFacts,
  signal: AbortSignal
): Promise<V2Outcome<RunReportResult, never> | undefined> {
  const token = await getToken(cwd, { silent: true });
  if (!token) return undefined;

  let repositoryUrl: string;
  try {
    repositoryUrl = await resolveRepositoryUrl(cwd);
  } catch {
    // The service files a run under its repository; with none, there is
    // nowhere to put it.
    return undefined;
  }

  const [org, gitState] = await Promise.all([
    resolveActingOrg(cwd, token, { signal }),
    resolveGitState(cwd),
  ]);
  if (signal.aborted) return undefined;

  const body = buildRunReport(facts, {
    orgId: org.subject,
    repositoryUrl,
    runId: randomUUID(),
    git: gitState,
  });

  let outcome = await reportRun(token, body, { signal });
  // One retry, with the same `runId`, for a failure a second attempt may not
  // repeat. The service stores a retried id once.
  if (
    outcome.status === "unavailable" &&
    outcome.retryable &&
    !signal.aborted
  ) {
    outcome = await reportRun(token, body, { signal });
  }
  return outcome;
}
