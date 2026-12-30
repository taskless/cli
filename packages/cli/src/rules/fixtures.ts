import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, posix, relative, sep } from "node:path";

import { ruleDirectory, ruleTestsDirectory } from "./engines";
import { isMissingDirectory } from "./errno";
import { LEGACY_RULE_TESTS_DIRECTORY, type EngineName } from "./layout";
import type { CheckResult } from "../types/check";

/**
 * A rule's fixtures, read and judged the same way for every engine.
 *
 * Every rule keeps its fixtures at `tests/pass/<case>/` and
 * `tests/fail/<case>/`. A case is a directory, and the engine's own check is
 * run with it as the root: a `fail/` case passes on at least one finding for
 * the rule, a `pass/` case on none. Nothing about position, message or count
 * is asserted.
 *
 * This replaced three readers that each rejected a different layout (Vale
 * refused a nested directory, runtime a loose file, and ast-grep read its own
 * `valid:`/`invalid:` YAML), judged by three mechanisms of which only
 * runtime's was the one `check` runs. A rule whose scope matched no real file
 * passed its fixtures and reported nothing in `check`.
 */

/**
 * The two buckets a fixture lives in.
 *
 * Part of what `verify` REPORTS, not only of how fixtures are read: a consumer
 * reading `findings[].bucket` reads this vocabulary.
 */
export type FixtureBucket = "pass" | "fail";

/**
 * One finding a fixture produced, with the bucket that produced it.
 *
 * {@link CheckResult} verbatim, which is deliberate: it is already the shape
 * `check --json` prints, so a finding means the same thing whichever command
 * surfaced it. `bucket` is the only addition, and it is the half a
 * `CheckResult` cannot carry: a finding does not know whether the document it
 * came from was supposed to be clean.
 */
export interface FixtureFinding extends CheckResult {
  bucket: FixtureBucket;
}

/**
 * One fixture case: a DIRECTORY, whose path is the root the engine is run over.
 */
export interface FixtureCase {
  bucket: FixtureBucket;
  /** The case directory's own name, which is the case's description. */
  name: string;
  /** Absolute path, and the root the check will be given. */
  root: string;
}

/**
 * Which buckets a rule actually populated.
 *
 * Four states rather than a boolean, because a caller wants to say different
 * things about them: `"none"` is an unwritten rule, while a `-only` is a
 * half-written one, which is the more misleading of the two. A rule with only
 * failing cases has shown it fires and not that it stays quiet; a rule with
 * only passing ones has shown the opposite. Only `"both"` can reach a pass.
 */
export type FixtureCoverage = "both" | "pass-only" | "fail-only" | "none";

/** Classify a rule's buckets by how many cases each held. */
export function classifyCoverage(
  passCount: number,
  failCount: number
): FixtureCoverage {
  if (passCount > 0 && failCount > 0) return "both";
  if (passCount > 0) return "pass-only";
  if (failCount > 0) return "fail-only";
  return "none";
}

/**
 * What `verify` says about coverage that is not `"both"`, or nothing when it is.
 */
export function describeCoverageShortfall(
  ruleId: string,
  coverage: FixtureCoverage
): string | undefined {
  if (coverage === "both") return undefined;
  return coverage === "none"
    ? `${ruleId} has no fixtures, so nothing shows it fires or stays quiet.`
    : `${ruleId} has only ${coverage.replace("-only", "")}/ fixtures — half a claim.`;
}

/**
 * Directory entries, with a directory that is not there reading as an empty one.
 *
 * The single place that decides which `readdir` failures are absence and which
 * are problems. Buckets are read independently, and this discrimination is why
 * that is safe: swallowing an `EACCES` on `pass/` would yield `[]` while
 * `fail/` still had cases, so the rule would not look one-sided and could
 * report a pass having never checked the pass side at all. A permissions
 * problem must not read as "no pass fixtures were written".
 */
export async function bucketEntries(directory: string): Promise<Dirent[]> {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isMissingDirectory(error)) return [];
    throw error;
  }
}

/**
 * Entries no author wrote as a fixture: operating-system metadata, and the
 * `.gitkeep` that keeps an empty directory in git. Skipped wherever fixtures
 * are read. Refusing a `.DS_Store` beside `pass/` would fail a rule over a
 * file Finder wrote.
 */
const NOT_FIXTURES: ReadonlySet<string> = new Set([
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  ".gitkeep",
]);

/** Directory entries that are fixtures, see {@link NOT_FIXTURES}. */
async function fixtureEntries(directory: string): Promise<Dirent[]> {
  const entries = await bucketEntries(directory);
  return entries.filter((entry) => !NOT_FIXTURES.has(entry.name));
}

/**
 * Whether a case directory holds at least one file, at any depth.
 *
 * An empty case tests nothing: a `pass/` case with no file passes on no
 * evidence, and git does not keep an empty directory, so the case would
 * vanish from every clone.
 */
async function caseHoldsAFile(root: string): Promise<boolean> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries.some(
    (entry) => !entry.isDirectory() && !NOT_FIXTURES.has(entry.name)
  );
}

/**
 * The cases in one bucket, one level deep.
 *
 * Every entry must be a directory, and a loose file is an error naming its own
 * path rather than an entry quietly skipped. The engine is handed a root and
 * walks whatever is beneath it, so a file has no root to be: ignoring it would
 * leave an author with a fixture they wrote, that never ran, and that nothing
 * mentioned.
 */
async function bucketCases(
  testsDirectory: string,
  bucket: FixtureBucket
): Promise<FixtureCase[]> {
  const directory = join(testsDirectory, bucket);
  const entries = await fixtureEntries(directory);

  const loose = entries.find((entry) => !entry.isDirectory());
  if (loose !== undefined) {
    throw new Error(
      `A fixture case is a directory: ${join(directory, loose.name)} is not ` +
        `one. Each case is run with its directory as the root, so a bare file ` +
        `in ${bucket}/ has no root to be and would never run. Move it into ` +
        `${bucket}/<case>/, naming the case for what it shows.`
    );
  }

  const cases = entries
    .map((entry) => ({
      bucket,
      name: entry.name,
      root: join(directory, entry.name),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  for (const fixture of cases) {
    if (!(await caseHoldsAFile(fixture.root))) {
      throw new Error(
        `A fixture case holds at least one file: ${fixture.root} holds none. ` +
          `An empty case tests nothing, and git does not keep an empty ` +
          `directory. Add the file the case is about, or remove the case.`
      );
    }
  }
  return cases;
}

/** Every fixture case a rule holds, with what the buckets cover. */
export interface RuleFixtures {
  cases: FixtureCase[];
  coverage: FixtureCoverage;
}

/**
 * Read a rule's fixture cases from `tests/pass/` and `tests/fail/`.
 *
 * An entry directly under `tests/` other than the two buckets is refused,
 * naming it. The case it most often is: an ast-grep test YAML left behind,
 * which would otherwise sit beside the cases and never run. A legacy
 * `.tests/` beside the rule is refused for the same reason: it holds what
 * migration 12 could not convert, and nothing else would ever mention it.
 *
 * Reads the buckets independently rather than walking `tests/` once, so an
 * unreadable bucket surfaces as itself instead of as an absence.
 */
export async function readRuleFixtures(
  cwd: string,
  engine: EngineName,
  ruleId: string
): Promise<RuleFixtures> {
  const testsDirectory = ruleTestsDirectory(cwd, engine, ruleId);

  const legacy = join(
    ruleDirectory(cwd, engine, ruleId),
    LEGACY_RULE_TESTS_DIRECTORY
  );
  const leftover = await fixtureEntries(legacy);
  if (leftover.length > 0) {
    throw new Error(
      `${legacy} still holds fixtures in the old layout, which nothing runs. ` +
        `Migration 12 leaves there what it could not convert. Move each into ` +
        `tests/pass/<case>/ or tests/fail/<case>/, then delete the directory.`
    );
  }

  const entries = await fixtureEntries(testsDirectory);
  const stray = entries.find(
    (entry) => entry.name !== "pass" && entry.name !== "fail"
  );
  if (stray !== undefined) {
    throw new Error(
      `${join(testsDirectory, stray.name)} is not a fixture bucket. A rule's ` +
        `tests/ holds only pass/ and fail/, each with one directory per case, ` +
        `so anything else beside them would never run.`
    );
  }

  const [pass, fail] = await Promise.all([
    bucketCases(testsDirectory, "pass"),
    bucketCases(testsDirectory, "fail"),
  ]);

  return {
    cases: [...fail, ...pass],
    coverage: classifyCoverage(pass.length, fail.length),
  };
}

/** A path relative to `cwd`, with `/` separators on every platform. */
export function projectRelative(cwd: string, absolute: string): string {
  return relative(cwd, absolute).split(sep).join(posix.sep);
}

/**
 * How one case came out, for the two engines whose check is a scan
 * (`sg` and `vale`).
 *
 * `quiet` is set only on a `fail/` case that produced no finding, and says
 * which of the two causes it was: the rule's scope excluded every file in the
 * case (`"scope-excluded"`, decided by running the case again without scope),
 * or the rule did not match (`"no-match"`). The verdict is the same either way.
 * Only the message differs, and that difference is what tells an author
 * whether to edit the fixture's path or the pattern.
 *
 * `unread` is set on a case, of either bucket, whose files the rule never
 * read, and fails it whatever it found. A case the engine never read proves
 * nothing: a `pass/` case would pass on no evidence and a `fail/` one would
 * blame the pattern. `"scope-excluded"` means the scope admitted no file in
 * the case (the rule reads one with the scope removed); `"not-walked"` means
 * the walk itself reached none, because the project's ignore files cover
 * them, they are empty, or no file is in a language or format the engine
 * reads. Detected from the engine itself (ast-grep's `--inspect`, a Vale
 * probe rule under the same matchers), not from a glob reimplementation, so
 * a glob dialect difference cannot hide it.
 */
export interface CaseOutcome {
  fixture: FixtureCase;
  findings: FixtureFinding[];
  quiet?: "scope-excluded" | "no-match";
  unread?: "scope-excluded" | "not-walked";
}

/**
 * Which files of a case the rule reads, and which only its scope keeps it from
 * reading. Case-relative, and answered by the engine for the reason
 * {@link CaseOutcome.unread} gives. A file the engine would not read either way
 * (another language, a gitignored path) is in neither list.
 */
export interface CaseReach {
  read: string[];
  excluded: string[];
}

/** Build a {@link CaseReach} from what was read with and without the scope. */
export function caseReach(
  scoped: readonly string[],
  unscoped: readonly string[]
): CaseReach {
  const read = scoped.map((file) => posix.normalize(file));
  return {
    read,
    excluded: unscoped
      .map((file) => posix.normalize(file))
      .filter((file) => !read.includes(file)),
  };
}

/** Whether a case came out the way its bucket asserts. */
export function casePassed(outcome: CaseOutcome): boolean {
  if (outcome.unread !== undefined) return false;
  return outcome.fixture.bucket === "fail"
    ? outcome.findings.length > 0
    : outcome.findings.length === 0;
}

/**
 * Why one case did not come out as its bucket asserts, or `undefined` when it
 * did.
 *
 * `scope` names what was in effect, in the rule's own terms (the `files:`
 * globs, or the Vale matchers), so a "scope excluded" message points at the
 * exact text an author would edit.
 *
 * The single source of a case's failure wording: `errors` and `cases[].message`
 * are both built from it, so the two can never describe one case differently.
 */
export function describeCaseFailure(
  cwd: string,
  outcome: CaseOutcome,
  scope: string | undefined
): string | undefined {
  if (casePassed(outcome)) return undefined;
  const path = projectRelative(cwd, outcome.fixture.root);
  if (outcome.unread === "scope-excluded") {
    const message =
      `${outcome.fixture.bucket} case was never read, because the rule's ` +
      `scope excluded every file in it: ${path}/. No file sits at a path ` +
      `admitted by ${scope ?? "the scope"}. Move the fixture to such a path.`;
    // A pass case made only of excluded files is usually an attempt to show
    // that the exclusion works. The never-read check is per case, so one clean
    // file the scope admits makes the case read, and the excluded file beside
    // it then shows the rule stays quiet on it.
    return outcome.fixture.bucket === "pass"
      ? `${message} To show the scope excludes a file, keep that file in ` +
          `this case and add beside it a clean file at a path the scope ` +
          `admits: the case is then read, and passes when the rule stays ` +
          `quiet on both.`
      : message;
  }
  if (outcome.unread === "not-walked") {
    return (
      `${outcome.fixture.bucket} case was never read: ${path}/. The engine ` +
      `walked no file in it, even with the scope removed: the project's ` +
      `.gitignore or .ignore covers them, they are empty, or none is in a ` +
      `language or format the engine reads. Rename the path or the file.`
    );
  }
  if (outcome.fixture.bucket === "pass") {
    return `pass case wrongly fired: ${path}/`;
  }
  if (outcome.quiet === "scope-excluded") {
    return (
      `fail case did not fire because the rule's scope excluded it: ${path}/. ` +
      `It fires with the scope removed, so the pattern matches, and no ` +
      `file in the case sits at a path admitted by ${scope ?? "the scope"}. ` +
      `Move the fixture to such a path, or widen the scope.`
    );
  }
  return `fail case did not fire: ${path}/ (the rule did not match it)`;
}

/** One error line per case that did not come out as its bucket asserts. */
export function describeCaseFailures(
  cwd: string,
  outcomes: readonly CaseOutcome[],
  scope: string | undefined
): string[] {
  return outcomes.flatMap((outcome) => {
    const message = describeCaseFailure(cwd, outcome, scope);
    return message === undefined ? [] : [message];
  });
}

/** One file of a fixture case, as `verify --json` reports it. */
export interface FixtureCaseFile {
  /** Project-relative, `/`-separated: the same spelling as `findings[].file`. */
  path: string;
  content: string;
}

/**
 * One fixture case's verdict, as `verify --json` reports it under `cases`.
 *
 * Structured so a consumer never has to recover a case from `errors`, whose
 * wording is free to change. Built from the outcome each runner already
 * judged, never from the error text.
 */
export interface FixtureCaseResult {
  /** `<bucket>/<case>`, the case's path under `tests/`, e.g. `fail/cast`. */
  name: string;
  /** The bucket's assertion: `fail` should make the rule fire, `pass` should not. */
  expected: FixtureBucket;
  /** Whether the case came out as its bucket asserts. */
  ok: boolean;
  /** Why it did not, when `ok` is false: the same line `errors` carries. */
  message?: string;
  /** The case's files, on a failing case only. See {@link readCaseFiles}. */
  files?: FixtureCaseFile[];
}

/** Larger than any fixture worth reading in a report; such a file is left out. */
const CASE_FILE_LIMIT_BYTES = 64 * 1024;

/**
 * Strict, so bytes that are not UTF-8 throw instead of decoding to U+FFFD, and
 * BOM-preserving, so a file that decodes comes back exactly as it is on disk.
 */
const CASE_FILE_DECODER = new TextDecoder("utf-8", {
  fatal: true,
  ignoreBOM: true,
});

/**
 * A case's files, for a report reader who wants to see what failed.
 *
 * Text only and bounded: a file over {@link CASE_FILE_LIMIT_BYTES}, holding
 * a NUL byte, or not valid UTF-8 is left out rather than truncated or decoded
 * with replacement characters, since either misrepresents the case it came
 * from. Operating-system metadata is skipped
 * for the reason {@link NOT_FIXTURES} gives. Never rejects: the files are
 * context for a verdict already reached, so a file that cannot be read is
 * left out rather than turning a report into a failure.
 */
export async function readCaseFiles(
  cwd: string,
  root: string
): Promise<FixtureCaseFile[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(root, { recursive: true, withFileTypes: true });
  } catch {
    return [];
  }
  const files: FixtureCaseFile[] = [];
  for (const entry of entries) {
    if (entry.isDirectory() || NOT_FIXTURES.has(entry.name)) continue;
    const absolute = join(entry.parentPath, entry.name);
    try {
      const { size } = await stat(absolute);
      if (size > CASE_FILE_LIMIT_BYTES) continue;
      const bytes = await readFile(absolute);
      if (bytes.includes(0)) continue;
      const content = CASE_FILE_DECODER.decode(bytes);
      files.push({ path: projectRelative(cwd, absolute), content });
    } catch {
      continue;
    }
  }
  return files.toSorted((a, b) => a.path.localeCompare(b.path));
}

/** A case's verdict, with its files attached when it failed. */
export async function caseResult(
  cwd: string,
  fixture: FixtureCase,
  message: string | undefined
): Promise<FixtureCaseResult> {
  const result: FixtureCaseResult = {
    name: `${fixture.bucket}/${fixture.name}`,
    expected: fixture.bucket,
    ok: message === undefined,
  };
  if (message !== undefined) {
    result.message = message;
    result.files = await readCaseFiles(cwd, fixture.root);
  }
  return result;
}

/** Every case's verdict, for the two engines whose check is a scan. */
export function describeCaseResults(
  cwd: string,
  outcomes: readonly CaseOutcome[],
  scope: string | undefined
): Promise<FixtureCaseResult[]> {
  return Promise.all(
    outcomes.map((outcome) =>
      caseResult(cwd, outcome.fixture, describeCaseFailure(cwd, outcome, scope))
    )
  );
}
