import type { EngineOutcome } from "./dispatch";
import type { SkippedRuntimeRule } from "./plan-check";

/**
 * What `check --strict` adds to a run's failures: one entry per kind of rule
 * that is in the project, was asked for, and did not run.
 *
 * A plain `check` reports these and leaves the exit code alone, because the
 * usual cause (no token, an unreachable service, a platform Vale does not
 * support) is not a problem with the code. A pipeline that relies on those
 * rules cannot tell that green from a clean one, and `--strict` is how it says
 * so. The cause is in the message, since under `--json` a reader may look at
 * `failures` alone.
 *
 * `selected` is the `--rule` subset of runtime rules, when one was given. The
 * plan lists every skipped rule in the project, and a rule nobody asked for is
 * not one this run failed to run.
 */
export function strictFailures(
  skipped: readonly SkippedRuntimeRule[],
  outcomes: readonly EngineOutcome[],
  selected?: readonly string[]
): string[] {
  const failures: string[] = [];
  const unrun =
    selected === undefined
      ? skipped
      : skipped.filter(({ rule }) => selected.includes(rule));
  if (unrun.length > 0) {
    const names = unrun.map(({ rule, reason }) => `${rule} (${reason})`);
    failures.push(
      `\`--strict\` is set and ${String(unrun.length)} runtime ${
        unrun.length === 1 ? "rule" : "rules"
      } did not run: ${names.join(", ")}.`
    );
  }
  for (const { engine, unavailable } of outcomes) {
    if (unavailable === undefined) continue;
    failures.push(
      `\`--strict\` is set and no ${engine} rule ran: ${unavailable}`
    );
  }
  return failures;
}
