#!/usr/bin/env node
// SPDX-License-Identifier: MIT
"use strict";

/**
 * Vale's grammars — fetch, verify, unpack, stamp, pack.
 *
 * The order of operations is the point:
 *
 *   1. download each `grammar-<name>.zip` from the upstream release;
 *   2. sha256 it and compare against the digest GitHub recorded for the asset,
 *      which vale-gate.cjs read. The run aborts on the first mismatch, before
 *      anything is read out of the archive;
 *   3. read the one `.wasm` member into packages/vale-grammars/grammars;
 *   4. stamp package.json with <valeVersion>-<yyyymmddhhmmss>;
 *   5. `npm pack` into --out.
 *
 * Nothing here publishes, needs a credential, or runs anything it downloaded.
 *
 * Usage:
 *   VALE_VERSION=3.30.0 GRAMMAR_MODULES='[{"name":"go","sha256":"…"}]' \
 *     node .github/scripts/vale-prepare.cjs [--out <dir>]
 *
 *   --out  where to write the .tgz (default: .vale-dist at the repo root)
 *
 * Both variables are outputs of vale-gate.cjs. Running this locally leaves the
 * stamped version in packages/vale-grammars/package.json; check it back out to
 * restore the placeholder. The modules themselves are gitignored.
 *
 * Outputs (appended to $GITHUB_OUTPUT when set):
 *   version  the stamped version that was packed
 */

const { createHash } = require("node:crypto");
const {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { basename, join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");

const {
  GRAMMARS_DIRECTORY,
  GRAMMARS_PACKAGE,
  applyStamp,
  assertChecksum,
  assertGrammarModules,
  assertWasmModule,
  grammarAsset,
  grammarDownloadUrl,
  grammarMember,
  stampVersion,
} = require("./vale-release.cjs");

const REPO_ROOT = resolve(__dirname, "..", "..");

/**
 * A missing value is a typo, and defaulting it would be worse than stopping: an
 * empty `--out` resolves to the current working directory.
 */
function parseArguments(argv) {
  if (argv.length === 0) {
    return { out: join(REPO_ROOT, ".vale-dist") };
  }
  const [flag, value, ...rest] = argv;
  if (flag !== "--out" || rest.length > 0) {
    throw new Error(`unknown arguments: ${argv.join(" ")}`);
  }
  if (!value || value.startsWith("--")) {
    throw new Error("--out requires a value");
  }
  return { out: resolve(value) };
}

async function fetchBytes(url) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) {
    throw new Error(`GET ${url} responded ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Read one grammar module out of a verified zip and return its bytes.
 *
 * `unzip -p` writes the member's contents to stdout and creates nothing on
 * disk, so a nested member, a `../` name, or a symlinked directory inside the
 * archive cannot place a file anywhere. What remains is reading the wrong
 * member, and `assertWasmModule` refuses anything that is not a WebAssembly
 * module, including a symlink entry, which `-p` emits as the link's target text.
 */
function readGrammarMember(archivePath, member) {
  const result = spawnSync("unzip", ["-p", archivePath, member], {
    encoding: "buffer",
    // The largest 3.27.0 grammar is under 6 MB; the cap is headroom, not a
    // measurement, and exceeding it fails the run rather than truncating.
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `${basename(archivePath)} has no readable member ${member} (unzip exited ${result.status})`
    );
  }
  assertWasmModule(result.stdout, `${basename(archivePath)}:${member}`);
  return result.stdout;
}

/** Download, verify and unpack every module into `modulesDirectory`. */
async function writeModules({
  valeVersion,
  modules,
  modulesDirectory,
  download = fetchBytes,
  readMember = readGrammarMember,
}) {
  // Emptied first, so a grammar upstream dropped cannot survive from an earlier
  // local run into the tarball.
  rmSync(modulesDirectory, { recursive: true, force: true });
  mkdirSync(modulesDirectory, { recursive: true });
  const downloadDirectory = mkdtempSync(join(tmpdir(), "vale-grammars-"));
  try {
    for (const { name, sha256 } of assertGrammarModules(modules)) {
      const asset = grammarAsset(name);
      const bytes = await download(grammarDownloadUrl(valeVersion, name));
      const actual = createHash("sha256").update(bytes).digest("hex");
      // Fatal on mismatch, before the archive is written down or opened.
      assertChecksum({ asset, expected: sha256, actual });
      const archivePath = join(downloadDirectory, asset);
      writeFileSync(archivePath, bytes);
      writeFileSync(
        join(modulesDirectory, `${name}.wasm`),
        readMember(archivePath, grammarMember(name))
      );
      console.log(`  ${name.padEnd(12)} sha256 ${actual}`);
    }
  } finally {
    rmSync(downloadDirectory, { recursive: true, force: true });
  }
}

async function main() {
  const { out } = parseArguments(process.argv.slice(2));
  const { VALE_VERSION: valeVersion, GRAMMAR_MODULES: modules } = process.env;
  if (!valeVersion || !modules) {
    throw new Error("VALE_VERSION and GRAMMAR_MODULES must be set");
  }
  const version = stampVersion(valeVersion, new Date());
  console.log(`${GRAMMARS_PACKAGE}@${version}`);

  const packageDirectory = join(REPO_ROOT, GRAMMARS_DIRECTORY);
  await writeModules({
    valeVersion,
    modules: JSON.parse(modules),
    modulesDirectory: join(packageDirectory, "grammars"),
  });

  const packageJsonPath = join(packageDirectory, "package.json");
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));
  writeFileSync(
    packageJsonPath,
    `${JSON.stringify(applyStamp(packageJson, version), null, 2)}\n`
  );

  mkdirSync(out, { recursive: true });
  const packed = spawnSync(
    "npm",
    ["pack", "--ignore-scripts", "--pack-destination", out],
    { cwd: packageDirectory, stdio: "inherit" }
  );
  if (packed.error) {
    throw packed.error;
  }
  if (packed.status !== 0) {
    throw new Error(`npm pack exited with status ${packed.status}`);
  }

  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    appendFileSync(file, `version=${version}\n`);
  }
}

module.exports = { writeModules };

if (require.main === module) {
  main().catch((error) => {
    console.error(`\nvale-prepare failed: ${error.message}`);
    process.exitCode = 1;
  });
}
