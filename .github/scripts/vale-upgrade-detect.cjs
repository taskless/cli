#!/usr/bin/env node
// SPDX-License-Identifier: MIT
"use strict";

/**
 * Vale — the CONSUMER half of the vendoring pipeline.
 *
 * TWO PUBLISHERS, ONE RELEASE. A Vale release reaches the CLI as two kinds of
 * package: upstream's binaries, `@vale-cli/vale-<platform>` at the plain
 * version (`3.29.0`), and our build of its grammars, `@taskless/vale-grammars`
 * at `<valeVersion>-<stamp>`. This script asks whether both exist on npm for a
 * newer release and, with `--write`, moves every pin to it, and `VALE_VERSION`
 * in packages/cli/src/rules/capabilities.ts with them.
 *
 * WHY THE GRAMMARS DECIDE THE CANDIDATE. They can only be built once upstream's
 * release exists, so they are the later of the two. Starting from upstream's
 * `latest` would find releases whose grammars are not out yet, and those must
 * not be proposed: the CLI would run a binary with another release's grammars.
 *
 * WHY npm IS THE SOURCE. A pin bumped to a version npm does not serve is a
 * broken install rather than a stale one, so the question is "what can be
 * installed", not "what has been released on GitHub".
 *
 * WHY EVERY PLATFORM IS CHECKED, not one as a representative. A partial set is
 * the one state exact pins cannot tolerate: some platforms resolvable, others
 * not. It fails the run, so the gap is visible. The check is that the version
 * EXISTS, not that it is `latest`, because upstream may already be a release
 * past the grammars.
 *
 * WHY THE COMPARISON IS vale-release.cjs's. Unlike sg-detect.cjs — which keeps
 * its own comparator so an ast-grep oddity cannot surface as an error message
 * about Vale — the grammar versions really are stamped Vale versions, so
 * `compareStampedVersions` is both correct and the one place that already knows
 * a stamp's ordering rules.
 *
 * Usage:
 *   node .github/scripts/vale-upgrade-detect.cjs [--json] [--write] [--notes-out <path>]
 *
 * Outputs (appended to $GITHUB_OUTPUT when set):
 *   update            "true" when a newer release is published in full
 *   grammars_version  the grammar package's newest stamped version
 *   pinned_version    the stamped grammar version currently pinned
 *   base_version      the Vale release inside the newest stamp, which is also
 *                     the version of every upstream binary package
 */

const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const { bumpPins, bumpVersionConstant } = require("./pin-bump.cjs");
const {
  fetchReleaseByTag,
  formatReleaseNotes,
  readNotesOut,
  writeNotesFile,
} = require("./release-notes.cjs");
const {
  assertManifest,
  assertStampedVersion,
  compareStampedVersions,
} = require("./vale-release.cjs");

const PACKAGE_JSON_PATH = join(
  __dirname,
  "..",
  "..",
  "packages",
  "cli",
  "package.json"
);

const MANIFEST_PATH = join(__dirname, "vale-manifest.json");

/**
 * Where `VALE_VERSION` is declared by hand. `--write` moves it with the pins,
 * to the BASE version, because `test/engine-version-consistency.test.ts` holds
 * the two together and a bump that moved only the pins failed Validate before
 * anyone had looked at it (taskless/cli#368).
 */
const CAPABILITIES_PATH = join(
  __dirname,
  "..",
  "..",
  "packages",
  "cli",
  "src",
  "rules",
  "capabilities.ts"
);

const VERSION_CONSTANT = "VALE_VERSION";

const GRAMMARS_PACKAGE = "@taskless/vale-grammars";

/**
 * What counts as a pin of each kind. Each is used BOTH to enumerate the pins
 * and to rewrite them, so the two cannot drift apart. The trailing hyphen
 * excludes `@vale-cli/vale`, upstream's JavaScript wrapper, which the CLI does
 * not use.
 */
const BINARY_PATTERN = /^@vale-cli\/vale-/;
const GRAMMARS_PATTERN = /^@taskless\/vale-grammars$/;

const REGISTRY = "https://registry.npmjs.org";

function setOutput(key, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    appendFileSync(file, `${key}=${value}\n`);
  }
}

/**
 * The binary pins, the grammar pin, and the one Vale release they all name.
 *
 * Disagreement is an error for the same reason it is in sg-detect.cjs: the
 * platform packages are selected by optional dependency, so pins that disagree
 * are a different Vale on one platform than on the others. There is no version
 * this script could honestly report for that state, and picking the highest
 * would paper over exactly the drift worth surfacing.
 */
function collectPins(packageJson) {
  const binaries = new Map();
  let grammars;
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
  ]) {
    for (const [name, range] of Object.entries(packageJson[field] ?? {})) {
      if (BINARY_PATTERN.test(name)) {
        binaries.set(name, range);
      } else if (GRAMMARS_PATTERN.test(name)) {
        grammars = range;
      }
    }
  }
  if (binaries.size === 0) {
    throw new Error(
      "packages/cli/package.json declares no @vale-cli/vale-* dependency"
    );
  }
  if (grammars === undefined) {
    throw new Error(
      `packages/cli/package.json declares no ${GRAMMARS_PACKAGE} dependency`
    );
  }
  const base = baseVersion(grammars);
  if ([...binaries.values()].some((version) => version !== base)) {
    const detail = [...binaries, [GRAMMARS_PACKAGE, grammars]]
      .map(([name, range]) => `${name}@${range}`)
      .sort()
      .join(", ");
    throw new Error(
      `the Vale pins disagree, so there is no single version to upgrade from: ${detail}`
    );
  }
  return { binaries, grammars, base };
}

/** A package's npm document: every published version, and the dist-tags. */
async function fetchPackument(packageName) {
  const url = `${REGISTRY}/${packageName.replace("/", "%2F")}`;
  const response = await fetch(url, {
    headers: {
      accept: "application/vnd.npm.install-v1+json",
      "user-agent": "taskless-vale-upgrade-detect",
    },
  });
  if (!response.ok) {
    throw new Error(`GET ${url} responded ${response.status}`);
  }
  return response.json();
}

/** What `npm install @taskless/vale-grammars` would resolve to today. */
async function resolveGrammars(packument) {
  const document = await packument(GRAMMARS_PACKAGE);
  const latest = document["dist-tags"]?.latest;
  if (typeof latest !== "string") {
    throw new TypeError(`${GRAMMARS_PACKAGE} has no dist-tags.latest on npm`);
  }
  return assertStampedVersion(latest);
}

/** Refuse a release that upstream has not published for every platform. */
async function assertBinariesPublished(names, version, packument) {
  const published = await Promise.all(
    names.map(async (name) =>
      Object.hasOwn((await packument(name)).versions ?? {}, version)
    )
  );
  const missing = names.filter((_, index) => !published[index]);
  if (missing.length > 0) {
    throw new Error(
      `the grammars for Vale ${version} are published, but upstream has not published these binaries at ${version}: ${missing.join(", ")}`
    );
  }
}

/** `3.21.0-20260914012345` -> `3.21.0`, the release upstream actually tagged. */
function baseVersion(stamped) {
  return assertStampedVersion(stamped).split("-")[0];
}

async function main({
  argv = process.argv.slice(2),
  packument = fetchPackument,
  releaseFor = fetchReleaseByTag,
  packageJsonPath = PACKAGE_JSON_PATH,
  packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")),
  capabilitiesPath = CAPABILITIES_PATH,
  manifest = assertManifest(JSON.parse(readFileSync(MANIFEST_PATH, "utf8"))),
} = {}) {
  const json = argv.includes("--json");
  const write = argv.includes("--write");
  const notesOut = readNotesOut(argv);
  if (json && (write || notesOut)) {
    throw new Error(
      "--json prints the comparison and nothing else; it cannot be combined with --write or --notes-out"
    );
  }
  const log = json ? () => {} : (line) => console.log(line);

  const { binaries, grammars: pinned, base: from } = collectPins(packageJson);
  const upstream = await resolveGrammars(packument);
  const ahead = compareStampedVersions(upstream, pinned) > 0;
  // The release upstream actually tagged: the version of every binary package,
  // what the constant records, and what the changelog is fetched by.
  const base = baseVersion(upstream);
  if (ahead) {
    await assertBinariesPublished([...binaries.keys()].sort(), base, packument);
  }

  log(`pinned grammars: ${pinned}   published latest: ${upstream}`);
  log(
    ahead
      ? `Vale ${base} is published in full. Move every Vale pin together.`
      : "The pins are current with what is published. Nothing to do."
  );

  const comparison = { pinned, upstream, ahead };
  if (json) {
    console.log(JSON.stringify(comparison));
  }

  // BOTH rewrites are computed before EITHER file is written, so a refused
  // rewrite (a pin the pattern cannot reach, a constant declaration that has
  // moved) leaves the two files on disk either both bumped or both untouched.
  // A `--write` run by hand that fails therefore leaves a clean tree, not a
  // package.json that moved without its constant.
  if (write && ahead) {
    const source = readFileSync(packageJsonPath, "utf8");
    const grammarBump = bumpPins(source, {
      pattern: GRAMMARS_PATTERN,
      from: pinned,
      to: upstream,
    });
    const binaryBump = bumpPins(grammarBump.source, {
      pattern: BINARY_PATTERN,
      from,
      to: base,
    });
    if (grammarBump.count !== 1 || binaryBump.count !== binaries.size) {
      throw new Error(
        `expected to rewrite ${binaries.size} binary pins and 1 grammar pin, rewrote ${binaryBump.count} and ${grammarBump.count}`
      );
    }

    // The constant carries the version the BINARY reports. Rewritten in the
    // same run as the pins so the bot commit is self-consistent: a missing
    // declaration throws here, before anything is written, rather than failing
    // Validate later.
    const { source: constants, from: oldConstant } = bumpVersionConstant(
      readFileSync(capabilitiesPath, "utf8"),
      { name: VERSION_CONSTANT, to: base }
    );

    writeFileSync(packageJsonPath, binaryBump.source);
    writeFileSync(capabilitiesPath, constants);
    log(
      `Rewrote ${binaryBump.count} binary pins to ${base} and the grammar pin to ${upstream} in ${packageJsonPath}.`
    );
    log(
      `Rewrote ${VERSION_CONSTANT} in ${capabilitiesPath}: ${oldConstant} -> ${base}.`
    );
  }

  // The changelog a reviewer wants is UPSTREAM's, not ours. Our stamp says when
  // the grammars were packaged; `v<base>` is the release whose behaviour
  // changes.
  if (notesOut && ahead) {
    const release = await releaseFor(manifest.upstream.repository, `v${base}`);
    writeNotesFile(
      notesOut,
      formatReleaseNotes({
        repository: manifest.upstream.repository,
        version: base,
        release,
      })
    );
    log(`Wrote the upstream release notes to ${notesOut}.`);
  }

  setOutput("update", String(ahead));
  setOutput("grammars_version", upstream);
  setOutput("pinned_version", pinned);
  setOutput("base_version", base);
  return comparison;
}

module.exports = { baseVersion, collectPins, main };

if (require.main === module) {
  main().catch((error) => {
    console.error(`\nvale-upgrade-detect failed: ${error.message}`);
    process.exitCode = 1;
  });
}
