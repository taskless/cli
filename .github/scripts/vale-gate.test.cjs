// SPDX-License-Identifier: MIT
"use strict";

/**
 * Tests for vale-gate.cjs. This decision is what stands between the daily
 * schedule and a new package every day, and nobody reviews it at run time, so
 * both directions are covered: publishing when it should not, and not
 * publishing when it should. GitHub and npm are stubbed throughout.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const { main } = require("./vale-gate.cjs");

const DIGEST = "a".repeat(64);
const GO = { name: "grammar-go.zip", digest: `sha256:${DIGEST}` };
const BINARY = {
  name: "vale_3.30.0_Linux_64-bit.tar.gz",
  digest: `sha256:${DIGEST}`,
};
const PUBLISHED = ["3.28.1-20261130081000", "3.29.0-20261202070856"];

async function run({
  tag = "v3.30.0",
  assets = [GO, BINARY],
  published = PUBLISHED,
  argv = [],
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), "vale-gate-"));
  const outputFile = join(directory, "output");
  const previous = process.env.GITHUB_OUTPUT;
  process.env.GITHUB_OUTPUT = outputFile;
  try {
    const plan = await main({
      argv,
      latestRelease: async (repository) => {
        assert.equal(repository, "vale-cli/vale");
        return { tag, assets };
      },
      published: async (name) => {
        assert.equal(name, "@taskless/vale-grammars");
        return published;
      },
    });
    return { plan, output: readFileSync(outputFile, "utf8") };
  } finally {
    if (previous === undefined) delete process.env.GITHUB_OUTPUT;
    else process.env.GITHUB_OUTPUT = previous;
    rmSync(directory, { recursive: true, force: true });
  }
}

test("a new upstream release is published, with its recorded digests", async () => {
  const { output } = await run();
  assert.equal(
    output,
    [
      "should_publish=true",
      "vale_version=3.30.0",
      `modules=[{"name":"go","sha256":"${DIGEST}"}]`,
      "",
    ].join("\n")
  );
});

test("a release whose grammars are out publishes nothing", async () => {
  const { output } = await run({ tag: "v3.29.0" });
  assert.equal(output, "should_publish=false\nvale_version=3.29.0\n");
});

test("upstream falling back to an older release publishes nothing", async () => {
  const { plan } = await run({ tag: "v3.28.2" });
  assert.equal(plan.shouldPublish, false);
});

test("--force republishes a release for a packaging fix", async () => {
  const { plan } = await run({ tag: "v3.29.0", argv: ["--force"] });
  assert.equal(plan.shouldPublish, true);
  assert.deepEqual(plan.modules, [{ name: "go", sha256: DIGEST }]);
});

test("an asset with no recorded digest aborts", async () => {
  await assert.rejects(
    run({ assets: [GO, { name: "grammar-css.zip" }] }),
    /grammar-css\.zip has no recorded sha256/
  );
});

test("a release with no grammar archives aborts", async () => {
  await assert.rejects(
    run({ assets: [BINARY] }),
    /publishes no grammar-\*\.zip assets/
  );
});
