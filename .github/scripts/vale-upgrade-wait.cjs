#!/usr/bin/env node
// SPDX-License-Identifier: MIT
"use strict";

/**
 * Vale — wait out the publish race before the upgrade detects anything.
 *
 * THE PUBLISH RACE. vale-upgrade.yml fires on the same push to main that fires
 * release-vale.yml: the merge of a manifest change. Starting together is also
 * the problem. release-vale.yml has to fetch, verify, pack, and publish six
 * packages before the registry can answer "what is published" with the new
 * set, and vale-upgrade-detect.cjs asks the registry. Measured on 3.22.0: the
 * manifest merged at 18:09:13Z, the publish run started three seconds later,
 * the packages were stamped 18:09:30 — and an upgrade run started at 18:09
 * would have compared the pins against the OLD latest, found nothing to do,
 * and exited clean. Before the push trigger existed, the daily cron noticed
 * that publish thirteen hours after the packages were on npm.
 *
 * This script is the two waits that close that gap, in order:
 *
 *   1. waitForReleaseRun — hold until the `Release Vale` run for THIS commit
 *      has concluded. `gh run list --commit` is exact, so a publish run for a
 *      different manifest commit (an earlier release still draining) is never
 *      mistaken for this one. Polls every 30 s for up to 25 minutes; on 3.22.0
 *      the run had stamped the packages 14 s after it started, so the bound is
 *      for a queued runner, not for the work.
 *
 *   2. waitForRegistry — `npm publish` returning is not the same as the
 *      registry's packument serving the new dist-tag; that propagates, usually
 *      in seconds, occasionally longer. Ask the registry the exact question
 *      the detect step is about to ask, with the same script and no side
 *      effects (`--json` alone, which the script refuses to combine with
 *      `--write`), up to five times a minute apart, and hold until the
 *      published set is AT (OR PAST) THE VALE VERSION THIS COMMIT'S MANIFEST
 *      RECORDS.
 *
 * WHY "AT THE MANIFEST'S VERSION" AND NOT "NEWER THAN THE PINS". The pins can
 * lag more than one release behind, because the previous upgrade pull request
 * may still be open. Measured on 3.29.0 (2026-12-02): the pins were at 3.27.0
 * with the 3.28.1 upgrade unmerged, the Release Vale run for the 3.29.0
 * manifest succeeded at 07:10:47Z, and the registry still served 3.28.1 as
 * latest until 07:12:28Z. "Newer than the pins" was already true of 3.28.1,
 * so the first probe returned at once and the run rebuilt the upgrade branch
 * at 3.28.1, an older Vale than the release that triggered it. The manifest
 * at GITHUB_SHA names the release this run exists for, so the wait holds
 * until the base version inside the published stamp (3.29.0 of
 * 3.29.0-20261202071030) is at least it. "At least" rather than "equal": if a
 * later manifest bump has already published by the time this run probes, the
 * registry is past this run's release, and upgrading to it is still never
 * older than what triggered the run.
 *
 * EVERY EXIT IS 0. A publish that concludes anything but success, one that
 * never appears inside the bound, a registry that has not reached the
 * manifest's version at the end: each is a `::warning::` and a clean exit, never a failed check. This
 * workflow must not go red over a race it did not cause, and a red here would
 * say "the upgrade is broken" when the truth is "the publish is". The daily
 * schedule in vale-upgrade.yml retries once the packages are actually there,
 * which is what a backstop is for.
 *
 * What the workflow learns is the `ready` output: whether the detect step
 * should run at all. It is "true" when the registry serves a newer set at the
 * manifest's version, and "false" when waiting established there is nothing
 * to upgrade to yet.
 *
 * TWO CASES ARE "true" WITHOUT A NEWER SET, on purpose:
 *
 *   - A run that is not a `push` has no publish to wait for: its commit is
 *     whatever main is, and the run list for that commit is empty by
 *     construction, so waiting would only burn the bound. Both waits are
 *     skipped and detect runs against whatever the registry serves.
 *
 *   - A probe that ERRORS on every attempt is kept apart from one that
 *     answers "current". The detect script prints its error to stderr and
 *     nothing to stdout, so reading its stdout alone would take a registry
 *     outage for "still the old version" and the closing warning would blame
 *     propagation for something else. An error that persists is not this
 *     script's to report: the detect step runs the same code next and fails
 *     loudly on it, which is right — a broken registry read is a real
 *     failure, not the race.
 *
 * Usage:
 *   node .github/scripts/vale-upgrade-wait.cjs
 *     [--workflow <file>] [--timeout-minutes <n>] [--poll-seconds <n>]
 *     [--attempts <n>] [--interval-seconds <n>] [--call-timeout-seconds <n>]
 *
 * Reads GITHUB_EVENT_NAME and GITHUB_SHA, and on a push the `valeVersion` of
 * vale-manifest.json as checked out, which is the manifest at GITHUB_SHA. `gh`
 * needs GH_TOKEN with `actions: read`.
 *
 * Outputs (appended to $GITHUB_OUTPUT when set):
 *   ready    "true" when the detect step should run
 *   outcome  one word saying why: ahead | skipped | publish-failed |
 *            publish-unfinished | registry-stale | probe-errored
 */

const { execFileSync } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

const { compareValeVersions } = require("./vale-release.cjs");

const RELEASE_WORKFLOW = "release-vale.yml";
const DETECT_SCRIPT = join(__dirname, "vale-upgrade-detect.cjs");
const MANIFEST_PATH = join(__dirname, "vale-manifest.json");

const MINUTE = 60 * 1000;
const SECOND = 1000;

const DEFAULTS = {
  timeoutMs: 25 * MINUTE,
  pollMs: 30 * SECOND,
  attempts: 5,
  intervalMs: 60 * SECOND,
  callTimeoutMs: 60 * SECOND,
};

function setOutput(key, value, env = process.env) {
  const file = env.GITHUB_OUTPUT;
  if (file) {
    appendFileSync(file, `${key}=${value}\n`);
  }
}

function parseArgs(argv) {
  const read = (name, fallback, scale = 1) => {
    const at = argv.indexOf(name);
    if (at === -1) {
      return typeof fallback === "number" ? fallback * scale : fallback;
    }
    const value = argv[at + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${name} needs a value`);
    }
    if (typeof fallback === "number") {
      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) {
        throw new Error(`${name} needs a positive number, got ${value}`);
      }
      return number * scale;
    }
    return value;
  };
  return {
    workflow: read("--workflow", RELEASE_WORKFLOW),
    timeoutMs: read("--timeout-minutes", DEFAULTS.timeoutMs / MINUTE, MINUTE),
    pollMs: read("--poll-seconds", DEFAULTS.pollMs / SECOND, SECOND),
    attempts: read("--attempts", DEFAULTS.attempts),
    intervalMs: read(
      "--interval-seconds",
      DEFAULTS.intervalMs / SECOND,
      SECOND
    ),
    callTimeoutMs: read(
      "--call-timeout-seconds",
      DEFAULTS.callTimeoutMs / SECOND,
      SECOND
    ),
  };
}

/**
 * What a call that hit its `timeout` looks like, so the message says so
 * rather than repeating the signal name. Node reports it as ETIMEDOUT on the
 * error and kills the child with SIGTERM; either alone is enough.
 */
const timedOut = (error) =>
  error.code === "ETIMEDOUT" || error.signal === "SIGTERM";

/**
 * `gh` as an argv array, never through a shell. A non-zero exit becomes a
 * thrown Error carrying stderr, which the poll loop treats as "not yet
 * registered": one rate-limited or 5xx'd call in fifty polls must not end the
 * wait, let alone the run.
 *
 * BOUNDED PER CALL, not only between calls. The 25-minute deadline is checked
 * after each poll returns, so a single call that HANGS (a stalled TLS
 * handshake, a DNS lookup that never answers) would otherwise sit on the
 * runner until GitHub's six-hour job timeout, well past every bound this
 * script advertises. A call past `timeoutMs` is killed and thrown, and from
 * there it is an ordinary failed call: logged, polled again, exit 0. The
 * bound lives here and not on the step as `timeout-minutes`, because a step
 * timeout FAILS the check, which is the one outcome this script must never
 * produce over a race it did not cause.
 */
function runGh(
  args,
  { timeoutMs = DEFAULTS.callTimeoutMs, command = "gh" } = {}
) {
  try {
    return execFileSync(command, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: timeoutMs,
    });
  } catch (error) {
    const detail = timedOut(error)
      ? `timed out after ${timeoutMs / SECOND} s`
      : error.stderr?.toString().trim() || error.message;
    throw new Error(`${command} ${args.join(" ")} failed: ${detail}`);
  }
}

/**
 * The detect script in a child process rather than in-process, for two
 * reasons: its stderr passes straight through, so "see the error above" in the
 * log is literally true; and its own $GITHUB_OUTPUT writes stay out of THIS
 * step's outputs, which would otherwise pick up a stray `update=false`.
 *
 * Bounded per call for the same reason as runGh: the six registry reads
 * inside it are network calls, and a hung one must count as a failed probe
 * rather than stall the attempt loop.
 */
function probeRegistry({
  timeoutMs = DEFAULTS.callTimeoutMs,
  script = DETECT_SCRIPT,
} = {}) {
  const env = { ...process.env };
  delete env.GITHUB_OUTPUT;
  try {
    const stdout = execFileSync(process.execPath, [script, "--json"], {
      encoding: "utf8",
      env,
      stdio: ["ignore", "pipe", "inherit"],
      timeout: timeoutMs,
    });
    return JSON.parse(stdout.trim());
  } catch (error) {
    if (timedOut(error)) {
      throw new Error(
        `the registry probe timed out after ${timeoutMs / SECOND} s`
      );
    }
    throw error;
  }
}

/**
 * The Vale release the checked-out manifest records. On a push the checkout
 * is GITHUB_SHA, so this is the release whose publish this run waited for.
 */
function readManifestVersion(path = MANIFEST_PATH) {
  const { valeVersion } = JSON.parse(readFileSync(path, "utf8"));
  if (typeof valeVersion !== "string" || valeVersion === "") {
    throw new TypeError(`${path} records no valeVersion`);
  }
  return valeVersion;
}

/** `3.29.0-20261202071030` -> `3.29.0`: the upstream release inside a stamp. */
const stampBase = (stamped) => String(stamped).split("-")[0];

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `gh run list --json status,conclusion` as a list of {status, conclusion}. */
function parseRuns(stdout) {
  const runs = JSON.parse(stdout.trim() || "[]");
  if (!Array.isArray(runs)) {
    throw new TypeError(`gh run list returned ${typeof runs}, not an array`);
  }
  return runs.map(({ status, conclusion }) => ({
    status: status ?? "",
    conclusion: conclusion ?? "",
  }));
}

const describeRuns = (runs) =>
  runs.map((run) => `${run.status}/${run.conclusion || "-"}`).join("; ");

/**
 * Hold until every `Release Vale` run for `sha` has concluded.
 *
 * Resolves to `{ outcome: "succeeded" | "failed" | "timeout", runs }`, never
 * rejects on a `gh` failure: a failed call is logged and polled again exactly
 * like "not yet registered", and a call that fails until the deadline is a
 * timeout. The run list can lag the push by a few seconds, so an empty answer
 * is also "not yet".
 */
async function waitForReleaseRun({
  sha,
  workflow = RELEASE_WORKFLOW,
  timeoutMs = DEFAULTS.timeoutMs,
  intervalMs = DEFAULTS.pollMs,
  runGh: gh = runGh,
  sleep = sleepFor,
  log = (line) => console.log(line),
  now = Date.now,
}) {
  if (!sha) {
    throw new Error("waitForReleaseRun needs the commit sha to look for");
  }
  const deadline = now() + timeoutMs;
  let runs = [];
  let lastError;

  for (;;) {
    let state;
    try {
      runs = parseRuns(
        gh([
          "run",
          "list",
          "--workflow",
          workflow,
          "--event",
          "push",
          "--commit",
          sha,
          "--json",
          "status,conclusion",
        ])
      );
      lastError = undefined;
      state = runs.length === 0 ? "not yet registered" : describeRuns(runs);
    } catch (error) {
      runs = [];
      lastError = error;
      state = `${error.message}; treating as not yet registered`;
    }

    if (
      !lastError &&
      runs.length > 0 &&
      runs.every((run) => run.status === "completed")
    ) {
      const outcome = runs.every((run) => run.conclusion === "success")
        ? "succeeded"
        : "failed";
      return { outcome, runs };
    }

    if (now() >= deadline) {
      return {
        outcome: "timeout",
        runs,
        detail: lastError
          ? `the last gh call failed: ${lastError.message}`
          : runs.length === 0
            ? "no run found"
            : describeRuns(runs),
      };
    }

    log(
      `Release Vale for ${sha}: ${state}; retrying in ${intervalMs / SECOND} s.`
    );
    await sleep(intervalMs);
  }
}

/**
 * Hold until the registry serves a newer set than the pins, and, when
 * `expectedVersion` is given, one whose base version is that release or later.
 * A newer set at an EARLIER version (an intermediate release published before
 * this one, while the pins were further behind) is not what this run is for,
 * and counts as "not yet" like an answer of "current". A set already past it
 * (a later manifest bump that published first) counts as reached.
 *
 * Resolves to `{ outcome: "ahead" | "stale" | "probe-errored", ... }`. "stale"
 * means at least one probe answered and no answer was the set waited for;
 * "probe-errored" means no probe answered at all, which is a different fact
 * and is reported as one.
 */
async function waitForRegistry({
  expectedVersion,
  attempts = DEFAULTS.attempts,
  intervalMs = DEFAULTS.intervalMs,
  probe = probeRegistry,
  sleep = sleepFor,
  log = (line) => console.log(line),
}) {
  let answered = 0;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const comparison = await probe();
      answered += 1;
      const reached =
        expectedVersion === undefined ||
        compareValeVersions(stampBase(comparison.upstream), expectedVersion) >=
          0;
      if (comparison.ahead === true && reached) {
        log(
          `The registry serves a newer set than the pins${expectedVersion === undefined ? "" : `, at Vale ${expectedVersion}`}: ${JSON.stringify(comparison)}`
        );
        return { outcome: "ahead", comparison, attempt };
      }
      log(
        comparison.ahead === true
          ? `The registry serves a newer set than the pins, but not yet Vale ${expectedVersion} (attempt ${attempt} of ${attempts}): ${JSON.stringify(comparison)}`
          : `The registry still serves the pinned version (attempt ${attempt} of ${attempts}): ${JSON.stringify(comparison)}`
      );
    } catch (error) {
      log(
        `The registry probe failed (attempt ${attempt} of ${attempts}): ${error.message}`
      );
    }
    if (attempt < attempts) {
      log(`Retrying in ${intervalMs / SECOND} s.`);
      await sleep(intervalMs);
    }
  }
  return {
    outcome: answered === 0 ? "probe-errored" : "stale",
    attempts,
    answered,
  };
}

async function main({
  argv = process.argv.slice(2),
  env = process.env,
  runGh: gh = runGh,
  probe = probeRegistry,
  sleep = sleepFor,
  log = (line) => console.log(line),
  now = Date.now,
  manifestVersion = readManifestVersion,
} = {}) {
  const options = parseArgs(argv);
  const finish = (ready, outcome) => {
    setOutput("ready", String(ready), env);
    setOutput("outcome", outcome, env);
    return { ready, outcome };
  };

  const event = env.GITHUB_EVENT_NAME;
  if (event !== "push") {
    log(
      `A ${event ?? "local"} run has no Release Vale run to wait for; detect runs against whatever the registry serves.`
    );
    return finish(true, "skipped");
  }

  const sha = env.GITHUB_SHA;
  if (!sha) {
    throw new Error("GITHUB_SHA must be set on a push");
  }
  const expectedVersion = manifestVersion();

  // The per-call bound reaches the real runners through a second argument an
  // injected fake is free to ignore.
  const call = { timeoutMs: options.callTimeoutMs };
  const release = await waitForReleaseRun({
    sha,
    workflow: options.workflow,
    timeoutMs: options.timeoutMs,
    intervalMs: options.pollMs,
    runGh: (args) => gh(args, call),
    sleep,
    log,
    now,
  });
  if (release.outcome === "failed") {
    log(
      `::warning::the Release Vale run for ${sha} did not succeed (${describeRuns(release.runs)}); nothing to upgrade to yet. The daily schedule will retry once a publish lands.`
    );
    return finish(false, "publish-failed");
  }
  if (release.outcome === "timeout") {
    log(
      `::warning::gave up waiting for the Release Vale run for ${sha} after ${options.timeoutMs / MINUTE} minutes (${release.detail}). The daily schedule will retry.`
    );
    return finish(false, "publish-unfinished");
  }
  log(`Release Vale succeeded for ${sha}.`);

  const registry = await waitForRegistry({
    expectedVersion,
    attempts: options.attempts,
    intervalMs: options.intervalMs,
    probe: () => probe(call),
    sleep,
    log,
  });
  if (registry.outcome === "ahead") {
    return finish(true, "ahead");
  }
  if (registry.outcome === "stale") {
    log(
      `::warning::no probe in ${registry.attempts} attempts after the publish succeeded reported a newer set than the pins at or past Vale ${expectedVersion}, the version this commit's manifest records; each attempt is logged above with its result. The daily schedule will retry.`
    );
    return finish(false, "registry-stale");
  }
  log(
    `::warning::every one of ${registry.attempts} registry probes failed after the publish succeeded; the detect step runs the same read next and fails the run if it persists.`
  );
  return finish(true, "probe-errored");
}

/**
 * The last line of the "always exit 0" guarantee. A wait that cannot run
 * (a malformed flag, GITHUB_SHA missing on a push, anything main() throws)
 * must not also suppress the upgrade, so the detect step is told to go ahead,
 * which is the behaviour before the wait existed, and the failure is a
 * warning in the log. Exported so the test can drive it without spawning;
 * the spawn test covers the wiring below.
 */
function recover(error, { env = process.env, log = console.log } = {}) {
  log(
    `::warning::vale-upgrade-wait failed: ${error.message}; running detect without waiting.`
  );
  try {
    setOutput("ready", "true", env);
    setOutput("outcome", "wait-errored", env);
  } catch (outputError) {
    // An unwritable $GITHUB_OUTPUT is the one thing this cannot report
    // through the output; say so and still exit 0.
    log(`::warning::could not write GITHUB_OUTPUT: ${outputError.message}`);
  }
}

// Exported so vale-upgrade-wait.test.cjs can drive each wait with `gh`, the
// probe, and the clock replaced, and main() end to end the same way.
module.exports = {
  DEFAULTS,
  main,
  parseArgs,
  parseRuns,
  probeRegistry,
  readManifestVersion,
  recover,
  runGh,
  waitForRegistry,
  waitForReleaseRun,
};

if (require.main === module) {
  main().catch((error) => recover(error));
}
