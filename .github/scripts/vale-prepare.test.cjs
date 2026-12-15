// SPDX-License-Identifier: MIT
"use strict";

/**
 * Tests for vale-prepare.cjs's one safety property: bytes that do not match the
 * digest upstream's release records are never opened. Nobody reviews a grammar
 * release, so this check is the integrity gate.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const { writeModules } = require("./vale-prepare.cjs");

const WASM = Buffer.from([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function inTemporaryDirectory(body) {
  const directory = mkdtempSync(join(tmpdir(), "vale-prepare-"));
  try {
    return await body(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("a tampered archive is refused before it is opened", async () => {
  await inTemporaryDirectory(async (directory) => {
    let opened = 0;
    await assert.rejects(
      writeModules({
        valeVersion: "3.30.0",
        modules: [{ name: "go", sha256: sha256(Buffer.from("upstream")) }],
        modulesDirectory: join(directory, "grammars"),
        download: async () => Buffer.from("tampered"),
        readMember: () => {
          opened += 1;
          return WASM;
        },
      }),
      /sha256 mismatch for grammar-go\.zip/
    );
    assert.equal(opened, 0);
    assert.deepEqual(readdirSync(join(directory, "grammars")), []);
  });
});

test("verified modules are written, and leftovers from an earlier run are not kept", async () => {
  await inTemporaryDirectory(async (directory) => {
    const modulesDirectory = join(directory, "grammars");
    const options = {
      valeVersion: "3.30.0",
      modulesDirectory,
      readMember: () => WASM,
    };
    const archive = Buffer.from("archive");
    await writeModules({
      ...options,
      modules: [{ name: "go", sha256: sha256(archive) }],
      download: async () => archive,
    });
    writeFileSync(join(modulesDirectory, "dropped.wasm"), WASM);

    const urls = [];
    await writeModules({
      ...options,
      modules: [{ name: "rust", sha256: sha256(archive) }],
      download: async (url) => {
        urls.push(url);
        return archive;
      },
    });
    assert.deepEqual(urls, [
      "https://github.com/vale-cli/vale/releases/download/v3.30.0/grammar-rust.zip",
    ]);
    assert.deepEqual(readdirSync(modulesDirectory), ["rust.wasm"]);
    assert.deepEqual(readFileSync(join(modulesDirectory, "rust.wasm")), WASM);
  });
});
