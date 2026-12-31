import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { readFile, realpath, stat } from "node:fs/promises";
import process from "node:process";
import { defineCommand } from "citty";

import { splitByChangedLines } from "../rules/changed-lines";
import { dispatchExitCode, hasValeRules } from "../rules/dispatch";
import { splitRawArguments } from "../util/argv";
import { formatSummaryText, formatText } from "../util/format";
import { listRuleIds, planEngineDispatch } from "../rules/engines";
import { EXCLUDED_DIRECTORIES } from "../rules/scan";
import { getTelemetry } from "../telemetry";
import { outputSchema as checkOutputSchema } from "../schemas/check";
import { makeErrorEnvelope, writeJsonError } from "../types/errors";
import { CLIError } from "../util/cli-error";
import { ensureSchema } from "../filesystem/directory";
import { requireReconciledEngines } from "../rules/engine-gate";
import { discoverRuntimeRules } from "../rules/runtime/discover";
import { resolveRuleSelection, type RuleSelection } from "../rules/rule-filter";
import { scanProject } from "../rules/scan-project";
import { strictFailures } from "../rules/strict";
import type { SuppressedFinding } from "../rules/apply-ignores";
import {
  summarizeFindings,
  summarizeSuppressed,
} from "../rules/summarize-findings";
import { sendRunReport, type CheckRunFacts } from "../rules/run-report";
import type { CheckResult } from "../types/check";
import { isCiEnvironment } from "../util/interactive";
import { parseDiffFiles, type LineRange } from "../util/unified-diff";
import { markNotice } from "../util/notices";
import {
  detectLauncherCommand,
  getCliPrefix,
  processLauncherContext,
} from "../util/package-manager";
import { isLocalMode, localModeFlags } from "../util/local-flag";
import {
  environmentChangesSentence,
  environmentNotice,
  environmentSteps,
  measureEnvironment,
} from "../install/freshness";

async function pathExists(absolutePath: string): Promise<boolean> {
  try {
    await stat(absolutePath);
    return true;
  } catch {
    return false;
  }
}

/** `target` relative to `root`, or undefined when it lies outside `root`. */
function relativeInside(root: string, target: string): string | undefined {
  const relativePath = relative(root, target);
  const escapes =
    relativePath === ".." ||
    relativePath.startsWith(`..${"/"}`) ||
    relativePath.startsWith(`..${"\\"}`) ||
    isAbsolute(relativePath);
  return escapes ? undefined : relativePath;
}

/**
 * `absolutePath` with its nearest existing ancestor directory replaced by that
 * directory's real path.
 *
 * The ancestor rather than the path itself, for two reasons: a missing path
 * (a file deleted in the diff, even its whole directory) still has a real
 * spelling to compare, and a symlink inside the project pointing out of it is
 * judged by where it sits, not by where it leads, exactly as it was before.
 */
async function realParentSpelling(absolutePath: string): Promise<string> {
  let ancestor = dirname(absolutePath);
  const rest = [basename(absolutePath)];
  for (;;) {
    try {
      return join(await realpath(ancestor), ...rest);
    } catch {
      const parent = dirname(ancestor);
      if (parent === ancestor) return absolutePath;
      rest.unshift(basename(ancestor));
      ancestor = parent;
    }
  }
}

interface ClassifiedPaths {
  /** In the project and on disk, relative to cwd so `sg scan` can use them. */
  kept: string[];
  /** In the project and not on disk, as the caller wrote them. */
  missing: string[];
  /** Outside the project, as the caller wrote them. */
  outside: string[];
}

/**
 * Sort each positional path into the three cases `check` answers differently.
 *
 * All three used to collapse into "drop it silently", so a path outside the
 * project, or one that does not exist, produced `success: true` with nothing
 * scanned and nothing said. That is a clean result for a check that did not
 * look, and a caller cannot tell it from a clean codebase (#475).
 *
 * Containment is decided from the path as written, before asking whether it
 * exists, so `/no/such/file.py` is reported as outside rather than as missing.
 * Both sides are compared as written AND through their real paths: on macOS
 * `/tmp` is `/private/tmp`, and `process.cwd()` returns the real spelling, so
 * a path handed over in either spelling must not read as escaping the project
 * while cwd is in the other.
 */
async function classifyPaths(
  cwd: string,
  rawPaths: string[]
): Promise<ClassifiedPaths> {
  const resolvedCwd = resolve(cwd);
  const roots = [resolvedCwd];
  try {
    const realCwd = await realpath(resolvedCwd);
    if (realCwd !== resolvedCwd) roots.push(realCwd);
  } catch {
    // cwd not existing is reported later by whatever reads the project.
  }

  const classified: ClassifiedPaths = { kept: [], missing: [], outside: [] };
  for (const rawPath of rawPaths) {
    const absolutePath = isAbsolute(rawPath)
      ? resolve(rawPath)
      : resolve(resolvedCwd, rawPath);
    const spellings = [absolutePath, await realParentSpelling(absolutePath)];
    const relativePath = roots
      .flatMap((root) =>
        spellings.map((spelling) => relativeInside(root, spelling))
      )
      .find((candidate) => candidate !== undefined);
    if (relativePath === undefined) {
      classified.outside.push(rawPath);
    } else if (await pathExists(absolutePath)) {
      classified.kept.push(relativePath === "" ? "." : relativePath);
    } else {
      classified.missing.push(rawPath);
    }
  }
  return classified;
}

/**
 * The notice for paths that were skipped because they do not exist.
 *
 * Skipped rather than refused: raw `git diff --name-only` output names
 * deleted files, and the CI recipe pipes it straight in, so a missing path is
 * an ordinary input. It is still named, so a mistyped path is visible.
 */
function missingPathsNotice(missing: string[]): string {
  const noun = missing.length === 1 ? "path that does" : "paths that do";
  return `Skipped ${missing.length} ${noun} not exist: ${missing.join(", ")}`;
}

/**
 * Extract positional path arguments from rawArgs. Every flag value is inside
 * its token (`--rule=<id>`), so a token not starting with `-` is a path, and
 * the POSIX `--` end-of-options marker lets a path beginning with `-` be
 * scanned.
 */
function extractPositionalPaths(rawArguments: string[]): string[] {
  return splitRawArguments(rawArguments).positionals;
}

/** Where `check --diff` reads its diff from. */
type DiffSource =
  | { kind: "stdin" }
  | { kind: "file"; path: string }
  | { kind: "invalid"; message: string };

/**
 * The diff `check` was asked to read, or `undefined` when `--diff` was not
 * given. Read through the same scanner as the positionals, so `--diff` after
 * `--` is a path.
 */
function extractDiffSource(rawArguments: string[]): DiffSource | undefined {
  const { flags, values } = splitRawArguments(rawArguments);
  const occurrences = flags.filter(
    (flag) => flag === "--diff" || flag.startsWith("--diff=")
  );
  if (occurrences.length === 0) return undefined;
  if (occurrences.length > 1) {
    return { kind: "invalid", message: "`--diff` was given more than once." };
  }
  const value = values.find((entry) => entry.flag === "--diff")?.value;
  if (value === undefined) return { kind: "stdin" };
  if (value === "") {
    return {
      kind: "invalid",
      message:
        "`--diff=` names no file. Pipe the diff into `check --diff`, or pass `--diff=<file>`.",
    };
  }
  return { kind: "file", path: value };
}

/** All of stdin, as UTF-8. */
async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Whether `path` lies under a directory a diff-scoped check never checks. */
function isExcludedFromDiff(path: string): boolean {
  const segments = path.split(/[/\\]/);
  return segments.some((segment) =>
    (EXCLUDED_DIRECTORIES as readonly string[]).includes(segment)
  );
}

/**
 * The notice for diff paths left out because they lie under `.taskless/` or
 * `.git/`. Named, so a diff that only touched rules reads as "the rules were
 * not checked here" rather than as a clean check of them.
 */
function excludedPathsNotice(excluded: string[]): string {
  const noun = excluded.length === 1 ? "path" : "paths";
  return `Not checked: ${excluded.length} changed ${noun} under .taskless/ or .git/, which \`check --diff\` never checks: ${excluded.join(", ")}`;
}

/**
 * The notice for findings `--changes-only` left out. Counted, so a run with
 * nothing to report cannot read as one whose files are clean.
 */
function leftOutNotice(count: number): string {
  const noun = count === 1 ? "finding that is" : "findings that are";
  return `\`--changes-only\` left out ${count} ${noun} not on a line the diff added or modified. Run \`check\` without it to see everything.`;
}

/**
 * The notice for findings `taskless-ignore` comments removed. Counted on every
 * run, so a clean result says what it is not showing.
 */
function suppressedNotice(count: number): string {
  const noun = count === 1 ? "finding is" : "findings are";
  return `${count} ${noun} ignored by a \`taskless-ignore\` comment. \`check --json\` lists them in \`suppressed\`.`;
}

/** A suppressed finding as `check --json` prints it. */
function suppressedEntry({ finding, reason }: SuppressedFinding) {
  return {
    source: finding.source,
    ruleId: finding.ruleId,
    file: finding.file,
    ...(finding.about === "whole-file"
      ? {}
      : { line: finding.range.start.line + 1 }),
    ...(reason === undefined ? {} : { reason }),
  };
}

/** The suppressed findings `--changes-only` would have reported. */
function onChangedLines(
  cwd: string,
  suppressed: readonly SuppressedFinding[],
  changedLines: ReadonlyMap<string, readonly LineRange[]>
): SuppressedFinding[] {
  const findings = suppressed.map(({ finding }) => finding);
  const reported = new Set(
    splitByChangedLines(cwd, findings, changedLines).reported
  );
  return suppressed.filter(({ finding }) => reported.has(finding));
}

/**
 * Every `--rule` value in argv, in the order given.
 *
 * Read from raw argv rather than from citty's parsed `args` because the flag is
 * REPEATABLE, and a parser that collapses a repeat to a single value turns
 * `--rule=a --rule=b` into a measurement of one rule while the author reads the
 * number as covering two. Scanning stops at `--`, so a path literally named
 * `--rule=x` after the end-of-options marker is a path.
 *
 * Read through `splitRawArguments`, the same scanner {@link extractPositionalPaths}
 * uses, so one pass decides both which tokens are paths and which are rule ids.
 */
export function extractRuleFilters(rawArguments: string[]): string[] {
  return splitRawArguments(rawArguments)
    .values.filter((entry) => entry.flag === "--rule")
    .map((entry) => entry.value)
    .filter((id) => id !== "");
}

/** Parse `--timeout=<seconds>` into milliseconds; invalid/absent → undefined (default). */
function parseTimeoutMs(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return Math.round(seconds * 1000);
}

/**
 * The out-of-date notice for a local run, or `undefined` when there is none to
 * give. Never measured in CI, where nobody acts on it, nor under
 * `NO_UPDATE_NOTIFIER`, the usual opt-out from update notices. Advisory: a
 * failure to measure is no notice, never an error.
 */
async function outOfDateNotice(cwd: string): Promise<string | undefined> {
  if (isCiEnvironment(process.env.CI)) return undefined;
  if ((process.env.NO_UPDATE_NOTIFIER ?? "") !== "") return undefined;
  try {
    const measured = await measureEnvironment({ cwd, ci: process.env.CI });
    const invocation = getCliPrefix();
    return environmentNotice(
      environmentSteps(measured, {
        invocation,
        launcher: detectLauncherCommand(processLauncherContext()) ?? "npx",
      }),
      environmentChangesSentence(measured, invocation)
    );
  } catch {
    return undefined;
  }
}

export const checkCommand = defineCommand({
  meta: {
    name: "check",
    description: "Run Taskless rules against your codebase",
  },
  args: {
    dir: {
      type: "string",
      description: "Working directory",
    },
    json: {
      type: "boolean",
      description: "Output as JSON",
      default: false,
    },
    ...localModeFlags(
      "Run only trusted static rules; skip runtime rules (no reconciliation)"
    ),
    "dangerously-run-scripts": {
      type: "boolean",
      description:
        "Run runtime-rule check.ts without server verification (executes untrusted code)",
      default: false,
    },
    strict: {
      type: "boolean",
      description:
        "Fail when a rule did not run, such as runtime rules skipped while logged out",
      default: false,
    },
    timeout: {
      type: "string",
      description: "Per-runtime-check timeout in seconds (default 10)",
    },
    rule: {
      type: "string",
      description: "Run only the named rule; repeatable (--rule=a --rule=b)",
    },
    diff: {
      type: "boolean",
      description:
        "Check the files a unified diff changes, whole: reads stdin, or --diff=<file>",
      default: false,
    },
    "changes-only": {
      type: "boolean",
      description:
        "With --diff, report only findings on lines the diff added or modified",
      default: false,
    },
    summary: {
      type: "boolean",
      description:
        "Report finding counts per rule instead of every finding; with --json, omits `results`",
      default: false,
    },
    "include-warnings": {
      type: "boolean",
      description:
        "Show findings below error severity in CI, where they are hidden by default",
      default: false,
    },
    "preserve-logs": {
      type: "boolean",
      alias: "l",
      description:
        "Keep this run's directory under .taskless/.run/ (snapshot, configs, and engine logs) instead of removing it",
      default: false,
    },
  },
  async run({ args, rawArgs }) {
    const startedAt = performance.now();
    const cwd = resolve(args.dir ?? process.cwd());
    const telemetry = await getTelemetry(cwd);

    // Warnings/notices are advisory human output; suppress them under --json so
    // the machine output stays the
    // { success, results?, summary, skipped?, failures?, notices? } shape. Engine
    // failures and notices are carried in that envelope instead, since a
    // machine consumer cannot read stderr prose.
    const warn = (message: string) => {
      if (!args.json) console.error(message);
    };

    /**
     * Print one notice, marking EVERY line of it.
     *
     * One marker per notice, and one per line within a notice that spans
     * lines. Both halves matter and both were missing somewhere. A notice can
     * be multi-line prose — Vale's stderr is passed through as written, and a
     * runtime repair notice embeds an `Error.message` it did not author — so
     * marking the first line alone leaves the rest reading as stray output
     * rather than as something the run is telling its author. That is the
     * defect `241e1c4` fixed for `validate`; `check` had it on the dispatched
     * notices, and printed the runtime plan's notices with no marker at all.
     *
     * Every notice `check` prints in text goes through here, so the three
     * sources cannot drift apart again: the `--json` `notices` array mixes
     * them, and text output that marked some and not others made the same
     * message look like two different kinds of thing depending on which list
     * it arrived on.
     */
    const warnNotice = (notice: string) => {
      for (const line of markNotice(notice, "Notice: ")) warn(line);
    };

    // `summary` on every `--json` run, and `results` on every run but one that
    // asked for `--summary`. One place builds both, so the early returns
    // below cannot disagree with a full scan about which keys a run carries.
    const summaryOnly = Boolean(args.summary);
    const findingsFields = (
      results: CheckResult[],
      summary = summarizeFindings(cwd, results)
    ) => ({
      ...(summaryOnly ? {} : { results }),
      summary,
    });

    // Set when a scan actually runs; drives cli_check_completed with counts
    // only (never matched code).
    let scanCounts:
      | {
          errorCount: number;
          warningCount: number;
          findings: number;
          ruleCount: number;
        }
      | undefined;
    // Set alongside `scanCounts`, once the run's exit code is known; drives the
    // organization's run log (see `rules/run-report.ts`).
    let runFacts: Omit<CheckRunFacts, "durationMs"> | undefined;
    /** Refuse the command line: nothing is scanned, exit 1. */
    const refuse = (message: string) => {
      if (args.json) {
        writeJsonError("INVALID_INPUT", message);
      } else {
        console.error(`Error: ${message}`);
      }
      process.exitCode = 1;
    };

    try {
      const namedPaths = extractPositionalPaths(rawArgs);
      const diffSource = extractDiffSource(rawArgs);

      // Paths from a diff, and the notices that say what the diff named but
      // this run will not check. `undefined` when no diff was given.
      let diffScope: { paths: string[]; notices: string[] } | undefined;
      // Set only under `--changes-only`: the lines findings are narrowed to.
      const changesOnly = Boolean(args["changes-only"]);
      let changedLines: ReadonlyMap<string, LineRange[]> | undefined;
      if (changesOnly && diffSource === undefined) {
        refuse(
          "`--changes-only` needs a diff to know which lines changed. Pipe one in (`git diff --staged | taskless check --diff --changes-only`), or pass `--diff=<file>`."
        );
        return;
      }
      if (diffSource !== undefined) {
        if (diffSource.kind === "invalid") {
          refuse(diffSource.message);
          return;
        }
        // Two sources for one list would check what only one of them said.
        if (namedPaths.length > 0) {
          refuse(
            `\`--diff\` cannot be combined with paths (${namedPaths.join(", ")}). A diff's file is passed as \`--diff=<file>\`, with \`=\`.`
          );
          return;
        }
        if (diffSource.kind === "stdin" && process.stdin.isTTY === true) {
          refuse(
            "`--diff` reads a diff from stdin, and stdin is a terminal. Pipe one in (`git diff --staged | taskless check --diff`), or pass `--diff=<file>`."
          );
          return;
        }
        let text: string;
        try {
          text =
            diffSource.kind === "stdin"
              ? await readStdin()
              : // Against the project, as `--from` is elsewhere: with
                // `--dir`, a relative diff file names one in that project.
                await readFile(resolve(cwd, diffSource.path), "utf8");
        } catch (error) {
          refuse(
            `Could not read the diff from ${diffSource.kind === "stdin" ? "stdin" : diffSource.path}: ${error instanceof Error ? error.message : String(error)}`
          );
          return;
        }
        if (text.trim() === "") {
          diffScope = {
            paths: [],
            notices: ["The diff changes no files; nothing was checked."],
          };
        } else {
          const parsed = parseDiffFiles(text);
          // Text with no file header is not "no changes": it is output this
          // command cannot read (an external diff tool, colored output), and
          // reporting it clean would be a green run that checked nothing.
          if (!parsed.recognized) {
            refuse(
              "The input is not a unified diff: it has no `diff --git`, `---` or `+++` file headers. Produce it with `git diff --no-ext-diff --no-color`."
            );
            return;
          }
          if (changesOnly) {
            // Its line numbers are not read, so every finding would be left
            // out and the run would pass having reported nothing.
            if (parsed.combined) {
              refuse(
                "`--changes-only` cannot read a combined diff, the `@@@` format git prints for a merge. Diff two commits instead (`git diff <base>...HEAD`)."
              );
              return;
            }
            changedLines = parsed.addedLines;
          }
          const excluded = parsed.paths.filter((path) =>
            isExcludedFromDiff(path)
          );
          diffScope = {
            paths: parsed.paths.filter((path) => !isExcludedFromDiff(path)),
            notices: excluded.length > 0 ? [excludedPathsNotice(excluded)] : [],
          };
          if (parsed.paths.length === 0) {
            diffScope.notices.push(
              "The diff only deletes files; nothing was checked."
            );
          }
        }
      }

      const positionalPaths = diffScope?.paths ?? namedPaths;
      // A diff is an explicit scope even when it leaves nothing to check:
      // falling back to a whole-project scan would check what nobody asked.
      const hadExplicitPaths =
        diffScope !== undefined || positionalPaths.length > 0;
      const {
        kept: existingPaths,
        missing,
        outside,
      } = await classifyPaths(cwd, positionalPaths);

      // Refused, not skipped. `check` only scans inside the project, and a
      // path outside it is a caller pointing at the wrong place: reporting it
      // clean is the false negative #475 describes.
      if (outside.length > 0) {
        const message = `${outside.length === 1 ? "Path is" : "Paths are"} outside the project (${resolve(cwd)}): ${outside.join(", ")}. \`check\` only scans inside the project; run it from that project, or pass \`--dir\`.`;
        if (args.json) {
          writeJsonError("INVALID_INPUT", message);
        } else {
          console.error(`Error: ${message}`);
        }
        process.exitCode = 1;
        return;
      }

      const pathNotices = [
        ...(diffScope?.notices ?? []),
        ...(missing.length > 0 ? [missingPathsNotice(missing)] : []),
      ];

      // If the user passed paths but none exist (e.g. all-deleted diff),
      // exit cleanly with empty results rather than falling back to a full
      // scan, saying which paths were skipped.
      if (hadExplicitPaths && existingPaths.length === 0) {
        if (args.json) {
          console.log(
            JSON.stringify(
              checkOutputSchema.parse({
                success: true,
                ...findingsFields([]),
                ...(pathNotices.length > 0 ? { notices: pathNotices } : {}),
              })
            )
          );
        } else {
          for (const notice of pathNotices) warnNotice(notice);
        }
        return;
      }
      for (const notice of pathNotices) warnNotice(notice);

      // REFUSES rather than migrates (policy `refuse`). This used to migrate
      // as a precondition, so a command whose entire job is to report
      // rewrote the repository as a side effect: `0005` moves and deletes
      // tracked files, and the change landed in whatever commit came next. In
      // CI it ran on every checkout. An absent scaffold is left absent: `check`
      // creates nothing, and reports a project with no rules as such.
      //
      // It also made a migration unverifiable. Comparing findings before and
      // after is impossible when asking the question performs the change, so
      // a migration that silently dropped a rule could not be caught by the
      // one check that would catch it.
      try {
        await ensureSchema(cwd, "refuse");
        // And the rules must have been reconciled for the engines this CLI
        // bundles; `check` refuses rather than running the rewrites itself.
        await requireReconciledEngines(cwd);
      } catch (error) {
        // Handled here rather than left to the outer handler, which prints
        // prose: `--json` callers branch on the code, and this refusal asks
        // for a different response from a scan that blew up.
        if (error instanceof CLIError) {
          if (args.json) {
            // `ensureSchema` always sets a code, so the fallback is
            // dead either way — which is exactly why the two call sites had
            // drifted to different dead values. One helper, one answer.
            writeJsonError(error.code ?? "INTERNAL_ERROR", error.message);
          } else {
            console.error(`Error: ${error.message}`);
          }
          process.exitCode = 1;
          return;
        }
        throw error;
      }
      // Resolved BEFORE the "no rules configured" gate, so a mistyped id is
      // reported as a mistyped id in every project rather than as "no rules
      // configured" in some of them. The refusal is handled here for the same
      // reason the scaffold refusal above is: it asks the caller to fix the
      // command line, not to read a failed scan.
      const requestedRules = extractRuleFilters(rawArgs);
      let mutableSelection: RuleSelection | undefined;
      if (requestedRules.length > 0) {
        try {
          mutableSelection = await resolveRuleSelection(cwd, requestedRules);
        } catch (error) {
          if (error instanceof CLIError) {
            if (args.json) {
              writeJsonError(error.code ?? "INVALID_INPUT", error.message);
            } else {
              console.error(`Error: ${error.message}`);
            }
            process.exitCode = 1;
            return;
          }
          throw error;
        }
      }

      // Rebound as a const so narrowing survives into the callbacks below: a
      // `let` is re-widened inside a closure, and the filter is read from one.
      const selection = mutableSelection;

      const dispatch = await planEngineDispatch(cwd);

      // Static rules (trusted ast-grep YAML) always run; runtime rules
      // (untrusted check.ts) are gated separately. Vale is discovered below,
      // in the "anything to run?" gate — every known engine now has an
      // executor, so none of them can be assumed to contribute nothing. A
      // directory that is not a known engine is still ignored rather than
      // handed to someone's parser.
      const astGrepRuleIds = await listRuleIds(cwd, "sg");
      // Both halves matter: `executor` alone is read from the static layout
      // table and is therefore always `runtime-harness`, so gating on it only
      // would make this unconditionally true and the presence check decorative.
      const runtimeDispatch = dispatch.find(
        (entry) => entry.engine === "runtime"
      );
      const runtimeEnabled =
        runtimeDispatch?.present === true &&
        runtimeDispatch.executor === "runtime-harness";
      const discoveredRuntimeRules = runtimeEnabled
        ? await discoverRuntimeRules(cwd)
        : [];
      // `--rule` narrows WHAT runs; it does not widen what may run. A runtime
      // rule named here is still subject to the signature gate, so an
      // unauthenticated `check --rule=<runtime-rule>` reports the same skip it
      // would have reported inside a whole-project run.
      const runtimeRules =
        selection === undefined
          ? discoveredRuntimeRules
          : discoveredRuntimeRules.filter((rule) =>
              selection.runtime.includes(rule.name)
            );

      // "No rules configured" has to mean *no engine* has any, not just these
      // two: a project whose only rules live in `.taskless/rules/vale/` would
      // otherwise return here and Vale would never be dispatched, which is a
      // silent skip of the engine the user actually configured. Asked last and
      // short-circuited, so the ordinary project with ast-grep or runtime rules
      // pays nothing and `runEngines` still owns the decision to spawn Vale.
      const noRuleFiles =
        astGrepRuleIds.length === 0 &&
        runtimeRules.length === 0 &&
        !(await hasValeRules(cwd));

      if (noRuleFiles) {
        if (args.json) {
          console.log(
            JSON.stringify(
              checkOutputSchema.parse({
                success: true,
                ...findingsFields([]),
                ...(pathNotices.length > 0 ? { notices: pathNotices } : {}),
              })
            )
          );
        } else {
          console.log(
            `No rules configured. Create one with \`${getCliPrefix()} rule create --from=<file>\`.`
          );
        }
        return;
      }

      // Whether Taskless itself is out of date, measured alongside the scan so
      // a local run (or a git hook) waits on the registry only if the scan
      // finishes first, and never past the lookup's timeout. Started here, after
      // every early return, so a run that scans nothing leaves no request open.
      const environment = outOfDateNotice(cwd);

      const preserve = Boolean(args["preserve-logs"]);
      try {
        const {
          plan,
          dispatched,
          suppressed: allSuppressed,
          runDirectory,
        } = await scanProject(cwd, {
          paths: existingPaths,
          anonymous: isLocalMode(args),
          dangerouslyRunScripts: Boolean(args["dangerously-run-scripts"]),
          ...(selection === undefined ? {} : { selection }),
          runtimeTimeoutMs: parseTimeoutMs(args.timeout),
          preserve,
          onPlan: (plan) => {
            for (const notice of plan.notices) warnNotice(notice);
            for (const failure of plan.failures) warn(`Error: ${failure}`);
            for (const skipped of plan.skipped) {
              warnNotice(
                `runtime rule ${skipped.rule} was not run — ${skipped.reason}.`
              );
            }
          },
        });
        // The whole file was scanned, so rules saw their full context; only
        // what is reported is narrowed. Everything below (the exit code, the
        // summary, the counts) follows `results`.
        const { reported: results, leftOut } =
          changedLines === undefined
            ? { reported: dispatched.results, leftOut: [] }
            : splitByChangedLines(cwd, dispatched.results, changedLines);
        const suppressed =
          changedLines === undefined
            ? allSuppressed
            : onChangedLines(cwd, allSuppressed, changedLines);
        const narrowingNotices = [
          ...(leftOut.length > 0 ? [leftOutNotice(leftOut.length)] : []),
          ...(suppressed.length > 0
            ? [suppressedNotice(suppressed.length)]
            : []),
        ];
        const scanExitCode = dispatchExitCode(results, dispatched.failures);

        for (const notice of [...dispatched.notices, ...narrowingNotices]) {
          warnNotice(notice);
        }
        const outOfDate = await environment;
        if (outOfDate !== undefined) warnNotice(outOfDate);
        const runNotices = [
          ...pathNotices,
          ...plan.notices,
          ...dispatched.notices,
          ...narrowingNotices,
          ...(outOfDate === undefined ? [] : [outOfDate]),
        ];
        const strict = args.strict
          ? strictFailures(
              plan.skipped,
              dispatched.outcomes,
              selection?.runtime
            )
          : [];
        for (const failure of [...dispatched.failures, ...strict]) {
          warn(`Error: ${failure}`);
        }

        let errorCount = 0;
        let warningCount = 0;
        for (const result of results) {
          if (result.severity === "error") errorCount++;
          else if (result.severity === "warning") warningCount++;
        }
        // `ruleCount` is how many rules the scan LOADED, across all three
        // engines. Without it a scan with no findings and a scan with no rules
        // are the same event, which is exactly the pair the metrics need to
        // tell apart. Runtime rules the plan skipped still count: the question
        // is how many rules this workspace has configured, not how many
        // executed on this run.
        //
        // `listRuleIds` swallows its own read errors and returns `[]`, so this
        // cannot turn an unreadable directory into a failed scan. A telemetry
        // count must never be the thing that fails a command.
        const valeRuleIds = await listRuleIds(cwd, "vale");
        scanCounts = {
          errorCount,
          warningCount,
          findings: results.length,
          ruleCount:
            astGrepRuleIds.length +
            valeRuleIds.length +
            // Discovered, not the `--rule` subset: the question this count
            // answers is how many rules the workspace has configured, and the
            // other two terms are unfiltered for the same reason.
            discoveredRuntimeRules.length,
        };

        // Computed by `dispatchExitCode`, as `runEngines` does, over the
        // reported findings: the exit code is a fact about a dispatch, and an engine failure has to fail the check even
        // with no findings.
        //
        // With one exception decided here: a runtime rule the service withheld
        // for the plan fails the run whatever the scan found. Every other skip
        // leaves the exit code alone because the CLI could not ask; this one
        // is the answer to asking, and a green run would say the rule is still
        // protecting the repository when it has stopped running.
        //
        // The plan's failures are the same kind of answer: an edited ast-grep
        // or Vale rule, a rule the service's answer did not account for, or
        // ids that collide across engines. Each is a verified outcome, never a
        // degrade path, and a green run would say the rule is protecting the
        // repository when it did not run.
        //
        // `--strict` adds the skips that are otherwise only reported, for a
        // pipeline that would rather fail than not know.
        const withheldForPlan = (plan.entitlement?.withheld.length ?? 0) > 0;
        const exitCode =
          scanExitCode === 0 &&
          (withheldForPlan || plan.failures.length > 0 || strict.length > 0)
            ? 1
            : scanExitCode;
        const allFailures = [
          ...plan.failures,
          ...dispatched.failures,
          ...strict,
        ];
        // Computed once, on every run, `--summary` and `--json` or not: the
        // printed `summary` and the run report's are the same object.
        const summary = summarizeFindings(cwd, results);

        if (args.json) {
          const output = checkOutputSchema.parse({
            success: exitCode === 0,
            ...findingsFields(results, summary),
            ...(suppressed.length > 0 && !summaryOnly
              ? {
                  suppressed: suppressed.map((entry) => suppressedEntry(entry)),
                }
              : {}),
            ...(plan.skipped.length > 0 ? { skipped: plan.skipped } : {}),
            ...(allFailures.length > 0 ? { failures: allFailures } : {}),
            // BOTH sources. `plan.notices` carries the repair diagnostics —
            // what was restored, what could not be, and why — and they used to
            // reach only `warn()`, which is a no-op under `--json`. So the one
            // channel a CI run reads dropped the entire output of the feature
            // whose whole purpose is explaining a rule that did not run.
            ...(runNotices.length > 0 ? { notices: runNotices } : {}),
            ...(plan.entitlement === undefined
              ? {}
              : { entitlement: plan.entitlement }),
            ...(plan.integrity.length > 0 ? { integrity: plan.integrity } : {}),
            ...(preserve ? { runDirectory } : {}),
          });
          console.log(JSON.stringify(output));
        } else if (summaryOnly) {
          console.log(formatSummaryText(summary, leftOut.length > 0));
          if (preserve) {
            console.error(`Run directory kept: ${runDirectory}`);
          }
        } else {
          // In CI, findings below error are counted rather than printed: they
          // never fail the run, and nobody reads them in a job log. Human
          // output only. `--json` is read by a program, often an agent
          // checking that a rule fires, and a sandbox that sets `CI` would
          // otherwise hand it an empty `results` for a warning rule that
          // matched.
          const hideBelowError =
            isCiEnvironment(process.env.CI) && !args["include-warnings"];
          const shown = hideBelowError
            ? results.filter((result) => result.severity === "error")
            : results;
          const hidden = hideBelowError
            ? results.filter((result) => result.severity !== "error")
            : [];
          console.log(formatText(shown, hidden, leftOut.length > 0));
          if (preserve) {
            console.error(`Run directory kept: ${runDirectory}`);
          }
        }

        if (exitCode !== 0) {
          process.exitCode = exitCode;
        }
        // Set only once the output is written and the exit code is final, so
        // a throw while writing (reported as a failed scan) sends nothing
        // rather than a report that disagrees with what the run printed.
        runFacts = {
          exitCode,
          ruleCount: scanCounts.ruleCount,
          summary,
          suppressed: summarizeSuppressed(suppressed),
          scope: {
            diff: diffSource !== undefined,
            rules: requestedRules.length > 0,
          },
        };
      } catch (error) {
        const message = `Error: ${error instanceof Error ? error.message : String(error)}`;
        // A `CLIError` already carries the code an agent branches on, and
        // flattening every failure to `SCAN_FAILED` threw it away. The scaffold
        // refusal is the case that made this visible: "migrate your project" and
        // "the scan blew up" want different responses and were arriving as the
        // same one.
        const code =
          error instanceof CLIError
            ? (error.code ?? "SCAN_FAILED")
            : "SCAN_FAILED";
        if (args.json) {
          console.log(JSON.stringify(makeErrorEnvelope(code, message)));
        } else {
          console.error(message);
        }
        process.exitCode = 1;
      }
    } finally {
      // Concrete state event: a scan completed; counts only, no matched code.
      if (scanCounts) {
        telemetry.capture("cli_check_completed", scanCounts);
      }
      // The organization's run log. Not telemetry, so the telemetry opt-out
      // does not reach it; `--local` does, since it promises no API call.
      // Sent after the output is written and never awaited past its own short
      // budget; it cannot print, throw, or change the exit code.
      if (runFacts && !isLocalMode(args)) {
        await sendRunReport(cwd, {
          ...runFacts,
          durationMs: performance.now() - startedAt,
        });
      }
    }
  },
});
