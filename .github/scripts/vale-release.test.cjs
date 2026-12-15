// SPDX-License-Identifier: MIT
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  PLACEHOLDER_VERSION,
  applyStamp,
  assertChecksum,
  assertGrammarModules,
  assertStampedVersion,
  assertWasmModule,
  baseVersion,
  compareStampedVersions,
  compareValeVersions,
  formatStampTimestamp,
  grammarDownloadUrl,
  grammarMember,
  needsPublishing,
  parseReleaseTag,
  parseValeVersion,
  planGrammarModules,
  rangeMatches,
  stampVersion,
} = require("./vale-release.cjs");

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);

/** Release assets as the GitHub releases API lists them for a new upstream. */
function releaseAssets(version) {
  return [
    {
      name: `vale_${version}_Linux_64-bit.tar.gz`,
      digest: `sha256:${DIGEST_B}`,
    },
    { name: "grammar-rust.zip", digest: `sha256:${DIGEST_A}` },
    { name: "grammar-go.zip", digest: `sha256:${DIGEST_B}` },
  ];
}

// ---------------------------------------------------------------------------
// Version parsing and stamping
// ---------------------------------------------------------------------------

test("parseValeVersion: accepts a plain version, rejects a stamped one", () => {
  assert.deepEqual(parseValeVersion("3.17.1"), {
    major: 3,
    minor: 17,
    patch: 1,
  });
  assert.throws(() => parseValeVersion("3.17.1-20260806120000"), /plain Vale/);
  assert.throws(() => parseValeVersion("v3.17.1"), /plain Vale/);
  assert.throws(() => parseValeVersion("3.17"), /plain Vale/);
  assert.throws(() => parseValeVersion(undefined), /plain Vale/);
});

test("parseReleaseTag: strips the upstream v prefix", () => {
  assert.equal(parseReleaseTag("v3.17.1"), "3.17.1");
  assert.equal(parseReleaseTag("3.17.1"), "3.17.1");
  assert.throws(() => parseReleaseTag("v3.17"), /plain Vale/);
});

test("formatStampTimestamp: 14 UTC digits, no separators", () => {
  assert.equal(
    formatStampTimestamp(new Date("2026-08-06T12:00:00.000Z")),
    "20260806120000"
  );
  // A non-UTC input is still stamped in UTC.
  assert.equal(
    formatStampTimestamp(new Date("2026-08-06T12:00:00.000+02:00")),
    "20260806100000"
  );
  assert.throws(() => formatStampTimestamp("2026-08-06"), TypeError);
  assert.throws(() => formatStampTimestamp(new Date("nope")), TypeError);
});

test("stampVersion: produces <valeVersion>-<yyyymmddhhmmss>", () => {
  assert.equal(
    stampVersion("3.17.1", new Date("2026-08-06T12:00:00Z")),
    "3.17.1-20260806120000"
  );
});

test("stampVersion: a bare Vale version can never be produced", () => {
  // Every stamp carries a timestamp, so the output always contains a `-`.
  for (const iso of [
    "2026-01-01T00:00:00Z",
    "2026-08-06T12:34:56Z",
    "2099-12-31T23:59:59Z",
  ]) {
    const version = stampVersion("3.17.1", new Date(iso));
    assert.notEqual(version, "3.17.1");
    assert.match(version, /^3\.17\.1-\d{14}$/);
  }
  // And the assertion itself refuses a bare version outright.
  assert.throws(() => assertStampedVersion("3.17.1"), /not a stamped version/);
});

test("assertStampedVersion: rejects a leading-zero timestamp", () => {
  // A leading zero makes semver treat the identifier as alphanumeric, which
  // would compare lexically and break monotonic ordering.
  assert.throws(
    () => assertStampedVersion("3.17.1-02608061200000"),
    /leading zero/
  );
});

test("assertStampedVersion: rejects a timestamp that is not a real date", () => {
  assert.throws(
    () => assertStampedVersion("3.17.1-20261340120000"),
    /not a real UTC date/
  );
});

test("assertStampedVersion: rejects other prerelease shapes", () => {
  assert.throws(
    () => assertStampedVersion("3.17.1-taskless.1"),
    /not a stamped version/
  );
  assert.throws(
    () => assertStampedVersion("3.17.1-2026080612000"),
    /not a stamped version/
  );
  assert.throws(
    () => assertStampedVersion("3.17.1+20260806120000"),
    /not a stamped version/
  );
});

test("assertStampedVersion: the timestamp stays a safe integer", () => {
  const version = assertStampedVersion("3.17.1-20260806120000");
  const timestamp = Number(version.split("-")[1]);
  assert.ok(Number.isSafeInteger(timestamp));
});

// ---------------------------------------------------------------------------
// Ordering (task 4.3)
// ---------------------------------------------------------------------------

test("compareStampedVersions: two runs produce ordered versions", () => {
  const earlier = stampVersion("3.17.1", new Date("2026-08-06T12:00:00Z"));
  const later = stampVersion("3.17.1", new Date("2026-08-06T12:00:01Z"));
  assert.equal(compareStampedVersions(earlier, later), -1);
  assert.equal(compareStampedVersions(later, earlier), 1);
  assert.equal(compareStampedVersions(later, later), 0);
});

test("compareStampedVersions: a newer Vale version outranks any timestamp", () => {
  assert.equal(
    compareStampedVersions("3.17.1-29991231235959", "3.17.2-20260101000000"),
    -1
  );
});

test("compareValeVersions orders numerically", () => {
  assert.equal(compareValeVersions("3.17.1", "3.17.2"), -1);
  assert.equal(compareValeVersions("3.18.0", "3.17.9"), 1);
  assert.equal(compareValeVersions("3.17.10", "3.17.9"), 1);
  assert.equal(compareValeVersions("3.17.1", "3.17.1"), 0);
});

test("baseVersion strips the stamp and refuses a bare version", () => {
  assert.equal(baseVersion("3.21.0-20260914010203"), "3.21.0");
  assert.throws(() => baseVersion("3.21.0"), /not a stamped version/);
});

test("needsPublishing: only a release newer than everything published", () => {
  const published = [
    "0.0.0-stage",
    "3.28.1-20261130081000",
    "3.29.0-20261202070856",
  ];
  assert.equal(needsPublishing("3.30.0", published), true);
  assert.equal(needsPublishing("3.29.0", published), false);
  // Upstream withdrew 3.29.0 and `latest` fell back to a release we skipped:
  // publishing it would move npm's `latest` tag backwards.
  assert.equal(needsPublishing("3.28.2", published), false);
  assert.equal(needsPublishing("3.29.0", []), true);
});

// ---------------------------------------------------------------------------
// Range resolution
// ---------------------------------------------------------------------------

test("rangeMatches: a caret or tilde range over the Vale version matches nothing", () => {
  const version = "3.17.1-20260806120000";
  assert.equal(rangeMatches("^3.17.1", version), false);
  assert.equal(rangeMatches("~3.17.1", version), false);
  assert.equal(rangeMatches("^3.0.0", version), false);
  assert.equal(rangeMatches("~3.17.0", version), false);
});

test("rangeMatches: only the literal exact version resolves", () => {
  const version = "3.17.1-20260806120000";
  assert.equal(rangeMatches(version, version), true);
  assert.equal(rangeMatches("3.17.1", version), false);
  assert.equal(rangeMatches("3.17.1-20260806120001", version), false);
});

test("rangeMatches: plain versions keep ordinary caret/tilde semantics", () => {
  // The contrast that makes the prerelease exclusion above meaningful: the same
  // ranges do match when the version carries no prerelease.
  assert.equal(rangeMatches("^3.17.1", "3.18.0"), true);
  assert.equal(rangeMatches("~3.17.1", "3.17.9"), true);
  assert.equal(rangeMatches("~3.17.1", "3.18.0"), false);
  assert.equal(rangeMatches("^3.17.1", "4.0.0"), false);
  assert.equal(rangeMatches("^3.17.1", "3.17.0"), false);
});

test("rangeMatches: caret below 1.0.0 narrows the way semver narrows it", () => {
  // `^0.y.z` pins the minor; `^0.0.z` pins everything.
  assert.equal(rangeMatches("^0.2.1", "0.2.9"), true);
  assert.equal(rangeMatches("^0.2.1", "0.3.0"), false);
  assert.equal(rangeMatches("^0.0.1", "0.0.1"), true);
  assert.equal(rangeMatches("^0.0.1", "0.0.2"), false);
  assert.equal(rangeMatches("^0.0.1", "0.1.0"), false);
});

test("applyStamp: replaces the placeholder and re-stamps a stamped package", () => {
  const stamped = applyStamp(
    { name: "@taskless/vale-grammars", version: PLACEHOLDER_VERSION },
    "3.17.1-20260806120000"
  );
  assert.equal(stamped.version, "3.17.1-20260806120000");
  assert.equal(
    applyStamp(stamped, "3.17.1-20260806120001").version,
    "3.17.1-20260806120001"
  );
});

test("applyStamp: refuses a package.json carrying an unexpected version", () => {
  assert.throws(
    () => applyStamp({ version: "1.2.3" }, "3.17.1-20260806120000"),
    /not a stamped version/
  );
});

// ---------------------------------------------------------------------------
// Digests and grammars
// ---------------------------------------------------------------------------

test("assertChecksum: a matching digest succeeds", () => {
  assert.equal(
    assertChecksum({ asset: "a.tar.gz", expected: DIGEST_A, actual: DIGEST_A }),
    true
  );
  // Case is normalized on both sides.
  assert.equal(
    assertChecksum({
      asset: "a.tar.gz",
      expected: DIGEST_A.toUpperCase(),
      actual: DIGEST_A,
    }),
    true
  );
});

test("assertChecksum: a mismatched digest aborts", () => {
  assert.throws(
    () =>
      assertChecksum({
        asset: "vale_3.17.1_Linux_64-bit.tar.gz",
        expected: DIGEST_A,
        actual: DIGEST_B,
      }),
    /sha256 mismatch for vale_3\.17\.1_Linux_64-bit\.tar\.gz[\S\s]*Refusing to package or publish/
  );
});

test("assertChecksum: an absent recorded digest aborts", () => {
  assert.throws(
    () => assertChecksum({ asset: "a.tar.gz", actual: DIGEST_A }),
    /no recorded sha256/
  );
});

test("assertGrammarModules: refuses a list that could leave the package", () => {
  const good = [{ name: "go", sha256: DIGEST_A }];
  assert.equal(assertGrammarModules(good), good);
  assert.throws(() => assertGrammarModules([]), /non-empty/);
  for (const name of ["../go", "a/b", "", ".hidden", "Go"]) {
    assert.throws(
      () => assertGrammarModules([{ name, sha256: DIGEST_A }]),
      /not a valid grammar name/
    );
  }
  assert.throws(
    () => assertGrammarModules([{ name: "go", sha256: "abc" }]),
    /not 64 lowercase hex/
  );
  assert.throws(
    () => assertGrammarModules([...good, ...good]),
    /more than once/
  );
});

test("grammar locations are built from the release and the name", () => {
  assert.equal(
    grammarDownloadUrl("3.29.0", "go"),
    "https://github.com/vale-cli/vale/releases/download/v3.29.0/grammar-go.zip"
  );
  assert.equal(
    grammarMember("go"),
    "grammar-go/styles/config/grammars/go.wasm"
  );
});

test("planGrammarModules: takes every grammar asset, sorted, with GitHub's digest", () => {
  assert.deepEqual(planGrammarModules(releaseAssets("3.18.0"), "3.18.0"), [
    { name: "go", sha256: DIGEST_B },
    { name: "rust", sha256: DIGEST_A },
  ]);
});

test("planGrammarModules: an asset without a recorded digest aborts", () => {
  assert.throws(
    () =>
      planGrammarModules([{ name: "grammar-go.zip", digest: null }], "3.18.0"),
    /grammar-go\.zip has no recorded sha256/
  );
});

test("planGrammarModules: a release with no grammar assets aborts", () => {
  assert.throws(
    () => planGrammarModules([{ name: "vale_3.18.0_checksums.txt" }], "3.18.0"),
    /publishes no grammar-\*\.zip assets/
  );
});

test("assertWasmModule: accepts the wasm magic, rejects anything else", () => {
  assert.equal(
    assertWasmModule(Buffer.from([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), "go"),
    true
  );
  assert.throws(
    () => assertWasmModule(Buffer.from("../../etc/passwd"), "go"),
    /go is not a WebAssembly module/
  );
  assert.throws(
    () => assertWasmModule(Buffer.alloc(0), "go"),
    /not a WebAssembly/
  );
});
