import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { parseDiffFiles } from "../src/util/unified-diff";

const fixtures = resolve(import.meta.dirname, "fixtures/diffs");

async function fixture(name: string): Promise<string> {
  return readFile(resolve(fixtures, name), "utf8");
}

/**
 * Every new-side path in `git-default.diff`, which `git diff --staged` wrote
 * over one staged change of each kind: an added file, a modified file whose
 * hunk adds the text `++ b/fake.ts` (a line that reads as a `+++` header), a
 * deletion, a binary change, a rename with an edit, a path with a space (git
 * appends a tab to its headers), and a non-ASCII path (git C-quotes it).
 */
const EXPECTED = [
  "added.ts",
  "café.md",
  "img.bin",
  "mod.ts",
  "new-name.ts",
  "sp ace/f.ts",
];

describe("parseDiffFiles", () => {
  it("reads every changed file from git's default output", async () => {
    const parsed = parseDiffFiles(await fixture("git-default.diff"));
    expect(parsed.recognized).toBe(true);
    expect(parsed.paths).toEqual(EXPECTED);
  });

  it("strips git's mnemonic prefixes the same way", async () => {
    const parsed = parseDiffFiles(await fixture("git-mnemonic.diff"));
    expect(parsed.paths).toEqual(EXPECTED);
  });

  it("never reads a hunk line as a file header", async () => {
    const parsed = parseDiffFiles(await fixture("git-default.diff"));
    expect(parsed.paths).not.toContain("fake.ts");
  });

  it("drops a deleted file", async () => {
    const parsed = parseDiffFiles(await fixture("git-default.diff"));
    expect(parsed.paths).not.toContain("del.ts");
  });

  it("reads a plain diff -u without git headers", async () => {
    const parsed = parseDiffFiles(await fixture("plain-unified.diff"));
    expect(parsed).toMatchObject({ paths: ["x.txt"], recognized: true });
  });

  it("takes a pure rename's path from its rename line", () => {
    const parsed = parseDiffFiles(
      [
        "diff --git a/src/old.ts b/src/new.ts",
        "similarity index 100%",
        "rename from src/old.ts",
        "rename to src/new.ts",
        "",
      ].join("\n")
    );
    expect(parsed.paths).toEqual(["src/new.ts"]);
  });

  it("drops a deleted binary file, which has no +++ line", () => {
    const parsed = parseDiffFiles(
      [
        "diff --git a/logo.png b/logo.png",
        "deleted file mode 100644",
        "index 1234567..0000000",
        "Binary files a/logo.png and /dev/null differ",
        "",
      ].join("\n")
    );
    expect(parsed).toMatchObject({ paths: [], recognized: true });
  });

  it("reads CRLF line endings", () => {
    const parsed = parseDiffFiles(
      "--- a/x.ts\r\n+++ b/x.ts\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n"
    );
    expect(parsed.paths).toEqual(["x.ts"]);
  });

  it("collapses a file named twice", () => {
    const one = "--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n";
    expect(parseDiffFiles(one + one).paths).toEqual(["x.ts"]);
  });

  it("does not recognize text that is not a unified diff", () => {
    const parsed = parseDiffFiles(
      "src/a.ts --- 1/2 --- TypeScript\n 1 const a = 1;\n"
    );
    expect(parsed).toMatchObject({ paths: [], recognized: false });
  });

  it("reports empty input as recognized nothing", () => {
    expect(parseDiffFiles("")).toMatchObject({ paths: [], recognized: false });
  });

  it("reads the lines each file gains, from git's default output", async () => {
    const { addedLines } = parseDiffFiles(await fixture("git-default.diff"));
    expect(Object.fromEntries(addedLines)).toEqual({
      "added.ts": [{ start: 1, end: 1 }],
      "café.md": [{ start: 1, end: 1 }],
      "img.bin": [],
      "mod.ts": [{ start: 2, end: 2 }],
      "new-name.ts": [{ start: 5, end: 5 }],
      "sp ace/f.ts": [{ start: 1, end: 1 }],
    });
  });

  it("numbers added lines across context, removals and hunks", () => {
    const { addedLines } = parseDiffFiles(
      [
        "--- a/x.ts",
        "+++ b/x.ts",
        "@@ -1,4 +1,5 @@",
        " one",
        "-two",
        "+TWO",
        "+two and a half",
        " three",
        "+three and a half",
        "-four",
        "@@ -20,2 +21,1 @@",
        " twenty",
        "-twenty-one",
        "@@ -30,0 +31,2 @@",
        "+a",
        "+b",
        "",
      ].join("\n")
    );
    expect(addedLines.get("x.ts")).toEqual([
      { start: 2, end: 3 },
      { start: 5, end: 5 },
      { start: 31, end: 32 },
    ]);
  });

  it("says when a hunk is in the combined format a merge prints", () => {
    const combined = parseDiffFiles(
      "diff --cc x.ts\n--- a/x.ts\n+++ b/x.ts\n@@@ -1,1 -1,1 +1,1 @@@\n- a\n -b\n++c\n"
    );
    expect(combined.combined).toBe(true);
    expect(combined.paths).toEqual(["x.ts"]);
    const one = "--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n";
    expect(parseDiffFiles(one).combined).toBe(false);
  });
});
