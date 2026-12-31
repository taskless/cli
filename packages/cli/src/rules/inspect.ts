import { readFile } from "node:fs/promises";

import { parse } from "yaml";

import {
  ruleCapturesDirectory,
  ruleConfigPath,
  ruleDirectory,
  ruleFilePath,
} from "./engines";
import {
  describeCoverageShortfall,
  type FixtureCaseResult,
  type FixtureFinding,
} from "./fixtures";
import { findDroppedText } from "./dropped-text";
import { describeEmptySgScope } from "./sg-scope";
import { type EngineName } from "./layout";
import {
  assessCaptureDirectory,
  discoverRuntimeRules,
  strayModules,
} from "./runtime/discover";
import { readRuntimeFixtures } from "./runtime/fixtures";
import { RUN_SCRIPTS_WARNING } from "./runtime/harness";
import {
  describeFixtureReport,
  runRuntimeFixtures,
} from "./runtime/run-fixtures";
import { validateValeRuleConfig } from "../schemas/vale-config";
import { valeTreeGrammarsViolation } from "./vale/grammar-tree";
import { validateValeRule } from "../schemas/vale-rule";
import { collectNotices } from "../util/notices";
import { verifyRule, type VerifyResult } from "./verify";
import type { SgTrap } from "./sg-traps";
import { violate, type RuleViolation } from "./constraints";
import { describeRuleIdCollision, findRuleIdCollision } from "./id-uniqueness";
import { verifyValeRule } from "./vale/verify";
import type { ResolvedRule } from "./resolve-path";

/** What `validate` concluded about one rule. */
export interface RuleValidation {
  engine: EngineName;
  ruleId: string;
  ok: boolean;
  errors: string[];
  /**
   * The subset of `errors` a published constraint accounts for.
   *
   * `errors` stays complete, so a consumer reading only it sees what it saw
   * before this field existed. This is what lets a consumer map a rejection to
   * the rationale we publish in `reference.json` without matching on our
   * wording, which rots the first time a message is rephrased.
   *
   * Empty when nothing failed, and also when what failed is not something a
   * published constraint describes. An unattributable error is left
   * unattributed rather than given the nearest plausible id: a wrong
   * attribution sends a reader to a rationale that does not explain their
   * failure, which is worse than sending them to none.
   */
  violations: RuleViolation[];
  /**
   * Things true about the rule that do not make it invalid, one per element. An
   * sg rule spelled `language: typescript` reaches the right parser and fails
   * nothing, but the canonical spelling is `TypeScript` — worth saying, not
   * worth failing. Surfaced even on a pass, for the same reason
   * {@link RuleVerification.notices} is.
   *
   * A list rather than one joined string so the renderer owns presentation: it
   * prints one `    notice: ` marker per element. A producer that picked its own
   * separator mis-rendered instead — which is exactly what `language:` did,
   * joining two independent advisories with a space into one run-on line.
   */
  notices: string[];
  /**
   * Notices the rule acknowledged and so are not in `notices`, each with the
   * id the rule named and the text that would have printed. Only an sg trap
   * notice can be acknowledged (`metadata.taskless.acknowledge`); every other
   * engine reports `[]`. Empty, never absent, for `findings`' reason.
   */
  acknowledged: SgTrap[];
}

/**
 * The four outcomes of verifying one rule, as one value.
 *
 * - `passed`: the tests ran and passed.
 * - `failed`: the tests ran and something failed.
 * - `not-run`: the rule failed before its tests ran (`validate` rejected it,
 *   or its fixtures could not be read), and nothing refused it.
 * - `refused`: the execution policy declined to run its tests.
 */
export type VerifyStatus = "passed" | "failed" | "not-run" | "refused";

/** What `verify` concluded about one rule. */
export interface RuleVerification {
  engine: EngineName;
  ruleId: string;
  /**
   * The outcome, and the field to branch on.
   *
   * `ok`, `ran` and `refused` are all derived from it by
   * {@link verification}, so no producer can set them inconsistently. They
   * spread the four outcomes over three fields, which let a consumer read `ok`
   * alone and report a rule that never ran as passing; each consumer had also
   * grown its own precedence for combining them.
   */
  status: VerifyStatus;
  /** Derived from `status`: true exactly when it is `passed`. */
  ok: boolean;
  errors: string[];
  /**
   * The subset of `errors` a published constraint accounts for.
   *
   * `errors` stays complete, so a consumer reading only it sees what it saw
   * before this field existed. This is what lets a consumer map a rejection to
   * the rationale we publish in `reference.json` without matching on our
   * wording, which rots the first time a message is rephrased.
   *
   * Empty when nothing failed, and also when what failed is not something a
   * published constraint describes. An unattributable error is left
   * unattributed rather than given the nearest plausible id: a wrong
   * attribution sends a reader to a rationale that does not explain their
   * failure, which is worse than sending them to none.
   */
  violations: RuleViolation[];
  /**
   * Whether the rule's tests actually ran. Derived from `status`: true exactly
   * when it is `passed` or `failed`.
   *
   * Load-bearing rather than advisory. `verify` used to report a runtime rule as
   * `ok: true, ran: false` and print a tick, so the one field that knew the
   * rule had not been tested was the one nothing read.
   */
  ran: boolean;
  /**
   * Set when the execution policy refused the run, carrying the reason.
   * Present exactly when `status` is `refused`.
   *
   * The outcome `ok` cannot express. A rule that cannot run because nothing
   * blessed it is not a pass, and it is not a failure either: failing it would
   * turn `verify` red for every project holding a runtime rule, with no action
   * available to its holder that makes it green. So it is neither, and the
   * renderer, the summary count and the exit code all read `status` rather
   * than inferring the state from `ok` and `ran` together (which cannot
   * distinguish it from a rule whose `validate` failed).
   */
  refused?: string;
  /**
   * What the engine said about its own configuration, as opposed to about the
   * rule, one notice per element. Vale reports a misplaced `.vale.ini`
   * assignment this way: it exits zero and finds nothing, so the run looks
   * clean precisely when the rule was never enabled. Carried separately from
   * `errors` because it does not make the result a failure — and surfaced even
   * on a pass, since a pass is the case it exists for.
   */
  notices: string[];
  /** As {@link RuleValidation.acknowledged}. */
  acknowledged: SgTrap[];
  /**
   * Every finding this rule's fixtures produced, tagged with its bucket.
   *
   * ALWAYS PRESENT, empty rather than absent. A rule that produced nothing, a
   * rule whose `validate` failed before its fixtures ran, a refused runtime rule
   * and an ast-grep rule all report `[]`, because a consumer must never have to
   * tell "this rule produced no findings" from "this command does not report
   * findings" — a key that is sometimes absent is one a reader learns to treat
   * as optional, and then reads absence as zero.
   *
   * Both buckets, including on a rule that passed. The `fail` bucket is the
   * evidence that the rendered messages say what their author meant, and it is
   * only ever produced by the runs that passed.
   */
  findings: FixtureFinding[];
  /**
   * Every fixture case's verdict, one entry per case.
   *
   * Empty, never absent, whenever the cases did not run, for `findings`' reason.
   * Built from the outcome each runner judged rather than from `errors`, whose
   * wording a consumer must not have to parse to learn which case failed.
   */
  cases: FixtureCaseResult[];
}

/** What `verify` needs beyond a rule, all of it about the runtime engine. */
export interface VerifyOptions {
  /**
   * Run a runtime rule's fixtures, which executes its `check.ts`.
   *
   * The WHOLE gate for `verify`, and deliberately not `check`'s gate. `check`
   * reconciles because it executes rules as a side effect of scanning a
   * repository: the user asked for a scan, code ran, and the gate is what stops
   * that happening silently. `verify` runs fixtures because the user asked it to
   * — the verb is the consent — so asking a server for permission to run your
   * own fixtures is overreach, and the flag alone decides.
   *
   * That is STRICTLY MORE CONSERVATIVE than gating on reconcile as well:
   * nothing executes here that would not have executed before, and a blessed
   * rule that previously ran without the flag now requires it. Absent, which
   * is the safe default, every runtime rule is refused.
   */
  dangerouslyRunScripts?: boolean;
  /**
   * Called immediately before fixtures actually execute, never otherwise.
   *
   * Lazy so `verify --dangerously-run-scripts` over a tree of `sg` rules does not
   * warn about code it never ran. Deduplication belongs to the caller, which
   * knows how many rules one command run covers.
   */
  onRuntimeWarning?: (message: string) => void;
}

/** The fields of a {@link RuleVerification} that `status` does not decide. */
type VerificationBody = Omit<
  RuleVerification,
  "status" | "ok" | "ran" | "refused"
>;

/** An outcome, with the reason when it is a refusal. */
type VerificationOutcome =
  | { status: "passed" | "failed" | "not-run" }
  | { status: "refused"; reason: string };

/**
 * Build a {@link RuleVerification}, deriving `ok`, `ran` and `refused` from its
 * outcome.
 *
 * The only way this module builds one, so the legacy fields cannot disagree
 * with `status`: `ok: true` with `ran: false`, the false pass that once
 * shipped, has no spelling here.
 */
export function verification(
  outcome: VerificationOutcome,
  body: VerificationBody
): RuleVerification {
  const { status } = outcome;
  return {
    engine: body.engine,
    ruleId: body.ruleId,
    status,
    ok: status === "passed",
    errors: body.errors,
    violations: body.violations,
    ran: status === "passed" || status === "failed",
    ...(outcome.status === "refused" ? { refused: outcome.reason } : {}),
    notices: body.notices,
    acknowledged: body.acknowledged,
    findings: body.findings,
    cases: body.cases,
  };
}

/** Whether the tests ran and passed, as a `passed` or `failed` outcome. */
function judged(passed: boolean): VerificationOutcome {
  return { status: passed ? "passed" : "failed" };
}

const NOT_RUN: VerificationOutcome = { status: "not-run" };

/**
 * ast-grep's validate verdict and the full layer result behind it, from **one**
 * `verifyRule` call.
 *
 * `validate` and `verify` want different halves of the same three-layer run:
 * `validate` reads Layers 1–2, `verify` needs Layer 3 as well. Asking twice —
 * once for the verdict, once for the tests — assembled the config and spawned
 * every case twice for every rule, so `taskless verify` paid two runs per
 * rule to produce one answer. Returning both halves from a single call keeps
 * each caller's view unchanged and runs the layers once.
 */
async function validateSgRule(
  cwd: string,
  ruleId: string,
  options?: { runTests?: boolean }
): Promise<{ validation: RuleValidation; result: VerifyResult }> {
  const result = await verifyRule(cwd, ruleId, options);
  // The ast-grep verifier already layers schema and required fields; only its
  // test layer is `verify`'s business, so it is not part of the verdict here.
  const errors = [...result.schema.errors, ...result.requirements.errors];
  const violations = [
    ...(result.schema.violations ?? []),
    ...(result.requirements.violations ?? []),
  ];
  return {
    validation: {
      engine: "sg",
      ruleId,
      ok: errors.length === 0,
      errors,
      violations,
      notices: result.schema.notices,
      acknowledged: result.schema.acknowledged,
    },
    result,
  };
}

/**
 * Check that a rule has the components its engine requires.
 *
 * Deliberately does **not** require tests. An agent part-way through authoring
 * has a rule and no fixtures yet, and needs to know the rule itself is valid
 * before it can write a meaningful test for it — which is the whole reason
 * `validate` and `verify` are separate commands.
 */
export async function validateOneRule(
  cwd: string,
  rule: ResolvedRule
): Promise<RuleValidation> {
  return withIdCollision(
    cwd,
    rule.ruleId,
    await validateRuleComponents(cwd, rule)
  );
}

/**
 * Fail a verdict whose rule id is held by more than one engine.
 *
 * Applied AFTER the engine's own layers rather than instead of them, so the
 * author still hears everything that is wrong with the rule in front of them.
 * The collision is listed first because it is the only one of the failures
 * that is about the project rather than about the file, and the only one whose
 * remedy is a rename.
 *
 * Not a {@link RULE_CONSTRAINTS} entry, deliberately. Every constraint is
 * declared for one `engine` and published per engine in the conformance
 * corpus, because a constraint answers "what does this CLI require of a rule
 * for THIS engine beyond what the engine itself requires". This requires
 * nothing of the rule: the file is valid, and what is wrong is that a sibling
 * tree holds the same directory name. Giving it an engine would mean either
 * inventing an engine-agnostic constraint kind for a single entry, or filing
 * three near-identical ones and telling a generator that ast-grep has a house
 * rule about Vale.
 */
async function withIdCollision(
  cwd: string,
  ruleId: string,
  validation: RuleValidation
): Promise<RuleValidation> {
  const collision = await findRuleIdCollision(cwd, ruleId);
  if (collision === undefined) return validation;
  return {
    ...validation,
    ok: false,
    errors: [
      `${describeRuleIdCollision(cwd, collision)} Rename one of them.`,
      ...validation.errors,
    ],
  };
}

/** {@link validateOneRule} minus the cross-engine uniqueness check. */
async function validateRuleComponents(
  cwd: string,
  { engine, ruleId }: ResolvedRule
): Promise<RuleValidation> {
  const errors: string[] = [];

  if (engine === "sg") {
    // Layers 1–2 only: running the cases here would spawn ast-grep for a
    // caller that never looks at the result.
    const { validation } = await validateSgRule(cwd, ruleId, {
      runTests: false,
    });
    return validation;
  }

  if (engine === "vale") {
    // What is true but not invalid, from the style file and the config alike,
    // rides on `notice`. Both schema layers speak in that register: the style
    // layer about a `raw` list Vale will join into one pattern, the config
    // layer about a repeated key or a `[*]` matcher.
    const advisories: string[] = [];
    const stylePath = ruleFilePath(cwd, engine, ruleId);
    try {
      const source = await readFile(stylePath, "utf8");
      const style: unknown = parse(source);
      // Layer 1 for `vale`, the counterpart of the ast-grep schema layer:
      // `extends`, `message`, `level`, the `scope` grammar, and the per-check
      // field tables, all measured against the pinned binary. It runs here,
      // before Vale is ever invoked, because two of the three defects it
      // catches are not local — Vale reads one assembled config per run, so an
      // unknown `extends` or a foreign field takes down every other Vale
      // rule's findings rather than just this one's.
      const schema = validateValeRule(ruleId, style);
      errors.push(...schema.errors);
      advisories.push(
        ...schema.advisories,
        // Vale's `description` is the finding's note, as `note` is ast-grep's.
        ...findDroppedText(source, ["message", "description"])
      );

      if (typeof style === "object" && style !== null) {
        const record = style as Record<string, unknown>;
        // `consistency` is the one extension point that compiles the rule's
        // own name into the pattern: Vale emits `(?P<<id>N>…)` named capture
        // groups, and Go RE2 requires a group name to be word characters
        // only. Measured against Vale 3.17.1, a hyphenated id fails the file
        // with `E201 … invalid group name`, and because Vale takes one config
        // for the whole run that failure takes **every** Vale rule in the
        // project down with it. Caught here so the author hears it while
        // writing one rule rather than as a project-wide engine outage. Every
        // other extension point is measured fine with a hyphen.
        if (record.extends === "consistency" && !/^\w+$/.test(ruleId)) {
          errors.push(
            `${ruleId} extends consistency, so its id becomes a regex group name and must be word characters only. Rename it without '-' (Vale would fail the whole run with E201).`
          );
        }
      }
    } catch {
      errors.push(`Style file not found or unreadable: ${stylePath}`);
    }

    // The rule's own config, against the config schema. A Vale rule with no
    // config declares no scope, so it is enabled nowhere — it would validate,
    // run, and report nothing. That is the silent disable this engine's design
    // exists to prevent, so a missing file is an error, and so is a config
    // Vale would accept and read as something other than what its author
    // wrote: a rule assignment above the first matcher, a matcher with no
    // breadcrumb, a key naming another rule. Each rejection is attributed to
    // its `vale-config-*` constraint.
    const violations: RuleViolation[] = [];
    const configPath = ruleConfigPath(cwd, engine, ruleId);
    if (configPath !== undefined) {
      let config: string | undefined;
      try {
        config = await readFile(configPath, "utf8");
      } catch {
        errors.push(
          `${ruleId} has no .vale.ini, so nothing scopes it and it will never run.`
        );
      }
      if (config !== undefined) {
        const verdict = validateValeRuleConfig(ruleId, config);
        for (const rejection of verdict.rejections) {
          violate(
            { errors, violations },
            rejection.constraintId,
            rejection.message
          );
        }
        advisories.push(...verdict.advisories);
      }
    }

    // The rules tree is every Vale rule's StylesPath, so a grammar directory
    // in it changes how every one of them reads source code. Reported against
    // each rule, by the same check assembly refuses `check` on.
    const grammars = await valeTreeGrammarsViolation(cwd);
    if (grammars !== undefined) {
      violate({ errors, violations }, grammars.constraintId, grammars.message);
    }

    // `violations` is empty, never absent, when nothing failed: a consumer
    // must be able to tell "no constraint was broken" from "this CLI does not
    // report violations".
    return {
      engine,
      ruleId,
      ok: errors.length === 0,
      errors,
      violations,
      notices: collectNotices(advisories),
      acknowledged: [],
    };
  }

  // runtime
  const checkFile = ruleFilePath(cwd, engine, ruleId);
  try {
    await readFile(checkFile, "utf8");
  } catch {
    errors.push(`Missing check.ts at ${checkFile}`);
  }
  // `check.ts` is the only executable surface and the only signed artifact, so
  // a second module beside it is code reachable from a blessed entry point
  // without being blessed itself. The generator commits to emitting one; this
  // is what makes that a property of our side rather than a promise held on
  // the other side of a wire.
  const strays = await strayModules(ruleDirectory(cwd, engine, ruleId));
  if (strays.length > 0) {
    errors.push(
      `${ruleId} contains ${strays.join(", ")} beside check.ts. A runtime rule has exactly one executable file, because only check.ts is signed — anything else it imports would run unverified. The rule is skipped.`
    );
  }

  const captures = ruleCapturesDirectory(cwd, engine, ruleId);
  if (captures !== undefined) {
    const assessed = await assessCaptureDirectory(captures);
    if (assessed.length === 0) {
      errors.push(
        `${ruleId} has no capture rules in captures/, so check.ts would never be invoked.`
      );
    }

    // Discovery refuses a capture it cannot run, which means the capture
    // simply is not there at scan time. On its own that reads as a rule that
    // found nothing — the failure this engine's design exists to prevent — so
    // the reason is named here, while the author is looking at one rule rather
    // than at an empty report.
    //
    // The SAME enumeration and the SAME assessor discovery uses, so "validate
    // says it is fine" and "the run silently skipped it" cannot come apart —
    // neither about which files are candidates, nor about what each one is.
    for (const { fileName, assessment } of assessed) {
      if (!assessment.ok) {
        errors.push(
          `${ruleId}/captures/${fileName} ${assessment.reason}. The capture is skipped, so the rule would run against less than it was written for.`
        );
      }
    }
  }
  return {
    engine,
    ruleId,
    ok: errors.length === 0,
    errors,
    violations: [],
    notices: [],
    acknowledged: [],
  };
}

/**
 * Run a rule's tests, after validating it.
 *
 * `validate` runs first and stops on failure. Ordering is the point: when a rule
 * is both malformed and under-fixtured, the fixture complaint is the less
 * useful of the two errors and is the one that surfaces first if the checks run
 * the other way round — so the author is told their fixtures are incomplete
 * while the reason the rule could never have run goes unmentioned.
 */
export async function verifyOneRule(
  cwd: string,
  rule: ResolvedRule,
  options: VerifyOptions = {}
): Promise<RuleVerification> {
  const { engine, ruleId } = rule;

  if (engine === "sg") {
    // One call covers both halves. The verdict is still consulted first and
    // still short-circuits, so the ordering above is unchanged — the tests
    // simply already ran alongside the layers that decide it.
    const { validation: verdict, result } = await validateSgRule(cwd, ruleId);
    // `verify` runs `validate` first, and the uniqueness check is part of `validate`.
    // Reached through the same helper rather than by a second `validateSgRule`
    // call, which would run every case twice for one answer.
    const validation = await withIdCollision(cwd, ruleId, verdict);
    if (!validation.ok) {
      return verification(NOT_RUN, { ...validation, findings: [], cases: [] });
    }
    // A rule that populated only one bucket has proved only half of what a
    // rule claims, and the CLI says so: coverage is counted over case
    // directories, never read from an engine's summary.
    const shortfall = describeCoverageShortfall(ruleId, result.tests.fixtures);
    return verification(judged(result.tests.valid), {
      engine,
      ruleId,
      errors: [
        ...(shortfall === undefined ? [] : [shortfall]),
        ...result.tests.errors,
      ],
      violations: [],
      // The cases now carry paths, so a `fail/` case shows the rule's globs
      // reach the fixture. Whether they reach any file in the PROJECT is a
      // separate question, asked here on a rule that validated, and only ever
      // as a notice; see `sg-scope.ts`.
      notices: collectNotices([
        ...validation.notices,
        await describeEmptySgScope(cwd, ruleId),
      ]),
      acknowledged: validation.acknowledged,
      // The findings that decided the verdict, as the scan reported them:
      // rendered messages, and `file` naming the fixture in its case.
      findings: result.tests.findings,
      cases: result.tests.cases,
    });
  }

  const validation = await validateOneRule(cwd, rule);
  if (!validation.ok) {
    return verification(NOT_RUN, { ...validation, findings: [], cases: [] });
  }

  if (engine === "vale") {
    const result = await verifyValeRule(cwd, ruleId);
    if ("outcome" in result) {
      return verification(NOT_RUN, {
        engine,
        ruleId,
        errors: [result.outcome.message],
        violations: [],
        notices: validation.notices,
        acknowledged: [],
        findings: [],
        cases: [],
      });
    }
    const errors: string[] = [];
    const shortfall = describeCoverageShortfall(ruleId, result.fixtures);
    if (shortfall !== undefined) errors.push(shortfall);
    errors.push(...result.errors);
    return verification(judged(result.passed), {
      engine,
      ruleId,
      errors,
      violations: [],
      // What `validate` said about the rule, then what running it added, as the
      // `sg` branch above reports them.
      notices: collectNotices([...validation.notices, ...result.notices]),
      acknowledged: [],
      findings: result.findings,
      cases: result.cases,
    });
  }

  // Runtime rules execute code, so `verify` runs their fixtures only behind
  // `--dangerously-run-scripts`. It does NOT reconcile, and that is the whole
  // difference from `check`.
  //
  // `check` asks the server because it executes rules as a SIDE EFFECT of
  // scanning a repository — nobody asked for code to run, so a gate has to
  // stand between the scan and the execution. `verify` runs fixtures because the
  // user typed `verify`, and the verb is the consent; asking a server for
  // permission to run your own fixtures is overreach.
  //
  // The only party a reconcile here would ever admit is someone testing an
  // already-blessed delivered rule, whose fixtures the service verified before
  // it delivered anything. A locally authored rule has no signature and never
  // will, because blessing is recording and nothing recorded it — so for the
  // audience that actually runs `verify` on a runtime rule, a reconcile is pure
  // cost paid for an answer that is always "no".
  //
  // Dropping it is strictly more conservative: nothing runs that would not have
  // run before, and the blessed case that used to run without the flag now
  // needs it. It also removes the `--local` question rather than answering
  // it, since with no network there is nothing to suppress.
  if (options.dangerouslyRunScripts !== true) {
    // Neither a pass nor a failure (D2), and the message has to say what would
    // change it. The flag is the only route for anyone, so naming it here is
    // the difference between a dead end and an instruction.
    const reason =
      `fixtures did not run: running them executes the rule's check.ts. ` +
      `Pass --dangerously-run-scripts to run them.`;
    return verification(
      { status: "refused", reason },
      {
        engine,
        ruleId,
        errors: [reason],
        violations: [],
        findings: [],
        cases: [],
        notices: [],
        acknowledged: [],
      }
    );
  }

  // Discovery, not a plan: the bytes are the working tree's, which is the point
  // of testing a rule you are authoring. `discoverRuntimeRules` is the same
  // enumeration `check` plans over, so a rule it refuses — no loadable capture,
  // or an unsigned module beside `check.ts` — is refused here identically
  // rather than by a second opinion. `validate` has already run and named the
  // real defect; this reports that nothing was run, not a verdict on the rule.
  const discovered = await discoverRuntimeRules(cwd);
  const runtimeRule = discovered.find((candidate) => candidate.name === ruleId);
  if (runtimeRule === undefined) {
    const reason =
      `fixtures did not run: it was not discovered as a runnable runtime ` +
      `rule (no capture rules under captures/).`;
    return verification(
      { status: "refused", reason },
      {
        engine,
        ruleId,
        errors: [reason],
        violations: [],
        findings: [],
        cases: [],
        notices: [],
        acknowledged: [],
      }
    );
  }

  let fixtures;
  try {
    fixtures = await readRuntimeFixtures(cwd, ruleId);
  } catch (error) {
    // A bucket that could not be read, or an entry that is not a directory.
    // Both are failures of the fixtures rather than refusals of the run, so
    // they fail: the alternative is a bucket reading as empty, which makes a
    // two-sided rule look one-sided and a one-sided rule look complete.
    return verification(NOT_RUN, {
      engine,
      ruleId,
      errors: [error instanceof Error ? error.message : String(error)],
      violations: [],
      notices: [],
      acknowledged: [],
      findings: [],
      cases: [],
    });
  }

  // Warned at the last possible moment: everything above can still decline to
  // run anything, and a warning about code that never executed is noise.
  options.onRuntimeWarning?.(RUN_SCRIPTS_WARNING);

  const report = await runRuntimeFixtures(cwd, runtimeRule, fixtures);
  return verification(judged(report.passed), {
    engine,
    ruleId,
    errors: describeFixtureReport(ruleId, report),
    violations: [],
    notices: [],
    acknowledged: [],
    findings: report.findings,
    cases: report.cases,
  });
}
