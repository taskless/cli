import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  parseDirective,
  startIgnoreCommentScan,
  type IgnoreComment,
} from "../src/rules/ignore-comments";
import { AST_GREP_LANGUAGES } from "../src/rules/capabilities";
import type { CheckResult } from "../src/types/check";

const finding = (file: string): CheckResult => ({
  source: "vale",
  ruleId: "a",
  severity: "error",
  message: "a",
  file,
  range: { start: { line: 0, column: 0 }, end: { line: 0, column: 0 } },
  matchedText: "",
});

/** `<line of the comment>><last line it covers>`, counted from 1. */
const places = (comments: IgnoreComment[]) =>
  comments
    .toSorted((a, b) => a.start.line - b.start.line)
    .map(
      ({ start, covers }) =>
        `${String(start.line + 1)}>${String(covers.to + 1)}`
    );

describe("parseDirective", () => {
  it.each([
    ["// taskless-ignore: a", { form: "line", ids: ["a"] }],
    ["//taskless-ignore:a", { form: "line", ids: ["a"] }],
    ["# taskless-ignore: a, b-2", { form: "line", ids: ["a", "b-2"] }],
    ["/* taskless-ignore: a */", { form: "line", ids: ["a"] }],
    ["/**\n * taskless-ignore: a\n */", { form: "line", ids: ["a"] }],
    ["{/* taskless-ignore: a */}", { form: "line", ids: ["a"] }],
    ["<!-- taskless-ignore: a -->", { form: "line", ids: ["a"] }],
    ["--[[ taskless-ignore: a ]]", { form: "line", ids: ["a"] }],
    ["{- taskless-ignore: a -}", { form: "line", ids: ["a"] }],
    ["// taskless-ignore-file: a", { form: "file", ids: ["a"] }],
    ["// taskless-ignore-start: a, b", { form: "start", ids: ["a", "b"] }],
    ["{/* taskless-ignore-end: a */}", { form: "end", ids: ["a"] }],
    ["<!-- taskless-ignore-start -->", { form: "start", ids: [] }],
    [
      "// taskless-ignore: a -- why -- really",
      { form: "line", ids: ["a"], reason: "why -- really" },
    ],
    [
      "<!-- taskless-ignore: a -- why -->",
      { form: "line", ids: ["a"], reason: "why" },
    ],
    ["// taskless-ignore: a\n// more", { form: "line", ids: ["a"] }],
    // Named nothing: reported, and suppresses nothing.
    ["// taskless-ignore", { form: "line", ids: [] }],
    ["// taskless-ignore:", { form: "line", ids: [] }],
    ["// taskless-ignore no-colon", { form: "line", ids: [] }],
    ["// taskless-ignore -- why", { form: "line", ids: [], reason: "why" }],
  ])("reads %j", (text, expected) => {
    expect(parseDirective(text)).toEqual(expected);
  });

  it.each([
    "// see taskless-ignore: a",
    "// `taskless-ignore: a` is how to do it",
    "// taskless-ignore comments are read here.",
    "// taskless-ignored: a",
    "// taskless-ignore-started: a",
    "// ast-grep-ignore: a",
    "taskless-ignore: a",
  ])("does not read %j", (text) => {
    expect(parseDirective(text)).toBeUndefined();
  });
});

describe("finding ignore comments", () => {
  let project: string;

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), "taskless-ignore-"));
  });
  afterEach(async () => {
    await rm(project, { recursive: true, force: true });
  });

  /** The comments in `files`, with a finding in each of `withFindings`. */
  async function find(
    files: Record<string, string[]>,
    options: { paths?: string[]; withFindings?: string[] } = {}
  ): Promise<IgnoreComment[]> {
    for (const [file, lines] of Object.entries(files)) {
      await mkdir(dirname(join(project, file)), { recursive: true });
      await writeFile(join(project, file), `${lines.join("\n")}\n`);
    }
    return startIgnoreCommentScan({
      cwd: project,
      paths: options.paths ?? [],
      directory: join(project, ".taskless/.run/ignore-comments"),
    }).findFor((options.withFindings ?? []).map((file) => finding(file)));
  }

  /** One file per language, each with a comment above line 2 or on it. */
  const LANGUAGES: Record<
    (typeof AST_GREP_LANGUAGES)[number],
    [string, string[]]
  > = {
    Bash: ["a.sh", ["# taskless-ignore: a", "ls"]],
    C: ["a.c", ["/* taskless-ignore: a */", "int a;"]],
    Cpp: ["a.cpp", ["// taskless-ignore: a", "int a;"]],
    CSharp: ["a.cs", ["// taskless-ignore: a", "class A {}"]],
    Css: ["a.css", ["/* taskless-ignore: a */", "a { color: red }"]],
    Dart: ["a.dart", ["/// taskless-ignore: a", "var a = 1;"]],
    Elixir: ["a.ex", ["# taskless-ignore: a", "a = 1"]],
    Go: ["a.go", ["// taskless-ignore: a", "package a"]],
    Haskell: ["a.hs", ["-- taskless-ignore: a", "a = 1"]],
    Hcl: ["a.tf", ["# taskless-ignore: a", "a = 1"]],
    Html: ["a.html", ["<!-- taskless-ignore: a -->", "<p>a</p>"]],
    Java: ["a.java", ["// taskless-ignore: a", "class A {}"]],
    JavaScript: ["a.js", ["// taskless-ignore: a", "a();"]],
    Json: ["a.json", ["// taskless-ignore: a", "{}"]],
    Kotlin: ["a.kt", ["/* taskless-ignore: a */", "val a = 1"]],
    Lua: ["a.lua", ["--[[ taskless-ignore: a ]]", "a = 1"]],
    Markdown: ["a.md", ["<!-- taskless-ignore: a -->", "text"]],
    Nix: ["a.nix", ["# taskless-ignore: a", "{ }"]],
    Php: ["a.php", ["<?php // taskless-ignore: a", "a();"]],
    Python: ["a.py", ["# taskless-ignore: a", "a = 1"]],
    Ruby: ["a.rb", ["# taskless-ignore: a", "a = 1"]],
    Rust: ["a.rs", ["/// taskless-ignore: a", "fn a() {}"]],
    Scala: ["a.scala", ["/* taskless-ignore: a */", "val a = 1"]],
    Solidity: ["a.sol", ["// taskless-ignore: a", "contract A {}"]],
    Swift: ["a.swift", ["/* taskless-ignore: a */", "let a = 1"]],
    Tsx: ["a.tsx", ["// taskless-ignore: a", "a();"]],
    TypeScript: ["a.ts", ["// taskless-ignore: a", "a();"]],
    Yaml: ["a.yml", ["# taskless-ignore: a", "a: 1"]],
    Zig: ["a.zig", ["// taskless-ignore: a", "const a = 1;"]],
  };

  it("finds a comment in every language ast-grep parses", async () => {
    const comments = await find(Object.fromEntries(Object.values(LANGUAGES)));
    const found = Object.fromEntries(
      comments.map((comment) => [comment.file, places([comment])[0]])
    );
    expect(found).toEqual(
      Object.fromEntries(
        Object.values(LANGUAGES).map(([file]) => [
          file,
          // The `<?php` tag shares its line, so the comment covers that line.
          file === "a.php" ? "1>1" : "1>2",
        ])
      )
    );
    expect(comments.every(({ parsed }) => parsed)).toBe(true);
  });

  it("covers its own line, or the next line of code", async () => {
    const comments = await find({
      "a.ts": [
        'const emoji = "😀"; // taskless-ignore: a',
        "// taskless-ignore: a",
        "// @ts-expect-error",
        "/* a comment",
        "   over lines */",
        "covered();",
        "// taskless-ignore: a",
        "",
        "notCovered();",
        "/* taskless-ignore: a */ covered();",
        "// taskless-ignore: a",
        "/* c */ covered();",
        "// taskless-ignore: a",
      ],
    });
    expect(places(comments)).toEqual([
      "1>1",
      "2>6",
      "7>7",
      "10>10",
      "11>12",
      "13>13",
    ]);
  });

  it("reads a line comment in SCSS", async () => {
    const comments = await find({
      "a.scss": ["// taskless-ignore: a", "a { b { c: d } }"],
    });
    expect(places(comments)).toEqual(["1>2"]);
  });

  it("reads JSX comments above an element and beside it", async () => {
    const comments = await find({
      "a.tsx": [
        "const a = (",
        "  <div>",
        "    {/* taskless-ignore: a */}",
        "    <b>covered</b>",
        "    <b>covered</b> {/* taskless-ignore: a */}",
        "  </div>",
        ");",
      ],
    });
    expect(places(comments)).toEqual(["3>4", "5>5"]);
  });

  it("reads Markdown comments, and not the ones it shows", async () => {
    const comments = await find({
      "a.md": [
        "text <!-- taskless-ignore: a --> `<!-- taskless-ignore: no -->`",
        "",
        "- item <!-- taskless-ignore: a -- why -->",
        "- item",
        "  <!-- taskless-ignore: a -->",
        "  covered",
        "",
        "| a |",
        "| - |",
        "| x <!-- taskless-ignore: a --> |",
        "",
        "> <!-- taskless-ignore: a -->",
        "> covered",
        "",
        "```html",
        "<!-- taskless-ignore: no -->",
        "```",
      ],
    });
    expect(comments.flatMap(({ ids }) => ids)).not.toContain("no");
    expect(places(comments)).toEqual(["1>1", "3>3", "5>6", "10>10", "12>13"]);
  });

  it("does not read a string literal", async () => {
    const files = { "a.ts": ['const a = "// taskless-ignore: a";'] };
    expect(await find(files, { withFindings: ["a.ts"] })).toEqual([]);
  });

  it("reads a file no parser reads line by line, only when it has a finding", async () => {
    const files = {
      ".env": ["# taskless-ignore: a", "KEY=1"],
      "a.toml": ["a = 1 # taskless-ignore: a"],
      "a.mdx": ["{/* taskless-ignore: a */}", "text"],
      "a.rst": [".. taskless-ignore: a", "", "text"],
      "a.adoc": ["// taskless-ignore: a", "text"],
      "a.sql": ["-- taskless-ignore: a", "select 1;"],
      "a.vue": ["<!-- taskless-ignore: a -->", "<p>a</p>"],
      // No comments in plain text.
      "a.txt": ["# taskless-ignore: a", "text"],
    };
    expect(await find(files)).toEqual([]);
    const comments = await find(files, { withFindings: Object.keys(files) });
    expect(
      Object.fromEntries(
        comments.map((comment) => [
          comment.file,
          `${String(places([comment])[0])} ${String(comment.parsed)}`,
        ])
      )
    ).toEqual({
      ".env": "1>2 false",
      "a.toml": "1>1 false",
      "a.mdx": "1>2 false",
      "a.rst": "1>3 false",
      "a.adoc": "1>2 false",
      "a.sql": "1>2 false",
      "a.vue": "1>2 false",
    });
  });

  it("reads a comment that touches the code before it, and not a string", async () => {
    const files = {
      "a.sql": ["select 1;--taskless-ignore: a"],
      "a.toml": ['a = "# taskless-ignore: a"'],
    };
    const comments = await find(files, { withFindings: Object.keys(files) });
    expect(comments).toMatchObject([
      { file: "a.sql", covers: { from: 0, to: 0 } },
    ]);
  });

  it("parses a file outside the paths when it has a finding", async () => {
    const comments = await find(
      {
        "src/a.ts": ["a();"],
        "other/b.ts": ["// taskless-ignore: a", "b();"],
      },
      { paths: ["src/a.ts"], withFindings: ["other/b.ts"] }
    );
    expect(comments).toMatchObject([{ file: "other/b.ts", parsed: true }]);
  });

  it("finds a comment a bare ast-grep-ignore hides from the scan", async () => {
    const comments = await find(
      { "a.ts": ["// ast-grep-ignore", "", "// taskless-ignore: a", "a();"] },
      { withFindings: ["a.ts"] }
    );
    expect(places(comments)).toEqual(["3>4"]);
  });

  it("finds both halves of a region when one is hidden from the scan", async () => {
    const comments = await find({
      "a.ts": [
        "// taskless-ignore-start: a",
        "a();",
        "// ast-grep-ignore",
        "// taskless-ignore-end: a",
      ],
    });
    expect(comments.map(({ form }) => form)).toEqual(["start", "end"]);
  });

  it("reads several comments on one line of a file no parser reads", async () => {
    const line =
      "<!-- taskless-ignore-end: a --> <!-- taskless-ignore-start: b -->";
    const comments = await find(
      { "a.mdx": [line] },
      { withFindings: ["a.mdx"] }
    );
    expect(comments.map(({ form, ids }) => [form, ...ids])).toEqual([
      ["end", "a"],
      ["start", "b"],
    ]);
  });

  it("finds a comment once when the paths overlap", async () => {
    const comments = await find(
      { "src/a.ts": ["// taskless-ignore-start: a"] },
      { paths: ["src/a.ts", "src"] }
    );
    expect(comments).toHaveLength(1);
  });
});
