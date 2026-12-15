// SPDX-License-Identifier: MIT
"use strict";

/**
 * Tests for vale-upgrade-detect.cjs — the consumer half of the Vale pipeline.
 *
 * The state worth guarding against here is not "we missed a release". It is
 * "we upgraded into a release that is not all there": a platform upstream has
 * not published, whose pin 404s on machines other than this one, or a binary
 * whose grammars belong to another release.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const { baseVersion, collectPins, main } = require("./vale-upgrade-detect.cjs");

const MANIFEST = { upstream: { repository: "errata-ai/vale" } };

const PLATFORMS = [
  "@vale-cli/vale-darwin-arm64",
  "@vale-cli/vale-darwin-x64",
  "@vale-cli/vale-linux-arm64",
  "@vale-cli/vale-linux-x64",
  "@vale-cli/vale-win32-arm64",
  "@vale-cli/vale-win32-x64",
];

const GRAMMARS = "@taskless/vale-grammars";

/** A consistent manifest: grammars at `stamped`, binaries at its release. */
const pinnedAt = (stamped) => ({
  dependencies: { [GRAMMARS]: stamped, zod: "^4" },
  optionalDependencies: Object.fromEntries(
    PLATFORMS.map((name) => [name, stamped.split("-")[0]])
  ),
});

/**
 * An npm whose newest grammars are `stamped`, and where upstream has published
 * `binaries` (that release by default) for every platform not in `missing`.
 */
const npm =
  (stamped, { binaries = [stamped.split("-")[0]], missing = [] } = {}) =>
  async (name) => {
    if (name === GRAMMARS) {
      return { "dist-tags": { latest: stamped }, versions: { [stamped]: {} } };
    }
    assert.ok(PLATFORMS.includes(name), `unexpected lookup of ${name}`);
    const versions = missing.includes(name) ? [] : binaries;
    return {
      "dist-tags": { latest: versions.at(-1) },
      versions: Object.fromEntries(versions.map((version) => [version, {}])),
    };
  };

const sourcePinnedAt = (version) =>
  `${JSON.stringify(
    {
      name: "@taskless/cli",
      ...pinnedAt(version),
    },
    undefined,
    2
  )}\n`;

/**
 * A capabilities.ts with the declaration `--write` rewrites, plus the kind of
 * neighbour it must not touch: the ast-grep constant, and a docblock naming
 * the old version. The constant carries the BASE version; the stamp stays in
 * package.json.
 */
const CAPABILITIES_AT = (version) =>
  [
    "/** The tier table is a property of {@link VALE_VERSION}'s binary. */",
    `export const VALE_VERSION = "${version}";`,
    "",
    'export const AST_GREP_VERSION = "0.45.3";',
    "",
  ].join("\n");

async function run({
  packageJson,
  packageJsonSource,
  published,
  argv = [],
  release,
  wantNotes = false,
  capabilitiesSource = CAPABILITIES_AT("3.20.0"),
}) {
  const directory = mkdtempSync(join(tmpdir(), "vale-upgrade-test-"));
  const outputPath = join(directory, "github-output");
  const notesPath = join(directory, "release-notes.md");
  const packageJsonPath = join(directory, "package.json");
  if (packageJsonSource !== undefined) {
    writeFileSync(packageJsonPath, packageJsonSource);
  }
  // --write also rewrites VALE_VERSION, so the fixture carries a
  // capabilities.ts of its own. The committed one is never written to here.
  const capabilitiesPath = join(directory, "capabilities.ts");
  writeFileSync(capabilitiesPath, capabilitiesSource);
  const previous = process.env.GITHUB_OUTPUT;
  const tagsFetched = [];
  process.env.GITHUB_OUTPUT = outputPath;
  try {
    const comparison = await main({
      argv: wantNotes ? [...argv, "--notes-out", notesPath] : argv,
      packument: typeof published === "string" ? npm(published) : published,
      releaseFor: async (repository, tag) => {
        tagsFetched.push(`${repository}@${tag}`);
        return release;
      },
      packageJsonPath,
      packageJson,
      capabilitiesPath,
      manifest: MANIFEST,
    });
    const outputs = Object.fromEntries(
      readFileSync(outputPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const at = line.indexOf("=");
          return [line.slice(0, at), line.slice(at + 1)];
        })
    );
    let notesWritten;
    if (wantNotes) {
      try {
        notesWritten = readFileSync(notesPath, "utf8");
      } catch {
        notesWritten = undefined;
      }
    }
    const written =
      packageJsonSource === undefined
        ? undefined
        : readFileSync(packageJsonPath, "utf8");
    const capabilitiesWritten = readFileSync(capabilitiesPath, "utf8");
    return {
      comparison,
      outputs,
      notesWritten,
      tagsFetched,
      written,
      capabilitiesWritten,
    };
  } finally {
    if (previous === undefined) {
      delete process.env.GITHUB_OUTPUT;
    } else {
      process.env.GITHUB_OUTPUT = previous;
    }
    rmSync(directory, { recursive: true, force: true });
  }
}

test("a newer published set is an upgrade", async () => {
  const { outputs } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    published: "3.21.0-20260914010203",
  });

  assert.equal(outputs.update, "true");
  assert.equal(outputs.grammars_version, "3.21.0-20260914010203");
  assert.equal(outputs.pinned_version, "3.20.0-20260907164938");
  // The plain version is what the changelog and the release note talk about.
  assert.equal(outputs.base_version, "3.21.0");
});

test("the pins already matching what is published is a no-op", async () => {
  const { outputs } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    published: "3.20.0-20260907164938",
  });
  assert.equal(outputs.update, "false");
});

/**
 * Two stamps of the SAME upstream Vale version. Ordering by the base version
 * alone would call this equal and never ship a republish — which is a real
 * event here, since a repackaging fix keeps the upstream version and moves only
 * the stamp.
 */
test("a newer stamp of the same Vale version is still an upgrade", async () => {
  const { outputs } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    published: "3.20.0-20260908000000",
  });
  assert.equal(outputs.update, "true");
  assert.equal(outputs.base_version, "3.20.0");
});

/**
 * The failure this script exists to refuse: the grammars are out, and upstream
 * has not published the release for one platform. Pinning it breaks installs
 * there and nowhere else.
 */
test("a platform upstream has not published aborts the upgrade", async () => {
  const source = sourcePinnedAt("3.20.0-20260907164938");
  await assert.rejects(
    run({
      packageJson: JSON.parse(source),
      packageJsonSource: source,
      published: npm("3.21.0-20260914010203", {
        missing: ["@vale-cli/vale-win32-arm64"],
      }),
      argv: ["--write"],
    }),
    /has not published these binaries at 3\.21\.0: @vale-cli\/vale-win32-arm64$/
  );
});

test("upstream ahead of the grammars proposes nothing", async () => {
  const { outputs } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    published: npm("3.20.0-20260907164938", { binaries: ["3.20.0", "3.21.0"] }),
  });
  assert.equal(outputs.update, "false");
});

/** Upstream is two releases ahead, the grammars one: upgrade to the pair. */
test("the upgrade goes to the grammars' release, not upstream's latest", async () => {
  const source = sourcePinnedAt("3.20.0-20260907164938");
  const { outputs, written } = await run({
    packageJson: JSON.parse(source),
    packageJsonSource: source,
    published: npm("3.21.0-20260914010203", {
      binaries: ["3.20.0", "3.21.0", "3.22.0"],
    }),
    argv: ["--write"],
  });
  assert.equal(outputs.base_version, "3.21.0");
  assert.deepEqual(JSON.parse(written), {
    name: "@taskless/cli",
    ...pinnedAt("3.21.0-20260914010203"),
  });
});

test("binary pins that disagree with each other abort", () => {
  const manifest = pinnedAt("3.20.0-20260907164938");
  manifest.optionalDependencies["@vale-cli/vale-linux-x64"] = "3.19.0";
  assert.throws(() => collectPins(manifest), /pins disagree/);
});

test("a grammar pin for another Vale release aborts", () => {
  const manifest = pinnedAt("3.20.0-20260907164938");
  manifest.dependencies[GRAMMARS] = "3.19.0-20260901000817";
  assert.throws(() => collectPins(manifest), /pins disagree/);
});

test("an unstamped grammar pin aborts, because it could never have been published", () => {
  const manifest = pinnedAt("3.20.0-20260907164938");
  manifest.dependencies[GRAMMARS] = "3.20.0";
  assert.throws(() => collectPins(manifest), /not a stamped version/);
});

test("a manifest missing either kind of pin aborts", () => {
  const { dependencies, optionalDependencies } = pinnedAt(
    "3.20.0-20260907164938"
  );
  assert.throws(() => collectPins({ dependencies }), /no @vale-cli\/vale-\*/);
  assert.throws(
    () => collectPins({ optionalDependencies }),
    /no @taskless\/vale-grammars/
  );
});

test("--write moves every pin and nothing else", async () => {
  const { written } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    packageJsonSource: sourcePinnedAt("3.20.0-20260907164938"),
    published: "3.21.0-20260914010203",
    argv: ["--write"],
  });

  assert.deepEqual(JSON.parse(written), {
    name: "@taskless/cli",
    ...pinnedAt("3.21.0-20260914010203"),
  });
});

/**
 * The constant is what `test/engine-version-consistency.test.ts` holds to the
 * pins, so it moves in the same write. It takes the BASE version — the one the
 * binary reports — not the stamped one npm serves, and nothing else in the
 * file moves with it.
 */
test("--write moves VALE_VERSION to the base version, not the stamp", async () => {
  const { capabilitiesWritten } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    packageJsonSource: sourcePinnedAt("3.20.0-20260907164938"),
    published: "3.21.0-20260914010203",
    argv: ["--write"],
  });

  assert.equal(capabilitiesWritten, CAPABILITIES_AT("3.21.0"));
  assert.doesNotMatch(capabilitiesWritten, /20260914010203/);
  assert.match(capabilitiesWritten, /AST_GREP_VERSION = "0\.45\.3"/);
});

test("--write leaves both files alone when the pins are current", async () => {
  const before = sourcePinnedAt("3.20.0-20260907164938");
  const { written, capabilitiesWritten } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    packageJsonSource: before,
    published: "3.20.0-20260907164938",
    argv: ["--write"],
  });

  assert.equal(written, before);
  assert.equal(capabilitiesWritten, CAPABILITIES_AT("3.20.0"));
});

/**
 * The declaration the workflow depends on has moved or been renamed. Failing
 * here is the point: pushing the pins without the constant is exactly the
 * red-by-construction pull request (taskless/cli#368) this rewrite ends.
 */
test("--write fails when VALE_VERSION is not declared exactly once", async () => {
  await assert.rejects(
    run({
      packageJson: pinnedAt("3.20.0-20260907164938"),
      packageJsonSource: sourcePinnedAt("3.20.0-20260907164938"),
      published: "3.21.0-20260914010203",
      argv: ["--write"],
      capabilitiesSource: 'export const AST_GREP_VERSION = "0.45.3";\n',
    }),
    /expected exactly one `export const VALE_VERSION = "…";` declaration, found 0/
  );
});

/**
 * The half of that failure that matters to a tree: when the constant cannot
 * be rewritten, the pins must not have been written either. Both rewrites are
 * computed before either file is touched, so a refused run leaves package.json
 * exactly as it found it rather than bumped without its constant.
 */
test("a refused constant rewrite leaves package.json untouched", async () => {
  const before = sourcePinnedAt("3.20.0-20260907164938");
  const directory = mkdtempSync(join(tmpdir(), "vale-upgrade-atomic-"));
  const packageJsonPath = join(directory, "package.json");
  const capabilitiesPath = join(directory, "capabilities.ts");
  writeFileSync(packageJsonPath, before);
  writeFileSync(
    capabilitiesPath,
    'export const AST_GREP_VERSION = "0.45.3";\n'
  );
  try {
    await assert.rejects(
      main({
        argv: ["--write"],
        packument: npm("3.21.0-20260914010203"),
        packageJsonPath,
        packageJson: pinnedAt("3.20.0-20260907164938"),
        capabilitiesPath,
        manifest: MANIFEST,
      }),
      /found 0/
    );
    assert.equal(readFileSync(packageJsonPath, "utf8"), before);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the changelog is upstream's, fetched by the BASE version's tag", async () => {
  const { notesWritten, tagsFetched } = await run({
    packageJson: pinnedAt("3.20.0-20260907164938"),
    published: "3.21.0-20260914010203",
    release: {
      tag: "v3.21.0",
      notes: "## `doc(...)` selections",
      url: "https://github.com/errata-ai/vale/releases/tag/v3.21.0",
    },
    wantNotes: true,
  });

  // Not the stamped version, which upstream has never heard of, and not a bare
  // `3.21.0`, which is not how Vale tags.
  assert.deepEqual(tagsFetched, ["errata-ai/vale@v3.21.0"]);
  assert.match(notesWritten, /^## Upstream release notes — 3\.21\.0$/m);
  assert.match(notesWritten, /> ## `doc\(\.\.\.\)` selections/);
});

test("base version strips the stamp", () => {
  assert.equal(baseVersion("3.21.0-20260914010203"), "3.21.0");
  assert.throws(() => baseVersion("3.21.0"), /not a stamped version/);
});

/** A repackaging fix moves the grammar stamp alone; the binaries stay put. */
test("--write for a newer stamp of the same release moves only the grammar pin", async () => {
  const source = sourcePinnedAt("3.20.0-20260907164938");
  const { written, capabilitiesWritten } = await run({
    packageJson: JSON.parse(source),
    packageJsonSource: source,
    published: "3.20.0-20260908000000",
    argv: ["--write"],
  });
  assert.equal(
    written,
    source.replace("3.20.0-20260907164938", "3.20.0-20260908000000")
  );
  assert.equal(capabilitiesWritten, CAPABILITIES_AT("3.20.0"));
});
