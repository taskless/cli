import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";

import type { AstGrepMatch } from "../types/check";
import { toCheckResult, type CheckResult } from "../types/check";
import { AST_GREP_BINARY } from "./ast-grep-binary";
import { ASSEMBLED_SG_CONFIG } from "./engines";
import { isWholeProjectWalk } from "./walk-scope";
import {
  isPlatformBinary,
  pathCommandName,
  resolvePlatformBinary,
  type PlatformBinaryResolution,
} from "./platform-binary";

export interface ScanResult {
  results: CheckResult[];
  exitCode: number;
  /**
   * With {@link ScanOptions.inspect}: every file ast-grep applied at least one
   * rule to, relative to `cwd`. A file the walk skipped (ignored, empty, in no
   * language) or that every rule's `files:`/`ignores:` excluded is absent.
   */
  reached?: string[];
}

/**
 * The files `--inspect entity` reports a rule was applied to.
 *
 * ast-grep 0.51.0 writes one stderr line per walked file, as
 * `sg: entity|file|<path>: language=<lang>,appliedRuleCount=<n>`. The path is
 * read up to the LAST `: language=`, so a path containing `: ` survives.
 */
export function parseReachedFiles(stderr: string): string[] {
  const reached: string[] = [];
  for (const line of stderr.split("\n")) {
    const prefix = "sg: entity|file|";
    if (!line.startsWith(prefix)) continue;
    const split = line.lastIndexOf(": language=");
    const count = /,appliedRuleCount=(\d+)\s*$/.exec(line)?.[1];
    if (split === -1 || count === undefined) continue;
    if (Number(count) > 0) reached.push(line.slice(prefix.length, split));
  }
  return reached;
}

/**
 * Build PATH that includes this package's node_modules/.bin, for processes we
 * spawn.
 *
 * This no longer participates in locating ast-grep — {@link findSgBinary}
 * searches candidate locations explicitly and returns an absolute path. It is
 * kept because it shapes the *child* process's environment, which is a separate
 * concern from how we found the binary.
 */
export function buildPath(): string {
  const thisDirectory = dirname(fileURLToPath(import.meta.url));
  const binDirectory = resolve(thisDirectory, "..", "node_modules", ".bin");
  const separator = process.platform === "win32" ? ";" : ":";
  return `${binDirectory}${separator}${process.env.PATH ?? ""}`;
}

/**
 * ast-grep's `sg` alias prints a deprecation banner to stderr on every run,
 * from 0.45.0. Strip it before stderr becomes a user-facing message.
 *
 * `binaryNames` lists `ast-grep` first, so the normal path never sees this.
 * The link-based resolver tiers reverse that list, so on a host where only
 * `sg` got linked every ast-grep invocation carries three extra lines that
 * `runAstGrepScan`, `validate` and the runtime `narrow` would otherwise surface
 * verbatim, as if an engine had reported them. Every site that turns ast-grep
 * stderr into user-facing text must strip it; keep this list in step with
 * them. Measured at 0.45.2, the banner is exactly:
 *
 * ```
 * ========================================================================
 * WARNING: `sg` is deprecated. Use `ast-grep` instead.
 * ========================================================================
 * ```
 *
 * Matched by content rather than by which name resolved, because the alias can
 * also be what a user has on their PATH.
 */
export function stripSgDeprecationBanner(stderr: string): string {
  return stderr.replaceAll(
    /^={10,}\n *WARNING: `sg` is deprecated\. Use `ast-grep` instead\.\n={10,}\n?/gm,
    ""
  );
}

/**
 * Whether `path` is really ast-grep, established by running it.
 *
 * Existence is not enough. The `@ast-grep/cli` wrapper's postinstall leaves a
 * **placeholder text file** at the binary's path when its hardlink fails under
 * pnpm dlx's strict isolation — the exact failure this resolver exists to route
 * around, and one that an `existsSync` check accepts happily. Asking the
 * candidate to identify itself is the only check that distinguishes the real
 * binary from a file merely sitting where the binary belongs.
 */
export function isAstGrepBinary(path: string): boolean {
  return isPlatformBinary(AST_GREP_BINARY, path);
}

/**
 * Resolve the ast-grep binary, searching every place it could reasonably live
 * before giving up.
 *
 * We never rely on an install-time step to put the binary somewhere: the CLI
 * depends on the per-platform packages directly and executes by path. That
 * matters because the `@ast-grep/cli` wrapper's postinstall hardlink fails
 * under pnpm dlx's strict isolation, leaving a placeholder text file where the
 * binary should be.
 *
 * Candidates are ordered by confidence, not by quality of outcome — the
 * platform package first because it is the version we pinned, then a locally
 * linked binary, then whatever the host provides. Each is verified by running
 * it ({@link isAstGrepBinary}), so a file sitting at the right path but not
 * actually ast-grep is skipped rather than executed. If every candidate misses
 * there is no ast-grep, and we say so plainly rather than handing a bare
 * command name to spawn and letting ENOENT explain it.
 *
 * The result is cached for the process: the search spawns a subprocess per
 * candidate, and callers resolve once per rule.
 */
let cachedSgBinary: PlatformBinaryResolution | undefined;

/**
 * The cached resolution itself, for a caller that needs more than the path:
 * the engine gate reads `source` and `versionOutput` to refuse a binary that
 * is not the version this CLI bundles (#650). A miss is not cached, as before.
 */
export function resolveSgBinary(): PlatformBinaryResolution {
  if (cachedSgBinary !== undefined) return cachedSgBinary;
  const resolution = resolvePlatformBinary(AST_GREP_BINARY);
  if (resolution.path !== undefined) cachedSgBinary = resolution;
  return resolution;
}

export function findSgBinary(): string {
  const { path, tried } = resolveSgBinary();
  if (path !== undefined) return path;

  // ast-grep, unlike Vale, has no degraded mode: it is the executor for every
  // `sg` rule, so a miss is fatal for this command rather than one engine
  // reporting itself unavailable.
  //
  // The PATH advice is spelled for the platform — `sg.exe` on Windows — rather
  // than hardcoded, so a Windows user is not told to install a name that would
  // not be found there.
  throw new Error(
    `ast-grep binary not found. Looked in: ${tried.join(", ")}. Install a ` +
      `supported platform build, or put \`${pathCommandName(AST_GREP_BINARY)}\` on your PATH.`
  );
}

export interface ScanOptions {
  /**
   * Receives the command line, every raw stdout line, stderr, and the exit
   * code, for the run's `sg.log`. Optional: nothing about the scan depends on
   * whether anyone is listening.
   */
  log?: (text: string) => void;
  /**
   * ast-grep config to scan with, relative to `cwd`. Defaults to the committed
   * `sg` engine config — the source of truth for the ast-grep engine, read
   * as-is rather than generated per run. Callers scanning the pre-migration
   * layout pass the ephemeral config written for it instead.
   */
  configPath?: string;
  /**
   * Restrict reporting to these rule ids — `check --rule`. Omitted (or empty)
   * runs every rule the config loads.
   *
   * Expressed as ast-grep's own `--filter <REGEX>` rather than by narrowing
   * `ruleDirs` in the assembled config, because the filter changes exactly one
   * thing: which loaded rules may report. The config, the walk, the
   * `.gitignore` handling and the `--globs` exclusions are byte-identical to an
   * unfiltered run, so a filtered count is the unfiltered count for that rule
   * by construction rather than by two code paths agreeing.
   */
  ruleIds?: readonly string[];
  /**
   * Also report which files a rule was applied to ({@link ScanResult.reached}),
   * through `--inspect entity`. `verify` uses it to tell a fixture case the
   * rule never read from one it read and stayed quiet on.
   */
  inspect?: boolean;
}

/**
 * `--filter` argv restricting the scan to `ruleIds`, or nothing when there is
 * no restriction.
 *
 * Anchored, and the ids escaped, because `--filter` takes a REGEX matched
 * against every loaded rule id: unanchored, `--rule=no-eval` would also report
 * `no-eval-in-tests`, which is a different rule the author did not ask to
 * measure. Rule ids are `[a-z0-9-]`, so nothing in one is a regex metacharacter
 * today; the escape is here so that a later widening of `isValidRuleId` cannot
 * turn an id into a pattern silently.
 */
export function sgFilterArgv(ruleIds: readonly string[] | undefined): string[] {
  if (ruleIds === undefined || ruleIds.length === 0) return [];
  const alternation = ruleIds
    .map((ruleId) => ruleId.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`))
    .join("|");
  return ["--filter", `^(?:${alternation})$`];
}

/**
 * The project directory this CLI owns. Declared locally rather than imported
 * from the Vale runner, which keeps its own copy for the same reason.
 */
const TASKLESS_DIRECTORY = ".taskless";
const GIT_DIRECTORY = ".git";

/**
 * Directories kept out of a whole-project walk, each with its own reason.
 *
 * ast-grep honors repeated `--globs` flags — measured against 0.41.0, two
 * exclusions both apply, unlike Vale's `--glob`, where the last one silently
 * wins. So this is a list rather than one combined brace pattern.
 */
export const EXCLUDED_DIRECTORIES = [
  TASKLESS_DIRECTORY,
  GIT_DIRECTORY,
] as const;

/**
 * How every `sg scan` we spawn is told to walk the project.
 *
 * One function rather than a constant per call site, because both scan call
 * sites — {@link runAstGrepScan} and the runtime narrow — need exactly these
 * flags on exactly these terms, and a third would too. ast-grep's
 * `sgconfig.yml` has no equivalent knob, so this cannot live in the assembled
 * config; the argv is the only place it can be expressed.
 *
 * **`--no-ignore hidden`**, always. It lets the walker descend into
 * dot-directories, which it refuses to do by default. Without it no `sg` rule
 * could match anything under `.github/`, `.circleci/`, `.vscode/` or
 * `.husky/` — a silent false negative, since `check` reported nothing and
 * exited 0. Vale has no such blind spot, so the two static engines disagreed
 * about whether `.github/` existed at all. Measured against the pinned ast-grep
 * 0.41.0, `hidden` is the only value that reaches those directories: `dot`,
 * `exclude`, `global` and `parent` all left `.github/` unscanned. Deliberately
 * **not** passed is `vcs`, which stops `.gitignore` being respected and was
 * measured to pull `dist/` into the scan — a rule has no business reporting
 * findings in build output or vendored dependencies.
 *
 * That omission is the whole of this engine's `.gitignore` handling, and it is
 * load-bearing rather than incidental: ast-grep's walker is the `ignore` crate,
 * so leaving `vcs` off is what keeps a bare scan out of `worktrees/`, `dist/`
 * and vendored trees. Re-measured for taskless/cli#166 against 0.41.0 — a bare
 * scan reports nothing under a gitignored `worktrees/probe/`, and nothing under
 * a hidden-*and*-ignored `packages/cli/.turbo/` either, which is the case that
 * would show up if `--no-ignore hidden` had ever disabled more than hidden-file
 * skipping. Vale, which honors none of this, is handed the same set explicitly;
 * see `rules/git-ignored.ts` for why the two engines need different amounts of
 * help to agree. `test/check-gitignore.test.ts` pins both sides, so a later
 * edit to this argv cannot quietly hand the ignored tree back to the scan.
 *
 * **A `--globs` exclusion of `.taskless/`**, when we are the ones who chose to
 * walk the whole project. That directory is hidden, so it was never scanned
 * before and reaching it is not a fix: it is CLI-managed config the user did
 * not author. Every rule definition in it is structured YAML carrying `id:`,
 * `language:`, `severity:`, `message:` and `rule:` keys, so any reasonable
 * user-written Yaml rule fires on the CLI's own rule files — an unfixable false
 * positive in a directory the user cannot edit without disabling their rule.
 * The `**` prefix on the glob is load-bearing: a root-anchored `.taskless/**`
 * was measured to miss a `.taskless/` nested inside a monorepo package, which
 * is the same CLI-managed config one level down.
 *
 * **A `--globs` exclusion of `.git/`**, on the same terms. Measured against
 * 0.41.0: ast-grep has no exclusion of its own for it, so `--no-ignore hidden`
 * makes `.git/` reachable along with every other dot-directory, and a
 * whole-project scan descended into `.git/objects`, `.git/logs` and
 * `.git/hooks`. That is wasted work proportional to repository history on every
 * run, and `.git/hooks/*` are real source files that match language rules never
 * meant to lint VCS internals. `.gitignore` does not cover this — `.git/` is not
 * in it — so the default hidden-directory skip was the only thing holding it
 * back. Repeated `--globs` flags were measured to both apply, unlike Vale's
 * `--glob` where the last one silently wins, so the two exclusions are separate
 * flags rather than one brace pattern.
 *
 * Both exclusions are applied **only** for a whole-project walk, matching what
 * the Vale runner does and for its reason: an explicit path is a request, and
 * silently declining to check a file someone named would be worse than checking
 * one they did not. "Whole project" is {@link isWholeProjectWalk} rather than
 * `paths.length === 0` — see that function for why the difference is
 * load-bearing rather than cosmetic.
 *
 * Measured interactions worth keeping in mind if this is ever changed:
 * `--globs` survives `--no-ignore hidden` rather than being overridden by it,
 * and neither flag touches rule discovery — `ruleDirs` reads the rules out of
 * `.taskless/` by its own walk, so excluding that path from the *scan* does not
 * stop the rules from loading. That walk reads a rules-only copy of the tree,
 * so a rule's `tests/` is never reached by it (see `assembleSgConfig`).
 */
export function sgWalkArgv(paths: string[]): string[] {
  const exclude = isWholeProjectWalk(paths)
    ? EXCLUDED_DIRECTORIES.flatMap((directory) => [
        "--globs",
        `!**/${directory}/**`,
      ])
    : [];
  return ["--no-ignore", "hidden", ...exclude];
}

/** Run ast-grep scan and return parsed results */
export async function runAstGrepScan(
  cwd: string,
  paths: string[] = [],
  options: ScanOptions = {}
): Promise<ScanResult> {
  return new Promise((resolve, reject) => {
    const sgBinary = findSgBinary();
    // Use `--` to separate sg's flags from positional paths so that paths
    // beginning with `-` (unusual but valid) aren't misparsed as flags.
    const argv = [
      "scan",
      "--config",
      options.configPath ?? ASSEMBLED_SG_CONFIG,
      "--json=stream",
      ...sgFilterArgv(options.ruleIds),
      ...(options.inspect === true ? ["--inspect", "entity"] : []),
      ...sgWalkArgv(paths),
      ...(paths.length > 0 ? ["--", ...paths] : []),
    ];
    options.log?.(`$ ${sgBinary} ${argv.join(" ")}  (cwd ${cwd})`);
    const child = spawn(sgBinary, argv, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PATH: buildPath() },
    });

    const results: CheckResult[] = [];

    // One decoder for the stream, not `chunk.toString()` per chunk. A
    // multi-byte UTF-8 sequence split across a chunk boundary would otherwise
    // have each half independently replaced with U+FFFD, and the bytes are
    // unrecoverable by the time the pieces are joined. What ast-grep writes
    // here is the message a user reads when it rejects a rule file — naming a
    // rule id or a path, which is exactly where a non-ASCII character shows up.
    // Same treatment `vale/run.ts` and `verify.ts` already give their streams.
    //
    // stdout needs no decoder: it is consumed through `node:readline`, which
    // handles character boundaries itself.
    const stderrDecoder = new StringDecoder("utf8");
    const stderrChunks: string[] = [];

    const rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      options.log?.(`stdout: ${line}`);
      const trimmed = line.trim();
      if (trimmed === "") return;
      try {
        const match = JSON.parse(trimmed) as AstGrepMatch;
        results.push(toCheckResult(match));
      } catch {
        // Skip non-JSON lines (e.g. ast-grep status messages)
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderrChunks.push(stderrDecoder.write(chunk));
    });

    child.on("error", (error) => {
      if ("code" in error && error.code === "ENOENT") {
        // Near-unreachable: findSgBinary verifies the candidate by running it
        // before we get here. Reachable only if the binary disappears between
        // resolution and spawn, so the message names that, not a package.
        reject(
          new Error(
            `ast-grep binary vanished between resolution and execution: ${sgBinary}`
          )
        );
      } else {
        reject(error);
      }
    });

    child.on("close", (code) => {
      // Flush whatever partial multi-byte sequence the decoder is holding, so a
      // stream that ends mid-character contributes its replacement char once
      // rather than leaving bytes unaccounted for.
      stderrChunks.push(stderrDecoder.end());
      const stderrText = stderrChunks.join("");
      if (stderrText.trim() !== "" && options.inspect !== true)
        options.log?.(`stderr: ${stderrText.trim()}`);
      options.log?.(
        `exit ${String(code)}; ${String(results.length)} finding(s)`
      );

      // ast-grep exits 1 when error-severity matches found — that's expected.
      // Exit > 1 is a failure, and so is no exit code at all: a run killed by
      // a signal printed nothing, and resolving it would report a scan that
      // never finished as one that found nothing.
      if (code === null || code > 1) {
        const stderr = stripSgDeprecationBanner(stderrChunks.join(""));
        reject(
          new Error(
            `ast-grep scan failed ${code === null ? "without an exit code (killed by a signal)" : `with exit code ${String(code)}`}${stderr ? `: ${stderr.trim()}` : ""}`
          )
        );
        return;
      }
      resolve({
        results,
        exitCode: code,
        ...(options.inspect === true
          ? { reached: parseReachedFiles(stderrText) }
          : {}),
      });
    });
  });
}
