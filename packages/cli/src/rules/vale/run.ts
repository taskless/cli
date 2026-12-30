import { execFile, spawn } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { isAbsolute, join, resolve as resolvePath } from "node:path";
import process from "node:process";
import { StringDecoder } from "node:string_decoder";

import type { CheckResult } from "../../types/check";
import { ASSEMBLED_VALE_CONFIG } from "../engines";

import {
  gitIgnoredExclusionGlobs,
  isGitIgnoredPath,
  listGitIgnoredEntries,
} from "../git-ignored";
import { buildPath } from "../scan";
import { isWholeProjectWalk } from "../walk-scope";
import { findValeBinary, valeUnavailableMessage } from "./binary";
import { findValeGrammars } from "./grammars";
import {
  buildValeGlob,
  converterExclusionGlobs,
  escapeGlobLiteral,
  findConverterDependentFiles,
  skippedFilesNotice,
  TASKLESS_DIRECTORY,
} from "./formats";
import {
  asValeConfigError,
  toValeCheckResults,
  type ValeConfigError,
  type ValeOutput,
} from "./map";
import { collectNotices } from "../../util/notices";

/**
 * The Vale config a run reads, relative to the project root.
 *
 * Assembled from every rule's own `.vale.ini` rather than committed — see
 * `rules/assemble.ts`. Vale accepts exactly one `--config`, so per-rule
 * configuration has to reach one file before it can be invoked.
 */
export { ASSEMBLED_VALE_CONFIG } from "../engines";

/**
 * How long a single Vale invocation may run before it is killed.
 *
 * Vale is fast on ordinary corpora; a run that reaches this has found something
 * pathological (a runaway `script` check, a file that never ends). The number
 * is a ceiling on damage, not a performance target.
 */
export const VALE_TIMEOUT_MS = 60_000;

/**
 * What a Vale run produced.
 *
 * Modeled as an outcome rather than "results or exception" because three of the
 * four cases are things the caller reports and keeps going from. Under D6b an
 * unavailable Vale must not abort the other engines, so the orchestration layer
 * needs to tell "Vale found nothing" from "Vale never ran" — a distinction an
 * empty array erases.
 *
 * `blocking` says whether the outcome should fail the check, as opposed to
 * being reported and moved past. It is carried **on the outcome** rather than
 * derived by a helper the caller must remember to call: every engine we add
 * follows the same shape — run a binary, return a self-describing outcome — and
 * severity is a property of what happened, not knowledge the orchestration
 * layer has to hold about each engine. Literal-typed per variant, so a call
 * site that builds an outcome by hand cannot mislabel it.
 *
 * The three non-ok cases are not equivalent, and collapsing them would be wrong
 * in both directions:
 *
 * - `unavailable` is **non-blocking**. The host has no Vale binary, which is an
 *   ordinary state on an unsupported arch and not evidence of anything wrong
 *   with the user's rules. Failing here would make `check` unrunnable on a
 *   machine where ast-grep and runtime rules are perfectly able to report.
 * - `timeout` and `failed` are **blocking**. Vale was present and was asked to
 *   do its job: it hung, crashed, or rejected the configuration. Reporting
 *   those as a skip would let a broken rule file read as "no Vale findings",
 *   which is indistinguishable from a clean run and is exactly how a silently
 *   disabled engine gets shipped.
 *
 * `ok` is non-blocking even when it carries findings: severity decides the exit
 * code there, the same as for every other engine.
 *
 * `ok` also carries `notices`: whatever Vale wrote to stderr while
 * still exiting zero. That combination is not noise. Vale reports a rule
 * assignment placed outside any section as `W101 … is ignoring it` — on stderr,
 * with exit 0 and a well-formed empty result on stdout — so discarding it
 * leaves an author with a rule that validates, runs, and reports nothing.
 * Surfacing it is what makes the section-less scaffold safe: the mistake it
 * invites becomes legible instead of silent.
 */
export type ValeRunOutcome =
  | {
      status: "ok";
      blocking: false;
      results: CheckResult[];
      /**
       * What this run has to say without failing: Vale's stderr on a zero-exit
       * run, and the converter-skip notice, one element each.
       *
       * A list rather than one joined string, because the two are independent —
       * a project can perfectly well have a section-less rule assignment *and*
       * an AsciiDoc file — and every consumer renders one notice per marker.
       * Empty, never absent, so a caller can concatenate without a fallback.
       */
      notices: string[];
    }
  | { status: "unavailable"; blocking: false; message: string }
  | { status: "timeout"; blocking: true; message: string }
  | { status: "failed"; blocking: true; message: string };

/**
 * Split concatenated top-level JSON objects into one string each, or
 * `undefined` when `text` is anything else.
 *
 * Tracks brace depth outside strings, so a `{` or `}` inside an error's
 * `Text` cannot end an object early. Whitespace between objects is allowed;
 * anything else between them means this was not an object stream.
 */
function splitJsonObjects(text: string): string[] | undefined {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (depth === 0) {
      if (char === "{") {
        start = index;
        depth = 1;
      } else if (!/\s/.test(char ?? "")) {
        return undefined;
      }
      continue;
    }
    switch (char) {
      case '"': {
        inString = true;
        break;
      }
      case "{": {
        depth += 1;
        break;
      }
      case "}": {
        depth -= 1;
        if (depth === 0) objects.push(text.slice(start, index + 1));
        break;
      }
    }
  }
  return depth === 0 && objects.length > 0 ? objects : undefined;
}

/**
 * Parse Vale's stderr as the error objects it holds, or `undefined` when any
 * part of it is not that shape.
 *
 * Through 3.24.0 a failed run wrote ONE object and stopped at the first
 * document it could not parse. Since 3.26.0 (upstream b5b8e429) Vale lints
 * every other document, exits 2, and writes one object per document it could
 * not read, back to back. Parsing the stream as one JSON document failed on
 * the second object, which lost every `Path` and with it the narrowing that
 * keeps unparseable files from taking every other file's findings down
 * (taskless/cli#300). Measured on both binaries with two documents whose front
 * matter is invalid YAML.
 *
 * All or nothing: a stream with one object that is not an error is returned
 * as `undefined`, so the caller reports the raw bytes rather than a partial
 * reading of them.
 *
 * Split out from {@link describeValeStderr} so the non-zero-exit branch in
 * {@link spawnVale} can parse `stderr` exactly once and use the result both to
 * build the failure message and to populate `ValeAttempt.configErrors`, which
 * {@link targetFileParseError} reads to decide whether this failure can be
 * narrowed to target files and retried.
 */
function parseValeConfigErrors(stderr: string): ValeConfigError[] | undefined {
  const objects = splitJsonObjects(stderr);
  if (objects === undefined) return undefined;
  const errors: ValeConfigError[] = [];
  for (const object of objects) {
    let error: ValeConfigError | undefined;
    try {
      error = asValeConfigError(JSON.parse(object));
    } catch {
      return undefined;
    }
    if (error === undefined) return undefined;
    errors.push(error);
  }
  return errors;
}

/** A line Vale's `core.Warn` wrote: its code, a space, then the message. */
const VALE_WARNING_LINE = /^W\d{3} /;

/**
 * Vale's stderr, split into the warnings it opens with and what follows.
 *
 * Vale writes each warning as its own `W101 <message>` line as it meets it,
 * and a fatal error as one JSON object after them, so a run can produce both:
 * since 3.24.0 a misspelled level (`<id>.<id> = maybe`) warns and the run then
 * dies on a document it cannot parse. Parsing the whole stream as JSON failed
 * on the warning, which threw away the error's `Path` and with it the
 * narrowing that keeps one unparseable file from taking every other file's
 * findings down (taskless/cli#300).
 *
 * Only the leading run of warning lines is peeled off. Anything after the
 * first line that is not one is returned whole as `rest`, so a JSON object
 * whose `Text` happens to contain such a line is never split.
 */
function splitValeWarnings(stderr: string): {
  warnings: string[];
  rest: string;
} {
  const lines = stderr.split("\n");
  const firstOther = lines.findIndex(
    (line) => !VALE_WARNING_LINE.test(line.trim())
  );
  const count = firstOther === -1 ? lines.length : firstOther;
  return {
    warnings: lines.slice(0, count).map((line) => line.trim()),
    rest: lines.slice(count).join("\n").trim(),
  };
}

/**
 * Vale's stderr, rendered as a sentence instead of a JSON blob.
 *
 * Vale reports its own errors as a one-object JSON document on stderr —
 * `{Line, Path, Text, Code, Span}` with `Text` carrying embedded newlines. Piped
 * straight into a failure message that lands amid a check's findings, it reads
 * as a stack trace: the actionable half (`dita not found`) is four lines
 * into a structure whose other four fields say nothing. Same reasoning as
 * decoding ast-grep's stderr rather than forwarding bytes — the message is the
 * only thing the user has to act on.
 *
 * Takes the already-parsed errors rather than re-parsing `stderr` itself — see
 * {@link parseValeConfigErrors}. Anything that did not parse to that shape is
 * returned untouched. A best-effort decoder that swallows what it cannot read
 * would be worse than none.
 */
function describeValeStderr(
  stderr: string,
  configErrors: readonly ValeConfigError[] | undefined
): string {
  if (configErrors === undefined) return stderr;
  return configErrors
    .map((error) => formatValeConfigError(error, { withPath: true }))
    .join("; ");
}

/**
 * Render a {@link ValeConfigError} as a sentence, shared by the whole-run
 * failure message ({@link describeValeStderr}) and the per-file finding
 * {@link parseErrorResult} builds for one excluded file.
 *
 * `withPath` exists because the two callers already say the file a different
 * way: the whole-run message has nowhere else to put it, so it is appended
 * here; a per-file finding already carries the file on `CheckResult.file`, and
 * repeating it inside `message` would be the same fact twice.
 */
function formatValeConfigError(
  error: ValeConfigError,
  options: { withPath: boolean }
): string {
  const text = error.Text.split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(" ");
  // The code stays in the message, and is prepended only when `Text` does not
  // already open with it. Vale is inconsistent about that — `E100` repeats the
  // code in its text and `E201` does not — and the code is what a user searches
  // for, so losing it while "improving" the message would be a downgrade.
  const code = text.startsWith(error.Code) ? "" : `${error.Code}: `;
  const path =
    !options.withPath || error.Path === undefined || error.Path === ""
      ? ""
      : ` in ${error.Path}`;
  return `${code}${text}${path}`;
}

/**
 * The rule id a per-file parse failure is filed under.
 *
 * Not one of Vale's own checks — no style produced this finding, Vale never
 * finished parsing the file well enough to run one — but `CheckResult.ruleId`
 * has no slot for "no rule ran here, the file itself could not be read".
 * Namespaced so it reads as Vale's own report rather than a style violation,
 * and so a caller filtering by rule id can tell the two apart.
 */
const PARSE_ERROR_RULE_ID = "vale-parse-error";

/**
 * One file Vale could not parse, reported as a finding rather than aborting
 * the whole run.
 *
 * This is the fix for taskless/cli#300. Vale's own config-error payload
 * already names the file and the reason it failed to parse — that is what
 * {@link targetFileParseError} keys off of — so this only has to shape that
 * same information into the scanner-agnostic {@link CheckResult}, the same way
 * {@link toValeCheckResult} shapes an ordinary finding. `severity: "error"`
 * is deliberate: a file that could not be checked at all is not a clean pass,
 * and reporting it as anything softer would let it read as one.
 */
function parseErrorResult(file: string, error: ValeConfigError): CheckResult {
  const line = Math.max(0, (error.Line ?? 1) - 1);
  return {
    source: "vale",
    ruleId: PARSE_ERROR_RULE_ID,
    severity: "error",
    message: `Vale could not check this file: ${formatValeConfigError(error, { withPath: false })}`,
    file,
    range: {
      start: { line, column: 0 },
      end: { line, column: 0 },
    },
    matchedText: "",
    about: "not-checked",
  };
}

/**
 * Whether a Vale config-error names one of THIS RUN's target files — as
 * opposed to a rule file of ours, or a style Vale loaded through
 * `StylesPath`.
 *
 * The two are told apart by nothing more than what Vale's own error already
 * says, so this needs no YAML parser of its own to re-derive the distinction
 * (see the "Verify Build Output In The Build, Not By Parsing It" reasoning in
 * `STYLEGUIDE-CODE.md`, which extends to any generator or tool that has
 * already answered a question a second parser would only re-guess at). Vale
 * itself already parsed the file — that is why it is complaining — and its
 * error object already carries exactly which file and why.
 *
 * `assembleValeConfig` always writes `StylesPath` as an ABSOLUTE path (see
 * `stylesPath` in `verify.ts`, and `valeHeader` in `assemble.ts`), so a
 * problem Vale finds while loading a rule through that path reports an
 * absolute `Path`. A target file, by contrast, is named on Vale's command
 * line exactly as this module passed it — always relative to `cwd`, per
 * `targets` below — so a problem reading a target file reports the relative
 * path we asked Vale to check. Measured against the real binary, and pinned as
 * a vendor contract in `vale-vendor-contract.test.ts`: a bad `level:` in a rule
 * file reports that rule's absolute path on disk; an unquoted colon in a
 * document's front matter reports the relative path this module handed to
 * Vale.
 *
 * `isAbsolute` is therefore the WHOLE discriminator, deliberately with no
 * additional `.taskless/`-prefix carve-out. An earlier version of this
 * function also rejected any relative path starting with `.taskless/`, on the
 * theory that Taskless's own directory could not hold a legitimate target.
 * That reasoning was wrong: `verifyValeRule` (`verify.ts`) points `runVale`
 * explicitly at `.taskless/rules/vale/<ruleId>/rule-tests`, and `check` accepts
 * an explicit path under `.taskless/` and checks it (see
 * `mixed-engine-check.test.ts`, "still checks an explicitly named path inside
 * .taskless"). Neither call passes through the `.taskless/**` glob exclusion
 * below — that exclusion applies ONLY on a whole-project walk. A malformed
 * fixture under `rule-tests/` therefore reports a relative `Path` starting
 * with `.taskless/rules/vale/...`, which the old carve-out misread as "not a
 * target" — reintroducing the exact #300 failure on the one path meant to
 * catch it: `verifyValeRule` returned one blocking failure for the whole rule
 * instead of excluding just the bad fixture and reporting the rest.
 *
 * The existence check is defensive, not load-bearing: if it is ever wrong for
 * a real target file, the failure mode is "this file could not be excluded,
 * the run reports the ordinary blocking failure" — never a bad exclusion.
 */
async function targetFileParseError(
  error: ValeConfigError,
  cwd: string
): Promise<string | undefined> {
  const path = error.Path;
  if (path === undefined || path === "" || isAbsolute(path)) {
    return undefined;
  }
  try {
    const stats = await stat(resolvePath(cwd, path));
    if (!stats.isFile()) return undefined;
  } catch {
    return undefined;
  }
  return path;
}

/** One Vale invocation's outcome, before the retry loop in {@link runVale}
 * decides what to do about it.
 *
 * A narrower shape than {@link ValeRunOutcome}: `unavailable` cannot happen
 * here (the caller already checked for a binary before ever attempting a run),
 * and a `failed` attempt carries the parsed {@link ValeConfigError} when Vale's
 * failure had that shape, so the retry loop can ask {@link targetFileParseError}
 * whether this attempt can be narrowed and tried again — without re-parsing the
 * message it also carries.
 */
type ValeAttempt =
  | { status: "ok"; results: CheckResult[]; notices: string[] }
  | { status: "timeout"; message: string }
  | {
      status: "failed";
      message: string;
      configErrors?: readonly ValeConfigError[];
    };

/**
 * The environment every Vale child runs in.
 *
 * `VALE_GRAMMARS_PATH` names the pinned grammar package's directory, which Vale
 * reads for any grammar its StylesPath lacks. It is always REPLACED, never
 * inherited: a value from the user's shell would hand Vale grammars the CLI
 * did not ship or pin. When the package does not resolve the variable is
 * dropped rather than left inherited, and Vale reads comments by delimiters,
 * saying so in a `grammar … is not installed` warning that reaches the user as
 * a notice.
 */
export function valeEnvironment(
  grammars: string | undefined
): NodeJS.ProcessEnv {
  const { VALE_GRAMMARS_PATH: _inherited, ...inherited } = process.env;
  return {
    ...inherited,
    PATH: buildPath(),
    ...(grammars === undefined ? {} : { VALE_GRAMMARS_PATH: grammars }),
  };
}

/**
 * Spawn Vale once and map what it reports. Extracted from {@link runVale} so
 * the retry loop there can call it again with a wider exclusion glob after
 * dropping one file that could not be parsed.
 */
async function spawnVale(
  binary: string,
  argv: string[],
  cwd: string,
  timeoutMs: number,
  skipped: string | undefined,
  log?: (text: string) => void
): Promise<ValeAttempt> {
  return new Promise<ValeAttempt>((settlePromise) => {
    log?.(`$ ${binary} ${argv.join(" ")}  (cwd ${cwd})`);
    const child = spawn(binary, argv, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: valeEnvironment(findValeGrammars().path),
    });

    // One decoder per stream, not `chunk.toString()` per chunk. A multi-byte
    // UTF-8 sequence split across a chunk boundary would otherwise have each
    // half independently replaced with U+FFFD, and Vale lints free-form prose
    // full of curly quotes, em dashes and accented characters. The damage is
    // not limited to a mangled `Match`: corruption landing inside JSON string
    // escaping makes `JSON.parse` throw, reporting a clean Vale run as
    // `failed`. `runAstGrepScan` in `scan.ts` avoids the same trap by reading
    // stdout through `node:readline`, which decodes for us.
    const stdoutDecoder = new StringDecoder("utf8");
    const stderrDecoder = new StringDecoder("utf8");
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let settled = false;

    /** Resolve once. A timeout kill also fires `close`, which must not win. */
    const settle = (outcome: ValeAttempt): void => {
      if (settled) return;
      settled = true;
      log?.(
        `attempt ${outcome.status}${"message" in outcome ? `: ${outcome.message}` : ""}`
      );
      clearTimeout(timer);
      settlePromise(outcome);
    };

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      settle({
        status: "timeout",
        message: `Vale exceeded ${String(timeoutMs)}ms and was terminated. The Vale engine reported a timeout; other engines were unaffected.`,
      });
    }, timeoutMs);
    // Do not hold the event loop open on account of the timeout alone.
    timer.unref?.();

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutChunks.push(stdoutDecoder.write(chunk));
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrChunks.push(stderrDecoder.write(chunk));
    });

    child.on("error", (error) => {
      // Near-unreachable, and a real failure rather than a skip when it does
      // happen. `findValeBinary` proved this binary runs by executing
      // `--version` during resolution, so an `error` here means it vanished,
      // lost its permissions, or was quarantined between resolution and
      // execution — not that Vale is uninstalled. Calling that `unavailable`
      // would file a broken host under the advisory skip and let the check
      // pass. `runAstGrepScan` rejects outright on the same event.
      settle({
        status: "failed",
        message: `Vale could not be executed at ${binary}: ${error.message}`,
      });
    });

    child.on("close", (code) => {
      // Flush whatever partial multi-byte sequence each decoder is holding, so
      // a stream that ends mid-character contributes its replacement char once
      // rather than leaving bytes unaccounted for.
      stdoutChunks.push(stdoutDecoder.end());
      stderrChunks.push(stderrDecoder.end());
      log?.(`exit ${String(code)}`);
      const rawStdout = stdoutChunks.join("").trim();
      const rawStderr = stderrChunks.join("").trim();
      if (rawStdout !== "") log?.(`stdout: ${rawStdout}`);
      if (rawStderr !== "") log?.(`stderr: ${rawStderr}`);

      // With --no-exit, a non-zero code is Vale failing, not Vale finding.
      if (code !== null && code !== 0) {
        const { warnings, rest } = splitValeWarnings(
          stderrChunks.join("").trim()
        );
        const configErrors = parseValeConfigErrors(rest);
        // The error first, because it is why the run stopped; the warnings
        // after it, because one may be the reason (a rule switched off by a
        // misspelled level).
        const said = [
          ...(rest === "" ? [] : [describeValeStderr(rest, configErrors)]),
          ...warnings,
        ].join(" ");
        settle({
          status: "failed",
          message: `Vale exited ${String(code)}${said === "" ? "" : `: ${said}`}`,
          ...(configErrors === undefined ? {} : { configErrors }),
        });
        return;
      }

      // Exit was zero, so anything on stderr is a diagnostic about a run that
      // otherwise succeeded — the `W101` ignored-assignment warning above all.
      // Attached to every `ok` path so a diagnostic cannot be dropped by which
      // branch happened to produce the (empty) results.
      const { warnings, rest } = splitValeWarnings(
        stderrChunks.join("").trim()
      );
      // Every advisory rides the same field as its own element, rather than
      // one overwriting the other: a project can perfectly well have a
      // section-less rule assignment *and* an AsciiDoc file, and dropping
      // either message would be a silent skip wearing the other's clothes.
      // One element per warning for the same reason: each `W101` line is its
      // own message, and Vale since 3.24.0 writes one per misread key.
      const notices = collectNotices([
        skipped,
        ...[...warnings, rest]
          .filter((said) => said !== "")
          .map((said) => `Vale reported while running: ${said}`),
      ]);

      const stdout = stdoutChunks.join("").trim();
      if (stdout === "") {
        // Measured: Vale prints `{}` when it finds nothing, which parses and
        // maps to [] below. This branch is for a Vale that says nothing at all
        // — cheap insurance against JSON.parse("") reporting a clean run as a
        // failure.
        settle({ status: "ok", results: [], notices });
        return;
      }

      try {
        const parsed: unknown = JSON.parse(stdout);

        // Defensive, not a live path. Measured against the real binary (a rule
        // with an out-of-vocabulary `level`), a config error goes to stderr
        // with exit 2 and an empty stdout, so the non-zero branch above has
        // already reported it and this shape never arrives here. The guard
        // stays because the cost of being wrong is a crash rather than a wrong
        // answer: mapping a config error walks `Object.entries` over
        // `Line`/`Path`/`Code` and calls `.map` on a number.
        const configError = asValeConfigError(parsed);
        if (configError !== undefined) {
          settle({
            status: "failed",
            message: `Vale rejected the configuration: ${formatValeConfigError(configError, { withPath: true })}`,
            configErrors: [configError],
          });
          return;
        }

        settle({
          status: "ok",
          results: toValeCheckResults(parsed as ValeOutput),
          notices,
        });
      } catch (error) {
        settle({
          status: "failed",
          message: `Vale produced output that is not JSON: ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
      }
    });
  });
}

/**
 * How many characters of file arguments one coverage question carries.
 * Windows caps a whole command line at 32,767.
 */
const COVERAGE_ARGUMENT_LIMIT = 16_000;

/**
 * How long the coverage question may take, all batches together.
 *
 * It only shapes a notice, so it gets a small budget of its own and
 * `VALE_TIMEOUT_MS` stays close to the most a check waits on Vale. Measured on
 * Vale 3.32.0: 2,000 covered files answer in under 0.1 s.
 */
const COVERAGE_TIMEOUT_MS = 5000;

/** `files` in order, split so no batch's arguments exceed the limit. */
function argumentBatches(files: readonly string[]): string[][] {
  const batches: string[][] = [];
  let length = Number.POSITIVE_INFINITY;
  for (const file of files) {
    if (length + file.length + 1 > COVERAGE_ARGUMENT_LIMIT) {
      batches.push([]);
      length = 0;
    }
    batches.at(-1)?.push(file);
    length += file.length + 1;
  }
  return batches;
}

/**
 * Which of `files`, all in converter-dependent formats, some rule covers.
 *
 * Vale answers this itself. It converts a file only when the config gives it a
 * check to run there, so with no converter to be found it reports `E100` for
 * each covered file and passes over the rest. Matching the `[glob]` sections
 * here instead would be a second reading of Vale's dialect, and Node's
 * `matchesGlob` is not it: in a section `*` crosses `/`, `!*.js` negates, and a
 * bare `x.xml` matches only at the root.
 *
 * `PATH` is empty so the answer does not depend on what the host has
 * installed: a converter that ran would leave its file unreported.
 * `--output=line` because the JSON form of this error leaves `Path` empty.
 *
 * A batch Vale fails on without naming any file (a rejected rule), or does not
 * finish inside {@link COVERAGE_TIMEOUT_MS}, counts as covered whole: a vague
 * notice is better than a silent skip.
 */
async function filesARuleCovers(
  binary: string,
  configPath: string,
  cwd: string,
  files: readonly string[],
  timeoutMs: number,
  log?: (text: string) => void
): Promise<string[]> {
  const covered: string[] = [];
  const deadline = Date.now() + Math.min(COVERAGE_TIMEOUT_MS, timeoutMs);
  for (const batch of argumentBatches(files)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      covered.push(...batch);
      continue;
    }
    const argv = [
      "--config",
      configPath,
      "--output=line",
      "--no-exit",
      "--",
      ...batch,
    ];
    log?.(`$ PATH= ${binary} ${argv.join(" ")}  (cwd ${cwd})`);
    const { failed, killed, stderr } = await new Promise<{
      failed: boolean;
      killed: boolean;
      stderr: string;
    }>((settle) => {
      execFile(
        binary,
        argv,
        {
          cwd,
          env: { ...valeEnvironment(findValeGrammars().path), PATH: "" },
          timeout: remaining,
          killSignal: "SIGKILL",
          maxBuffer: Number.POSITIVE_INFINITY,
        },
        (error, _stdout, said) => {
          settle({
            failed: error !== null,
            killed: error?.killed === true,
            stderr: said,
          });
        }
      );
    });
    if (stderr !== "") log?.(`stderr: ${stderr.trim()}`);
    if (!failed) continue;
    const lines = stderr.split("\n").map((line) => line.replaceAll("\\", "/"));
    const named = batch.filter((file) => {
      const prefix = `[${file.replaceAll("\\", "/")}]:E100:`;
      return lines.some((line) => line.startsWith(prefix));
    });
    covered.push(...(killed || named.length === 0 ? batch : named));
  }
  return covered;
}

/**
 * Top-level directories Vale is never handed on a whole-project walk.
 *
 * `.taskless/` holds the per-run directories under `.taskless/.run/`, which
 * other `check`s create and delete while this one runs. Vale's `--glob`
 * exclusion filters which files it LINTS, not where it WALKS: it still lists
 * and `lstat`s every directory it passes through, and a path that vanishes
 * between the two is fatal (`E100: lstat …: no such file or directory`, exit 2).
 * Measured: 4 of 24 concurrent whole-project `check`s lost every Vale finding
 * that way. `.git/` is never a lint target either. Every other top-level entry
 * is handed over as-is, so the files Vale lints are exactly the ones a walk of
 * `.` would have linted, less those two trees.
 */
const NEVER_WALKED = new Set([TASKLESS_DIRECTORY, ".git"]);

/** The targets that stand in for `.` on a whole-project walk. */
async function wholeProjectTargets(cwd: string): Promise<string[]> {
  const entries = await readdir(cwd);
  return entries.filter((name) => !NEVER_WALKED.has(name)).toSorted();
}

export interface ValeRunOptions {
  /** Project root. Vale runs here, so the config's relative paths resolve. */
  cwd: string;
  /** Target paths, relative to `cwd`. Empty means Vale's own default set. */
  paths?: string[];
  /** Config path relative to `cwd`. Defaults to the assembled run config. */
  configPath?: string;
  timeoutMs?: number;
  /** Receives each attempt's command line, output, and exit, for `vale.log`. */
  log?: (text: string) => void;
}

/**
 * Run Vale over `paths` using the assembled run config, and map what it reports.
 *
 * `--no-exit` is what makes the exit code readable: without it Vale exits
 * non-zero merely because it found something, which is indistinguishable from
 * failing to run. With it, a non-zero exit means Vale itself failed.
 *
 * The config is assembled from each rule's own `.vale.ini` rather than read
 * from one committed file. The per-rule configs remain the source of truth for
 * scoping, so the matchers a user edits are exactly the matchers that execute —
 * assembly concatenates them in a deterministic order and adds nothing.
 */
export async function runVale(
  options: ValeRunOptions
): Promise<ValeRunOutcome> {
  const { path: binary, tried } = findValeBinary();
  if (binary === undefined) {
    return {
      status: "unavailable",
      blocking: false,
      message: valeUnavailableMessage(tried),
    };
  }

  const configPath = options.configPath ?? ASSEMBLED_VALE_CONFIG;
  const paths = options.paths ?? [];
  const timeoutMs = options.timeoutMs ?? VALE_TIMEOUT_MS;

  // Vale needs somewhere to look. Given no input it prints its usage text and
  // exits 0, which reaches the mapper as "not JSON" and reports the engine as
  // failed on every run — so a whole-project `check`, which passes no paths at
  // all, produced zero Vale findings and one spurious failure. ast-grep is the
  // reason this is easy to miss: it takes its targets from the config and is
  // content with none, so the two engines disagree about what "no paths" means.
  // `cwd` is the project root, so `.` is the whole project.
  //
  // `isWholeProjectWalk` rather than `paths.length === 0`: `check .` arrives
  // here with `paths = ["."]`, which a length test reads as a user-named path
  // and so skips the `.taskless/` exclusion below. Vale reads hidden
  // directories by default, so that route reported prose findings inside
  // `.taskless/` on any `check .`, independently of the ast-grep fix in this
  // change. Same defect, same signal, one line apart.
  const wholeProject = isWholeProjectWalk(paths);
  const targets = wholeProject ? await wholeProjectTargets(options.cwd) : paths;
  // A project with nothing but `.taskless/` and `.git/` has nothing to lint.
  // Handing Vale an empty target list would make it walk `.` after all.
  if (targets.length === 0) {
    return { status: "ok", blocking: false, results: [], notices: [] };
  }

  // Two exclusions reach Vale, and they have to travel together because Vale
  // accepts exactly one `--glob` and the last one wins — pass two flags and the
  // first is silently discarded, which is how an exclusion becomes a no-op that
  // still looks applied on the command line.
  //
  // `.taskless/**` keeps Vale out of our own directory. Walking the whole
  // project reaches it too, and Vale has no reason to know that directory is
  // ours: with a rule enabled it reports findings in the rule configs and in the
  // user's own rule definitions — prose complaints about the machinery, pointing
  // at files nobody wrote as prose. Section globs do not help, since
  // `.taskless/README.md` matches `[*.md]` as readily as any document. Applied
  // ONLY when we chose `.` ourselves: an explicit path is a request, and
  // silently declining to check a file someone named would be worse than
  // checking one they did not.
  //
  // The converter-dependent formats are excluded on **every** run, named path or
  // not, and that asymmetry is deliberate. Handing Vale one `.dita` on a host
  // with no `dita` does not check that file badly — it aborts the entire
  // Vale process before any result is written, taking every other file's
  // findings with it. Honouring the request would cost the user the rest of
  // their check, so the request is declined and reported instead. See
  // `formats.ts` for the tier table this is derived from.
  //
  // What git ignores, on a whole-project walk only — same terms as
  // `.taskless/**` above, and for a sharper version of the same reason. Vale
  // has no notion of a VCS: it walked into build output, vendored trees, and a
  // git worktree at `worktrees/<name>/`, which is a complete second checkout,
  // so every prose rule fired again against another branch's documents
  // (taskless/cli#166). ast-grep needed no equivalent — its walker honors
  // `.gitignore` already — which is precisely why the two engines disagreed
  // about which files the project contains. Asked only when we chose `.`
  // ourselves, so `check worktrees/probe` still checks what it was handed.
  //
  // Started together with the converter-dependent scan below, because neither
  // answer feeds the other: the ignore list shapes the `--glob` argument, the
  // scan shapes the skipped-files notice, and only the `.filter` further down
  // ever brings the two together. Awaited in series they would charge every
  // whole-project run a git subprocess and then a directory walk, back to
  // back, before the Vale subprocess has even been spawned.
  //
  // The notice half of that pair is asked before the run rather than inferred
  // from it. Vale never reports what its walker declined to open, so once the
  // glob has done its job the skipped files are unrecoverable from the output,
  // and a fix whose only visible effect is that some findings are quietly
  // missing is the bug it replaced.
  //
  // The ignored paths are filtered back out for the same reason the notice
  // exists at all: it must describe the run that happened. A `.dita` inside
  // `worktrees/` is not a file this run declined to convert, it is a file this
  // run was never going to look at, and naming it would send the reader to
  // investigate a directory the fix above deliberately excluded.
  //
  // There is no file-size guard here any more. Until Vale 3.21.0 lint time
  // was superlinear in the size of a single Markdown block (3.20.0: a 3 MB
  // one-block file took ~81 s, 384 KB ~7 s), so one oversized file could
  // consume the whole run's `VALE_TIMEOUT_MS` and, because Vale writes
  // nothing until the run finishes, cost every other file its findings
  // (taskless/cli#321, #325). 3.21.0 indexes the walker's context and rune
  // positions per block, and cost is now linear at roughly 2.8 µs per
  // sentence regardless of block structure: the same 3 MB block measures
  // ~230 ms, 25 MB ~2.2 s. A file would have to reach several hundred
  // megabytes before it threatened the budget, which is not a document, so
  // the preemptive exclusion and its notice were removed (taskless/cli#351).
  // `VALE_TIMEOUT_MS` remains the ceiling on damage for anything that large.
  const [ignoredEntries, converterDependent] = await Promise.all([
    wholeProject ? listGitIgnoredEntries(options.cwd) : [],
    findConverterDependentFiles(options.cwd, paths),
  ]);

  const exclude = [
    ...(wholeProject
      ? [
          `${TASKLESS_DIRECTORY}/**`,
          ...gitIgnoredExclusionGlobs(ignoredEntries),
        ]
      : []),
    ...converterExclusionGlobs(),
  ];

  // The notice describes files this run declined to check, and it has to
  // reach the user or the decline is silent.
  //
  // Only files a rule covers are named. Nothing was declined for the rest: no
  // rule would have read them in any format.
  const skipped = skippedFilesNotice(
    await filesARuleCovers(
      binary,
      configPath,
      options.cwd,
      converterDependent.filter(
        (file) => !isGitIgnoredPath(file, ignoredEntries)
      ),
      timeoutMs,
      options.log
    )
  );

  // One bad target file must cost one finding, not the whole run
  // (taskless/cli#300). A front-matter YAML error is Vale's own parse
  // failure, not a rejected rule config, and it aborts the whole invocation
  // before any result is written — exactly like the converter-dependent
  // crash above, and for the same reason: nothing about it is scoped to the
  // one file that triggered it. Unlike that case there is no format to
  // preemptively exclude; which file is bad is only known once Vale says so.
  //
  // So this retries: when every error object Vale wrote names one of *our*
  // target files (`targetFileParseError`), those files are added to the
  // exclusion glob and the whole thing is asked again, with a finding
  // recorded for each file that was dropped. Since 3.26.0 Vale reports every
  // unreadable document in one run, so one retry usually covers them all;
  // through 3.24.0 it stopped at the first, and this took one retry per file.
  // A failure that cannot be attributed to target files — a bad rule, a
  // timeout, a crash — is not this bug, and is reported exactly as before:
  // blocking, with nothing to retry around.
  //
  // Bounded by construction rather than by a counter: every successful
  // iteration excludes at least one target file that was not already excluded, and
  // there are finitely many files to exclude. Re-reporting the same path
  // twice in a row is the only way this could spin, and that path is refused
  // rather than retried (see the `excludedTargets.has` check below).
  // Kept as raw, unescaped paths — `excludedTargets.has(candidate)` below
  // compares against `targetFileParseError`'s own raw output, so escaping on
  // the way in would make every second retry look like a new candidate.
  // Escaped only where it actually reaches a glob, in `buildValeGlob` below.
  const excludedTargets = new Set<string>();
  const excludedFindings: CheckResult[] = [];

  for (;;) {
    const globArgument = buildValeGlob([
      ...exclude,
      ...[...excludedTargets].map((target) => escapeGlobLiteral(target)),
    ]);
    const globFlags = globArgument === undefined ? [] : [globArgument];

    // `--` separates flags from positional paths, so a path beginning with
    // `-` is not read as a flag.
    const argv = [
      "--config",
      configPath,
      "--output=JSON",
      "--no-exit",
      ...globFlags,
      "--",
      ...targets,
    ];

    const attempt = await spawnVale(
      binary,
      argv,
      options.cwd,
      timeoutMs,
      skipped,
      options.log
    );

    if (attempt.status === "ok") {
      return {
        status: "ok",
        blocking: false,
        results: [...excludedFindings, ...attempt.results],
        notices: attempt.notices,
      };
    }

    if (attempt.status === "timeout") {
      return { status: "timeout", blocking: true, message: attempt.message };
    }

    // Every error must name a target file this run has not excluded yet.
    // One that does not (a bad rule, a style, a file already dropped) is a
    // failure no exclusion can route around, and the run reports it whole
    // rather than retrying past the part it can attribute.
    const { configErrors } = attempt;
    if (configErrors === undefined) {
      return { status: "failed", blocking: true, message: attempt.message };
    }
    const dropped: { candidate: string; error: ValeConfigError }[] = [];
    for (const error of configErrors) {
      const candidate = await targetFileParseError(error, options.cwd);
      if (candidate === undefined || excludedTargets.has(candidate)) {
        return { status: "failed", blocking: true, message: attempt.message };
      }
      dropped.push({ candidate, error });
    }

    for (const { candidate, error } of dropped) {
      if (excludedTargets.has(candidate)) continue;
      excludedTargets.add(candidate);
      excludedFindings.push(parseErrorResult(candidate, error));
    }
  }
}

/** Absolute path of the committed Vale config for `cwd`. */
export function valeConfigPath(cwd: string): string {
  return join(cwd, ASSEMBLED_VALE_CONFIG);
}
