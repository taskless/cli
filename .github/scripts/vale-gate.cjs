#!/usr/bin/env node
// SPDX-License-Identifier: MIT
"use strict";

/**
 * Publish gate — does upstream's latest Vale still need its grammars published?
 *
 * The first job of release-vale.yml. It compares upstream's latest GitHub
 * release with the versions of `@taskless/vale-grammars` npm already serves, and
 * lists the release's grammar archives with the SHA256 GitHub recorded for each
 * at upload. It downloads nothing and needs no npm credential.
 *
 * WHY THIS BOUNDS THE RUNS. Publishing is not idempotent: every run stamps
 * <valeVersion>-<yyyymmddhhmmss>, a version npm has never seen. The question
 * that can be answered is about the RELEASE, "are there grammars for Vale
 * 3.30.0 yet?", so that is the one asked.
 *
 * Usage:
 *   node .github/scripts/vale-gate.cjs [--force]
 *
 *   --force  publish again even though this release's grammars are out, for a
 *            packaging fix. The new package gets a later stamp.
 *
 * Outputs (appended to $GITHUB_OUTPUT when set):
 *   should_publish  "true" | "false"
 *   vale_version    upstream's latest release, e.g. 3.30.0
 *   modules         JSON `[{ name, sha256 }]`, only when publishing
 */
const { appendFileSync } = require("node:fs");

const { fetchLatestRelease } = require("./release-notes.cjs");
const {
  GRAMMARS_PACKAGE,
  UPSTREAM_REPOSITORY,
  needsPublishing,
  parseReleaseTag,
  planGrammarModules,
} = require("./vale-release.cjs");

const REGISTRY = "https://registry.npmjs.org";

function setOutput(key, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    appendFileSync(file, `${key}=${value}\n`);
  }
}

/** Every version of a package npm serves. */
async function fetchPublishedVersions(packageName) {
  const url = `${REGISTRY}/${packageName.replace("/", "%2F")}`;
  const response = await fetch(url, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`GET ${url} responded ${response.status}`);
  }
  const document = await response.json();
  return Object.keys(document.versions ?? {});
}

async function main({
  argv = process.argv.slice(2),
  latestRelease = fetchLatestRelease,
  published = fetchPublishedVersions,
} = {}) {
  const forced = argv.includes("--force");

  // GitHub's `releases/latest` excludes prereleases and drafts, so a Vale
  // release candidate is never packaged.
  const release = await latestRelease(UPSTREAM_REPOSITORY);
  if (!release) {
    throw new Error(`${UPSTREAM_REPOSITORY} has no published releases`);
  }
  const valeVersion = parseReleaseTag(release.tag);
  const needed = needsPublishing(
    valeVersion,
    await published(GRAMMARS_PACKAGE)
  );
  const shouldPublish = forced || needed;
  setOutput("should_publish", String(shouldPublish));
  setOutput("vale_version", valeVersion);

  if (!shouldPublish) {
    console.log(
      `${GRAMMARS_PACKAGE} is already published for Vale ${valeVersion} or later. Nothing to do.`
    );
    return { shouldPublish, valeVersion };
  }

  const modules = planGrammarModules(release.assets, valeVersion);
  console.log(
    `Publishing ${modules.length} grammars for Vale ${valeVersion}${needed ? "" : " again (--force)"}:`
  );
  for (const { name, sha256 } of modules) {
    console.log(`  ${name.padEnd(12)} ${sha256}`);
  }
  setOutput("modules", JSON.stringify(modules));
  return { shouldPublish, valeVersion, modules };
}

module.exports = { main };

if (require.main === module) {
  main().catch((error) => {
    console.error(`\nvale-gate failed: ${error.message}`);
    process.exitCode = 1;
  });
}
