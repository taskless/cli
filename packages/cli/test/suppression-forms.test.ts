import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findValeBinary } from "../src/rules/vale/binary";
import { builtCli } from "./support/built-cli";
import { migrateFixture } from "./support/current-project";

const execFileAsync = promisify(execFile);

/**
 * The engines' own suppression forms, which the \`check\` recipe documents under
 * "Engine directives"
 * (taskless/cli#772), each run through the built `check`.
 *
 * The comments belong to the engines, so an engine upgrade can change where one
 * works without any change here. Each file below holds one form the recipe
 * describes, and every line meant to be reported contains `REPORTED`.
 */

const sgRule = (id: string, language: string, rule: string) =>
  `id: ${id}\nlanguage: ${language}\nseverity: error\nmessage: ${id}\nrule:\n  ${rule}\n`;

const RULES: Record<string, string> = {
  "sg/no-eval/no-eval.yml": sgRule(
    "no-eval",
    "TypeScript",
    "pattern: eval($$$)"
  ),
  "sg/no-b/no-b.yml": sgRule("no-b", "Tsx", "pattern: <b>$$$</b>"),
  "sg/no-heading/no-heading.yml": sgRule(
    "no-heading",
    "Markdown",
    "kind: atx_heading"
  ),
  "vale/no-filler/no-filler.yml":
    "extends: existence\nmessage: no-filler\nlevel: error\ntokens: [simply]\n",
  "vale/no-filler/.vale.ini":
    "[prose/*]\ntskl) rule = no-filler\nno-filler.no-filler = YES\n",
};

const OFF = "vale no-filler.no-filler = NO";
const ON = "vale no-filler.no-filler = YES";

const SG_FILES: Record<string, string[]> = {
  "src/lines.ts": [
    'eval("REPORTED");',
    "// ast-grep-ignore: no-eval",
    'eval("above");',
    'eval("same line"); // ast-grep-ignore: no-eval',
    "// ast-grep-ignore: other-rule, no-eval -- a reason",
    'eval("several ids and a reason");',
    "// a reason",
    "// ast-grep-ignore: no-eval",
    'eval("reason above");',
  ],
  "src/misplaced.ts": [
    'const first = "";',
    "// ast-grep-ignore: no-eval",
    "",
    'eval("REPORTED after a blank line");',
    "// ast-grep-ignore: no-eval",
    "// a reason",
    'eval("REPORTED after another comment");',
  ],
  "src/multi-line.ts": [
    "// ast-grep-ignore: no-eval",
    "eval(",
    '  "starts below the comment"',
    ");",
    'eval("REPORTED",',
    "  // ast-grep-ignore: no-eval",
    '  "inner line"',
    ");",
  ],
  "src/whole-file.ts": [
    "// ast-grep-ignore: no-eval",
    "",
    'eval("a");',
    'eval("b");',
  ],
  "src/view.tsx": [
    "export const view = (",
    "  <div>",
    "    <b>same line</b> {/* ast-grep-ignore: no-b */}",
    "    <b> {/* ast-grep-ignore: no-b */}",
    "      opening line",
    "    </b>",
    "    {/* ast-grep-ignore: no-b */}",
    "    <b>REPORTED below a JSX comment</b>",
    "  </div>",
    ");",
  ],
  "docs/heading.md": ["<!-- ast-grep-ignore: no-heading -->", "## REPORTED"],
};

const VALE_FILES: Record<string, string[]> = {
  "prose/a.md": [
    "simply REPORTED",
    "",
    `<!-- ${OFF} -->`,
    "simply wrapped",
    `<!-- ${ON} -->`,
    "",
    "- item",
    `  <!-- ${OFF} -->`,
    "  simply in a list",
    `  <!-- ${ON} -->`,
    "- simply REPORTED after the list pair",
    "",
    "| a |",
    "| - |",
    `| <!-- ${OFF} --> simply in a cell <!-- ${ON} --> |`,
    "",
    `<!-- ${OFF} -->`,
    "simply never turned back on",
    "",
    "simply to the end of the file",
  ],
  "prose/a.html": [
    "<p>simply REPORTED</p>",
    `<!-- ${OFF} -->`,
    "<p>simply wrapped</p>",
    `<!-- ${ON} -->`,
  ],
  "prose/a.mdx": [
    "simply REPORTED",
    "",
    `{/* ${OFF} */}`,
    "",
    "simply wrapped",
    "",
    `{/* ${ON} */}`,
    "",
    "simply REPORTED after the pair",
  ],
  "prose/a.rst": [
    "simply REPORTED",
    "",
    `.. ${OFF}`,
    "",
    "simply wrapped",
    "",
    `.. ${ON}`,
    "",
    "simply REPORTED after the pair",
  ],
  "prose/a.adoc": [
    "simply REPORTED",
    "",
    `pass:[<!-- ${OFF} -->]`,
    "",
    "simply wrapped",
    "",
    `pass:[<!-- ${ON} -->]`,
    "",
    "simply REPORTED after the pair",
  ],
  "prose/a.tex": [
    "simply REPORTED",
    "",
    `% ${OFF}`,
    "",
    "simply wrapped",
    "",
    `% ${ON}`,
    "",
    "simply REPORTED after the pair",
  ],
  "prose/a.org": [
    "simply REPORTED",
    "",
    `# ${OFF}`,
    "",
    "simply wrapped",
    "",
    `# ${ON}`,
    "",
    "simply REPORTED after the pair",
  ],
  "prose/a.typ": [`// ${OFF}`, "", "simply REPORTED", "", `// ${ON}`],
  "prose/a.txt": [`<!-- ${OFF} -->`, "simply REPORTED", `<!-- ${ON} -->`],
  "prose/a.ts": [`// ${OFF}`, "// simply REPORTED", `// ${ON}`],
};

interface Finding {
  ruleId: string;
  file: string;
  range: { start: { line: number } };
}

/** `file:line` of every line that contains `REPORTED`. */
function expectedLines(files: Record<string, string[]>): string[] {
  return Object.entries(files)
    .flatMap(([file, lines]) =>
      lines.flatMap((line, index) =>
        line.includes("REPORTED") ? [`${file}:${String(index + 1)}`] : []
      )
    )
    .toSorted();
}

describe("the suppression forms the recipes document", () => {
  let project: string;
  let findings: Finding[];

  /** `file:line` of every finding of the rules under test in `files`. */
  const reportedLines = (files: Record<string, string[]>): string[] =>
    findings
      .filter(
        ({ file, ruleId }) => file in files && ruleId !== "unused-suppression"
      )
      .map(({ file, range }) => `${file}:${String(range.start.line + 1)}`)
      .toSorted();

  beforeAll(async () => {
    project = await mkdtemp(join(tmpdir(), "taskless-suppression-"));
    const files = {
      ...Object.fromEntries(
        Object.entries(RULES).map(([path, text]) => [
          `.taskless/rules/${path}`,
          text,
        ])
      ),
      ...Object.fromEntries(
        Object.entries({ ...SG_FILES, ...VALE_FILES }).map(([path, lines]) => [
          path,
          `${lines.join("\n")}\n`,
        ])
      ),
    };
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(project, path)), { recursive: true });
      await writeFile(join(project, path), text);
    }
    const arguments_ = ["check", `--dir=${project}`, "--local", "--json"];
    await migrateFixture(arguments_);
    // Findings of severity error make `check` exit 1, which rejects.
    const { stdout } = await execFileAsync("node", [
      builtCli(),
      ...arguments_,
    ]).catch((error: unknown) => error as { stdout: string });
    findings = (JSON.parse(stdout) as { results: Finding[] }).results;
  });

  afterAll(async () => {
    await rm(project, { recursive: true, force: true });
  });

  it("ast-grep-ignore works where the recipe says, and nowhere it says not", () => {
    expect(reportedLines(SG_FILES)).toEqual(expectedLines(SG_FILES));
  });

  it("an ast-grep-ignore that suppresses nothing is reported", () => {
    expect(
      findings
        .filter(({ ruleId }) => ruleId === "unused-suppression")
        .map(({ file }) => file)
        .toSorted()
    ).toEqual([
      "src/misplaced.ts",
      "src/misplaced.ts",
      "src/multi-line.ts",
      "src/view.tsx",
    ]);
  });

  it.skipIf(findValeBinary().path === undefined)(
    "the vale pair works where the recipe says, and nowhere it says not",
    () => {
      expect(reportedLines(VALE_FILES)).toEqual(expectedLines(VALE_FILES));
    }
  );
});
