// SPDX-License-Identifier: MIT
"use strict";

/**
 * Vale's grammars — pure, zero-dependency release logic.
 *
 * This repository publishes one Vale package, `@taskless/vale-grammars`. The
 * binaries are upstream's own `@vale-cli/vale-<platform>` packages.
 *
 * Everything here is a total function over plain data: no network, no
 * filesystem, no `process`. The I/O lives in the entry points that consume this
 * module —
 *
 *   vale-gate.cjs           decides whether upstream's latest release still
 *                           needs its grammars published, and lists them.
 *   vale-prepare.cjs        downloads, verifies, unpacks, stamps, and packs.
 *   vale-grammars-test.cjs  runs upstream's Vale against the packed grammars.
 *   vale-upgrade-detect.cjs moves the CLI's pins once everything is published.
 *
 * — which keeps the parts worth testing directly unit-testable with
 * `node --test` and no build step, the same arrangement as stack-breadcrumb.cjs.
 */

/** Upstream's repository: its releases carry the grammars and the changelog. */
const UPSTREAM_REPOSITORY = "vale-cli/vale";

/** The package this repository publishes, and where its metadata lives. */
const GRAMMARS_PACKAGE = "@taskless/vale-grammars";
const GRAMMARS_DIRECTORY = "packages/vale-grammars";

// ---------------------------------------------------------------------------
// Version shapes
//
// Two distinct kinds of version appear here and conflating them is the mistake
// this section exists to prevent:
//
//   a VALE version    plain `major.minor.patch`, e.g. `3.17.1` — what upstream
//                     released. Never itself published to npm by us.
//   a STAMPED version `<valeVersion>-<yyyymmddhhmmss>`, e.g.
//                     `3.17.1-20260806120000` — what we publish, always.
//
// Four properties follow from that second shape: provenance stays
// readable in the leading component, a packaging fix against the same upstream
// release gets a fresh timestamp rather than needing a version it does not own,
// the prerelease makes a caret range unable to resolve anything (see
// `rangeMatches`), and a 14-digit timestamp is a valid numeric prerelease
// identifier so ordering is numeric and monotonic.
// ---------------------------------------------------------------------------

/** A plain upstream Vale version: `major.minor.patch`, no prerelease, no build. */
const VALE_VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;

/** A stamped package version: a Vale version plus a 14-digit UTC timestamp. */
const STAMPED_VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)-(\d{14})$/;

/**
 * The version committed for the grammar package. It is a placeholder and is
 * overwritten by `applyStamp` before packing; it is never published as-is.
 */
const PLACEHOLDER_VERSION = "0.0.0";

/**
 * Parse a plain Vale version into its numeric components. Throws on anything
 * that is not exactly `major.minor.patch` — including a version that already
 * carries a prerelease, which would otherwise let a stamped version be stamped
 * a second time and produce `3.17.1-2026…-2026…`.
 */
function parseValeVersion(text) {
  const match = VALE_VERSION_PATTERN.exec(String(text ?? ""));
  if (!match) {
    throw new Error(
      `not a plain Vale version (expected major.minor.patch): ${JSON.stringify(text)}`
    );
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

/**
 * Strip the leading `v` from an upstream git tag (`v3.17.1` → `3.17.1`) and
 * validate the remainder. Upstream tags its releases with the prefix; its npm
 * packages and our stamps use the bare version.
 */
function parseReleaseTag(tag) {
  const text = String(tag ?? "").trim();
  const bare = text.startsWith("v") ? text.slice(1) : text;
  parseValeVersion(bare);
  return bare;
}

/**
 * Format a Date as the `yyyymmddhhmmss` UTC stamp. Derived from the ISO string
 * so the UTC conversion is the platform's, not ours: `2026-08-06T12:00:00.000Z`
 * → `20260806120000`.
 */
function formatStampTimestamp(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError("formatStampTimestamp requires a valid Date");
  }
  return date.toISOString().replaceAll(/\D/g, "").slice(0, 14);
}

/**
 * Build the version the grammar package is published under:
 * `<valeVersion>-<yyyymmddhhmmss>`. The result is run through
 * `assertStampedVersion`, so a caller cannot get an unvalidated version out of
 * here even by passing something strange in.
 */
function stampVersion(valeVersion, date) {
  parseValeVersion(valeVersion);
  const version = `${valeVersion}-${formatStampTimestamp(date)}`;
  assertStampedVersion(version);
  return version;
}

/**
 * Assert a version is a legitimate stamped version, and throw with a specific
 * reason when it is not. Four things are checked:
 *
 *   1. it matches `major.minor.patch-<14 digits>` at all, so a plain Vale
 *      version — the thing that must never be published — cannot pass;
 *   2. the prerelease is a NUMERIC identifier under semver, meaning no leading
 *      zero. A leading zero would make semver treat it as alphanumeric and
 *      compare it lexically, breaking monotonic ordering;
 *   3. that number is inside the safe-integer range, so the numeric comparison
 *      is exact;
 *   4. the timestamp is a real calendar date, which catches a mangled stamp
 *      (`20261340…`) that would otherwise pass every syntactic check.
 */
function assertStampedVersion(version) {
  const text = String(version ?? "");
  const match = STAMPED_VERSION_PATTERN.exec(text);
  if (!match) {
    throw new Error(
      `not a stamped version (expected <valeVersion>-<yyyymmddhhmmss>): ${JSON.stringify(version)}`
    );
  }
  const timestamp = match[4];
  if (timestamp.startsWith("0")) {
    throw new Error(
      `timestamp ${timestamp} has a leading zero, so semver would compare it as a string rather than a number`
    );
  }
  const numeric = Number(timestamp);
  if (!Number.isSafeInteger(numeric)) {
    throw new Error(`timestamp ${timestamp} is outside the safe-integer range`);
  }
  const year = Number(timestamp.slice(0, 4));
  const month = Number(timestamp.slice(4, 6));
  const day = Number(timestamp.slice(6, 8));
  const hour = Number(timestamp.slice(8, 10));
  const minute = Number(timestamp.slice(10, 12));
  const second = Number(timestamp.slice(12, 14));
  const asDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (formatStampTimestamp(asDate) !== timestamp) {
    throw new Error(`timestamp ${timestamp} is not a real UTC date and time`);
  }
  return text;
}

/**
 * Order two stamped versions by semver precedence. Both are prereleases of the
 * form used here, so precedence is: compare `major.minor.patch` numerically,
 * then compare the single numeric prerelease identifier numerically. Returns
 * -1, 0, or 1.
 */
function compareStampedVersions(a, b) {
  const left = STAMPED_VERSION_PATTERN.exec(assertStampedVersion(a));
  const right = STAMPED_VERSION_PATTERN.exec(assertStampedVersion(b));
  for (let index = 1; index <= 4; index += 1) {
    const difference = Number(left[index]) - Number(right[index]);
    if (difference !== 0) {
      return difference < 0 ? -1 : 1;
    }
  }
  return 0;
}

/** Order two plain Vale versions numerically. Returns -1, 0, or 1. */
function compareValeVersions(a, b) {
  const left = parseValeVersion(a);
  const right = parseValeVersion(b);
  for (const part of ["major", "minor", "patch"]) {
    if (left[part] !== right[part]) {
      return left[part] < right[part] ? -1 : 1;
    }
  }
  return 0;
}

/** `3.21.0-20260914012345` -> `3.21.0`, the release upstream actually tagged. */
function baseVersion(stamped) {
  return assertStampedVersion(stamped).split("-")[0];
}

/**
 * Does upstream's release still need its grammars published?
 *
 * Answered against what npm already serves, by Vale release and not by stamp: a
 * stamp is new on every run, so "is this version published" would always say no.
 * Upstream must be NEWER than everything published, not merely absent. If
 * upstream withdrew a release, its `latest` would fall back to an older one, and
 * publishing that would move npm's `latest` tag backwards.
 *
 * Versions without our stamp are skipped: npm also lists `0.0.0-stage`, which
 * reserved the name and carries no grammars.
 */
function needsPublishing(upstreamVersion, publishedVersions) {
  return publishedVersions
    .filter((version) => STAMPED_VERSION_PATTERN.test(version))
    .every(
      (version) =>
        compareValeVersions(upstreamVersion, baseVersion(version)) > 0
    );
}

/**
 * Does a dependency range match a version, for the narrow subset of ranges that
 * matters here: an exact version, `^x.y.z`, or `~x.y.z`.
 *
 * This is not a general semver resolver and is not used to resolve anything. It
 * exists so that "exact pinning is enforced by semver, not convention" is
 * asserted by a test rather than asserted in prose. It encodes
 * the one semver rule that produces that property:
 *
 *   a version carrying a prerelease satisfies a range only if some comparator
 *   in that range names the same major.minor.patch AND itself carries a
 *   prerelease.
 *
 * `^3.17.1` desugars to `>=3.17.1 <4.0.0`; neither comparator carries a
 * prerelease, so `3.17.1-20260806120000` cannot satisfy it. Only the literal
 * `3.17.1-20260806120000` does. That is what makes a consumer physically unable
 * to float across published grammar packages.
 */
function rangeMatches(range, version) {
  const text = String(range ?? "").trim();
  const operator = text.startsWith("^") ? "^" : text.startsWith("~") ? "~" : "";
  const target = operator === "" ? text : text.slice(1);

  const stamped = STAMPED_VERSION_PATTERN.exec(String(version ?? ""));
  const plain = VALE_VERSION_PATTERN.exec(String(version ?? ""));
  if (!stamped && !plain) {
    throw new Error(`unsupported version: ${JSON.stringify(version)}`);
  }

  if (stamped) {
    // The prerelease-exclusion rule. A caret or tilde range written over a
    // plain Vale version has no prerelease anywhere in it, so it is out
    // immediately; an exact range matches only when it is character-identical.
    if (operator !== "") {
      return false;
    }
    return target === String(version);
  }

  // A plain version against a plain range: ordinary caret/tilde semantics,
  // included only so the tests can contrast the two cases.
  const rangeParts = parseValeVersion(target);
  const versionParts = parseValeVersion(String(version));
  if (operator === "") {
    return compareValeVersions(target, String(version)) === 0;
  }
  if (compareValeVersions(String(version), target) < 0) {
    return false;
  }
  if (versionParts.major !== rangeParts.major) {
    return false;
  }
  if (operator === "~" && versionParts.minor !== rangeParts.minor) {
    return false;
  }
  if (operator === "^" && rangeParts.major === 0) {
    // Caret below 1.0.0 narrows twice: `^0.y.z` allows the patch to float but
    // pins the minor, and `^0.0.z` desugars to `>=0.0.z <0.0.(z+1)`, which is
    // the single version itself.
    if (rangeParts.minor === 0) {
      return (
        versionParts.minor === 0 && versionParts.patch === rangeParts.patch
      );
    }
    return versionParts.minor === rangeParts.minor;
  }
  return true;
}

const SHA256_PATTERN = /^[\da-f]{64}$/;

// ---------------------------------------------------------------------------
// Grammars
//
// Vale 3.27.0 moved its tree-sitter grammars out of the binary into
// WebAssembly modules, published upstream as one `grammar-<name>.zip` per
// language. They are the same bytes on every host, so they ship as ONE
// platform-independent package.
//
// Upstream's checksums file does not cover these archives, so each is verified
// against the sha256 GitHub records for the release asset at upload.
// ---------------------------------------------------------------------------

/**
 * A grammar name is substituted into an asset name and an archive member
 * path, so it is restricted to a single safe path segment. Upstream's names
 * (`csharp`, `typescript`, `tsx`) all fit.
 */
const GRAMMAR_NAME_PATTERN = /^[a-z\d][\w-]*$/;

/** The asset-name shape that marks an upstream release asset as a grammar. */
const GRAMMAR_ASSET_PATTERN = /^grammar-([a-z\d][\w-]*)\.zip$/;

/**
 * Validate the module list one job hands to the next. Names become asset names,
 * archive members and file names, so each must be a single safe path segment.
 */
function assertGrammarModules(modules) {
  if (!Array.isArray(modules) || modules.length === 0) {
    throw new Error("the grammar list must be a non-empty array");
  }
  const names = new Set();
  for (const module_ of modules) {
    if (!GRAMMAR_NAME_PATTERN.test(String(module_?.name ?? ""))) {
      throw new Error(
        `${JSON.stringify(module_?.name ?? "?")} is not a valid grammar name`
      );
    }
    if (!SHA256_PATTERN.test(String(module_.sha256 ?? ""))) {
      throw new Error(
        `grammar ${module_.name} has a sha256 that is not 64 lowercase hex characters`
      );
    }
    if (names.has(module_.name)) {
      throw new Error(`grammar ${module_.name} is listed more than once`);
    }
    names.add(module_.name);
  }
  return modules;
}

/** The release asset that carries one grammar. */
function grammarAsset(name) {
  return `grammar-${name}.zip`;
}

/** Where that asset is downloaded from. */
function grammarDownloadUrl(valeVersion, name) {
  parseValeVersion(valeVersion);
  return `https://github.com/${UPSTREAM_REPOSITORY}/releases/download/v${valeVersion}/${grammarAsset(name)}`;
}

/** The path of the grammar module inside its archive. */
function grammarMember(name) {
  return `grammar-${name}/styles/config/grammars/${name}.wasm`;
}

/**
 * The grammar modules an upstream release publishes, read from its asset
 * list: `[{ name, sha256 }]`, sorted by name.
 *
 * Every `grammar-<name>.zip` asset is taken, not a chosen subset, so nothing
 * hand-kept can drift from upstream's list. An asset without a GitHub-recorded
 * sha256 throws, because there would be nothing to verify the download against.
 */
function planGrammarModules(assets, version) {
  const modules = [];
  for (const asset of assets ?? []) {
    const match = GRAMMAR_ASSET_PATTERN.exec(String(asset?.name ?? ""));
    if (!match) {
      continue;
    }
    const digest = /^sha256:([\da-f]{64})$/i.exec(String(asset.digest ?? ""));
    if (!digest) {
      throw new Error(
        `upstream ${version} asset ${asset.name} has no recorded sha256 digest`
      );
    }
    modules.push({ name: match[1], sha256: digest[1].toLowerCase() });
  }
  if (modules.length === 0) {
    throw new Error(`upstream ${version} publishes no grammar-*.zip assets`);
  }
  return modules.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The four bytes every WebAssembly module starts with: `\0asm`. */
const WASM_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6d]);

/**
 * Throw unless `bytes` starts like a WebAssembly module. The archive was
 * verified against its digest before this runs; this catches an archive whose
 * layout changed, where the member we read is no longer the grammar.
 */
function assertWasmModule(bytes, label) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < WASM_MAGIC.length ||
    !bytes.subarray(0, WASM_MAGIC.length).equals(WASM_MAGIC)
  ) {
    throw new Error(`${label} is not a WebAssembly module`);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Digest verification
// ---------------------------------------------------------------------------

/**
 * Compare a download's digest against the one upstream's release records, and
 * throw on a mismatch. The message names the asset and both digests, so a failed
 * run can be told apart from upstream re-uploading an asset.
 *
 * Callers treat this as fatal: nothing downstream of a mismatch runs.
 */
function assertChecksum({ asset, expected, actual }) {
  const want = String(expected ?? "").toLowerCase();
  const got = String(actual ?? "").toLowerCase();
  if (!SHA256_PATTERN.test(want)) {
    throw new Error(`no recorded sha256 for ${asset}`);
  }
  if (want !== got) {
    throw new Error(
      `sha256 mismatch for ${asset}\n  recorded:   ${want}\n  downloaded: ${got}\nRefusing to package or publish unverified bytes.`
    );
  }
  return true;
}

/**
 * Apply a stamped version to a parsed `package.json`, returning a new object.
 * Refuses to stamp a package.json whose version is neither the committed
 * placeholder nor an already-stamped version, so a hand-edit that put a real
 * version into the grammar package is caught rather than overwritten silently.
 */
function applyStamp(packageJson, version) {
  assertStampedVersion(version);
  const current = String(packageJson.version ?? "");
  if (current !== PLACEHOLDER_VERSION) {
    assertStampedVersion(current);
  }
  return { ...packageJson, version };
}

module.exports = {
  GRAMMARS_DIRECTORY,
  GRAMMARS_PACKAGE,
  PLACEHOLDER_VERSION,
  UPSTREAM_REPOSITORY,
  applyStamp,
  assertChecksum,
  assertGrammarModules,
  assertStampedVersion,
  assertWasmModule,
  baseVersion,
  compareStampedVersions,
  compareValeVersions,
  formatStampTimestamp,
  grammarAsset,
  grammarDownloadUrl,
  grammarMember,
  needsPublishing,
  parseReleaseTag,
  parseValeVersion,
  planGrammarModules,
  rangeMatches,
  stampVersion,
};
