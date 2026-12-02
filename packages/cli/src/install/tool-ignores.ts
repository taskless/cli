import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ESLINT_CONFIG_FILES } from "../detect/custom-rules";
import { detectRepository } from "../detect/scan";
import { CANONICAL_DIR, type InstallPlan } from "./install";

/**
 * The ignore entries a project's own formatter and linters need once Taskless
 * is installed (taskless/cli#732).
 *
 * `.taskless/` holds files the installer owns and rewrites on every `init` (the
 * launcher, its lockfile, `taskless.json`, the canonical skills) and the rule
 * fixtures, which are code that is meant to trip a rule and sits outside any
 * `tsconfig`. A formatter that walks the tree rewrites the first kind, so the
 * next `init` moves them back; a type-aware linter fails on the second kind
 * outright. Each reference stub is also an installer-owned file, in a tool
 * directory, and a markdown formatter reaches it.
 *
 * The CLI says what to add and does not write it: these are the person's
 * configs, several are code (`eslint.config.js`, `oxlint.config.ts`) or JSON
 * with comments, and none is a file `init` owns.
 */
export interface ToolIgnore {
  /** The tool, as `detect` names it. */
  tool: string;
  /** Where the entries go, as a person would look for it. */
  file: string;
  /** The patterns to add, in the tool's own syntax. */
  patterns: string[];
  /** The same patterns as one copyable snippet for `file`. */
  snippet: string;
}

interface IgnoreTarget {
  tool: string;
  /**
   * Root files that hold this tool's ignores. Any of them mentioning
   * {@link IgnoreTarget.needle} means the project already handled Taskless,
   * and the tool is left out of the report. The first that exists is the one
   * the report names, so they are listed in the order to prefer.
   */
  files: readonly string[];
  /** The entry whose presence counts as handled. */
  needle: RegExp;
  /** Whether the tool formats markdown, and so reaches reference stubs. */
  markdown: boolean;
  /** Where to put the entries, given the first of `files` that exists. */
  location: (found: string | undefined) => string;
  render: (
    patterns: readonly string[],
    found: string | undefined
  ) => {
    patterns: string[];
    snippet: string;
  };
}

const quoted = (patterns: readonly string[]): string =>
  patterns.map((pattern) => JSON.stringify(pattern)).join(", ");

const PYPROJECT = "pyproject.toml";

/**
 * `.taskless` as a path, not as black's escaped `\.taskless`. A shared
 * `pyproject.toml` can hold black's entry and no ruff one, and a substring
 * match would read the first as the second.
 */
const PLAIN = /(?<!\\)\.taskless/;

const FLAT_ESLINT_CONFIGS = ESLINT_CONFIG_FILES.filter((file) =>
  file.startsWith("eslint.config.")
);

/**
 * A project on legacy ESLint config: a `.eslintrc*` (or `.eslintignore`) and
 * no flat config. Its ignores go in `.eslintignore`, since an `.eslintrc*` has
 * no `ignores` key and a flat-config object pasted into one does nothing.
 */
const legacyEslint = (found: string | undefined): boolean =>
  found !== undefined && !FLAT_ESLINT_CONFIGS.includes(found);

/**
 * The formatters and linters that walk the whole tree and so reach
 * `.taskless/`. A tool that reads only what a config names (stylelint reads
 * CSS, which Taskless installs none of) is left out.
 */
const TARGETS: readonly IgnoreTarget[] = [
  {
    tool: "prettier",
    files: [".prettierignore"],
    needle: PLAIN,
    markdown: true,
    location: () => ".prettierignore",
    render: (patterns) => ({
      patterns: [...patterns],
      snippet: patterns.join("\n"),
    }),
  },
  {
    tool: "eslint",
    // Flat configs first, so a project mid-migration with both is told the
    // flat form, which is the one ESLint 9 reads.
    files: [
      ...FLAT_ESLINT_CONFIGS,
      ...ESLINT_CONFIG_FILES.filter(
        (file) => !FLAT_ESLINT_CONFIGS.includes(file)
      ),
      ".eslintignore",
    ],
    needle: PLAIN,
    markdown: false,
    location: (found) => {
      if (legacyEslint(found)) return ".eslintignore";
      return found ?? "your ESLint config";
    },
    render: (patterns, found) => ({
      patterns: [...patterns],
      // A config object holding only `ignores` is a global ignore in a flat
      // config, which is what keeps typescript-eslint from type-checking a
      // fixture no tsconfig includes. With no config file found (only the
      // dependency), the flat form is ESLint 9's default.
      snippet: legacyEslint(found)
        ? patterns.join("\n")
        : `{ ignores: [${quoted(patterns)}] }`,
    }),
  },
  {
    tool: "biome",
    files: ["biome.json", "biome.jsonc"],
    needle: PLAIN,
    markdown: false,
    location: (found) => found ?? "biome.json",
    render: (patterns) => {
      const negated = patterns.map(
        (pattern) => `!**/${pattern.replace(/\/$/, "")}/**`
      );
      return {
        patterns: negated,
        snippet: `"files": { "includes": [..., ${quoted(negated)}] }`,
      };
    },
  },
  {
    tool: "oxlint",
    files: [
      ".oxlintrc.json",
      ".oxlintrc.jsonc",
      "oxlint.config.ts",
      "oxlint.config.mts",
    ],
    needle: PLAIN,
    markdown: false,
    location: (found) => found ?? ".oxlintrc.json",
    render: (patterns) => {
      const globbed = patterns.map((pattern) => `${pattern}**`);
      return {
        patterns: globbed,
        snippet: `"ignorePatterns": [${quoted(globbed)}]`,
      };
    },
  },
  {
    tool: "ruff",
    files: ["ruff.toml", ".ruff.toml", PYPROJECT],
    needle: PLAIN,
    markdown: false,
    location: (found) =>
      found === undefined || found === PYPROJECT
        ? `${PYPROJECT}, under [tool.ruff]`
        : found,
    render: (patterns) => {
      const bare = patterns.map((pattern) => pattern.replace(/\/$/, ""));
      return {
        patterns: bare,
        snippet: `extend-exclude = [${quoted(bare)}]`,
      };
    },
  },
  {
    tool: "black",
    files: [PYPROJECT],
    // black takes a regular expression, so its entry is the escaped form.
    // ruff's plain `.taskless` in the same file does not count for black.
    needle: /\\\.taskless/,
    markdown: false,
    location: () => `${PYPROJECT}, under [tool.black]`,
    render: (patterns) => {
      const expression = `/(${patterns
        .map((pattern) =>
          pattern.replace(/\/$/, "").replaceAll(".", String.raw`\.`)
        )
        .join("|")})/`;
      return {
        patterns: [expression],
        snippet: `extend-exclude = '${expression}'`,
      };
    },
  },
];

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * The ignore entries each detected formatter and linter still needs, in the
 * order {@link TARGETS} lists them. Empty when no such tool is detected, or
 * when every one of them already mentions `.taskless` in its root config.
 *
 * "Mentions" is deliberately loose: a project that wrote any `.taskless` entry
 * has made its own decision about the directory, and repeating the notice on
 * every `init` after that would only teach people to skip it.
 */
export async function findToolIgnores(
  cwd: string,
  plan: InstallPlan
): Promise<ToolIgnore[]> {
  const { linters } = await detectRepository(cwd);
  const detected = new Set(linters.map((linter) => linter.name));

  const base = [`${CANONICAL_DIR}/`];
  const stubs = plan.targets
    .filter((target) => target.mode === "reference")
    .flatMap((target) =>
      target.skills.map((skill) => `${target.dir}/skills/${skill.name}/`)
    );

  const ignores: ToolIgnore[] = [];
  for (const target of TARGETS) {
    if (!detected.has(target.tool)) continue;
    let found: string | undefined;
    let handled = false;
    for (const file of target.files) {
      const text = await readText(join(cwd, file));
      if (text === undefined) continue;
      found ??= file;
      if (target.needle.test(text)) {
        handled = true;
        break;
      }
    }
    if (handled) continue;
    const rendered = target.render(
      target.markdown ? [...base, ...stubs] : base,
      found
    );
    ignores.push({
      tool: target.tool,
      file: target.location(found),
      ...rendered,
    });
  }
  return ignores;
}

/**
 * The human form of {@link findToolIgnores}: one heading, then each tool with
 * where its entries go and the snippet to paste. `undefined` when there is
 * nothing to add.
 */
export function describeToolIgnores(
  ignores: readonly ToolIgnore[]
): string | undefined {
  if (ignores.length === 0) return undefined;
  const lines = [
    "Exclude Taskless's files from your formatter and linters: init rewrites what is in .taskless/, and its rule fixtures are meant to fail. Add:",
  ];
  for (const ignore of ignores) {
    lines.push(`  ${ignore.tool}, in ${ignore.file}:`);
    for (const line of ignore.snippet.split("\n")) lines.push(`    ${line}`);
  }
  return lines.join("\n");
}
