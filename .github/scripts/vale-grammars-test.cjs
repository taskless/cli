#!/usr/bin/env node
// SPDX-License-Identifier: MIT
"use strict";

/**
 * Vale's grammars — run upstream's Vale against the packed tarball.
 *
 * Nobody reviews a grammar release, so this is what decides whether one is fit
 * to publish. It installs upstream's binary package for the same release, hands
 * it the grammars from the tarball that would be published, and lints one file
 * per extension the CLI reads comments from. It fails when Vale reports that a
 * grammar is not installed, exits with an error, or does not find the word in
 * the file's comment.
 *
 * THIS RUNS A DOWNLOADED EXECUTABLE that nobody has looked at. The workflow
 * gives it a job of its own, with no npm identity, no id-token and no
 * environment. The job passes nothing on: the publish job takes the tarball from
 * the job before this one, so a binary that misbehaved here could fail the
 * release but not change what is published.
 *
 * The extension list is the CLI's own (VALE_COMMENT_EXTENSIONS), imported from
 * its TypeScript source, which the Node version in .nvmrc runs directly.
 *
 * Usage:
 *   node .github/scripts/vale-grammars-test.cjs <tarball>
 *   node .github/scripts/vale-grammars-test.cjs --grammars <dir> --vale <version>
 */

const {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");

const { baseVersion, parseValeVersion } = require("./vale-release.cjs");

const CAPABILITIES_PATH = resolve(
  __dirname,
  "../../packages/cli/src/rules/capabilities.ts"
);

/**
 * One comment in every comment syntax, so one document suits every extension.
 * `<?php` opens the mode PHP reads comments in, and qdoc reads only `/*!`.
 */
const DOCUMENT =
  "<?php\n// simply\n# simply\n/* simply */\n/*! simply */\n-- simply\n; simply\nx = 1\n";

function run(command, arguments_, options = {}) {
  const result = spawnSync(command, arguments_, {
    encoding: "utf8",
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  return result;
}

function runOrThrow(command, arguments_, options) {
  const result = run(command, arguments_, options);
  if (result.status !== 0) {
    throw new Error(
      `${command} ${arguments_.join(" ")} exited ${result.status}: ${result.stderr}`
    );
  }
}

/** Install upstream's binary for this host and return its path. */
function installVale(version, directory) {
  const name = `@vale-cli/vale-${process.platform}-${process.arch}`;
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "package.json"), '{"private":true}\n');
  runOrThrow(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--save-exact",
      `${name}@${version}`,
    ],
    { cwd: directory }
  );
  const file = process.platform === "win32" ? "vale.exe" : "vale";
  return join(directory, "node_modules", name, file);
}

/** Why Vale cannot use these grammars for one extension, or `undefined`. */
function failureOf({ status, stdout, stderr }) {
  const missing = /grammar "([^"]+)" is not installed/.exec(stderr);
  if (missing) {
    return `grammar "${missing[1]}" is not installed`;
  }
  if (status !== 0) {
    return `Vale exited ${status}: ${(stderr || stdout).trim()}`;
  }
  if (!stdout.includes('"simply"')) {
    return "the comment was not linted";
  }
  return undefined;
}

function checkGrammars({ vale, grammars, extensions, directory }) {
  const styles = join(directory, "styles", "Probe");
  mkdirSync(styles, { recursive: true });
  writeFileSync(
    join(styles, "Simply.yml"),
    "extends: existence\nmessage: \"'%s'\"\nlevel: warning\ntokens:\n  - simply\n"
  );
  writeFileSync(
    join(directory, ".vale.ini"),
    "StylesPath = styles\nMinAlertLevel = suggestion\n\n[*]\nBasedOnStyles = Probe\n"
  );
  const failures = [];
  for (const extension of extensions) {
    const file = `probe${extension}`;
    writeFileSync(join(directory, file), DOCUMENT);
    const failure = failureOf(
      run(vale, ["--output=JSON", "--no-exit", file], {
        cwd: directory,
        // Only what Vale needs: nothing from the runner's environment.
        env: {
          PATH: process.env.PATH,
          HOME: directory,
          VALE_GRAMMARS_PATH: grammars,
        },
      })
    );
    if (failure) {
      failures.push(`${extension}: ${failure}`);
    }
    rmSync(join(directory, file));
  }
  return failures;
}

async function main(argv = process.argv.slice(2)) {
  const work = mkdtempSync(join(tmpdir(), "vale-grammars-test-"));
  try {
    let grammars;
    let version;
    if (argv.length === 1 && !argv[0].startsWith("--")) {
      runOrThrow("tar", ["-xzf", resolve(argv[0]), "-C", work]);
      const packageDirectory = join(work, "package");
      grammars = join(packageDirectory, "grammars");
      version = baseVersion(
        JSON.parse(readFileSync(join(packageDirectory, "package.json"), "utf8"))
          .version
      );
    } else if (
      argv.length === 4 &&
      argv[0] === "--grammars" &&
      argv[2] === "--vale"
    ) {
      grammars = resolve(argv[1]);
      version = argv[3];
      parseValeVersion(version);
    } else {
      throw new Error(
        "usage: vale-grammars-test.cjs <tarball> | --grammars <dir> --vale <version>"
      );
    }

    const { VALE_COMMENT_EXTENSIONS: extensions } = await import(
      pathToFileURL(CAPABILITIES_PATH).href
    );
    const vale = installVale(version, join(work, "vale"));
    const failures = checkGrammars({
      vale,
      grammars,
      extensions,
      directory: join(work, "probe"),
    });
    if (failures.length > 0) {
      throw new Error(
        `Vale ${version} cannot use these grammars for ${failures.length} of ${extensions.length} extensions:\n  ${failures.join("\n  ")}`
      );
    }
    console.log(
      `Vale ${version} reads comments in all ${extensions.length} extensions with these grammars.`
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { failureOf };

if (require.main === module) {
  main().catch((error) => {
    console.error(`\nvale-grammars-test failed: ${error.message}`);
    process.exitCode = 1;
  });
}
