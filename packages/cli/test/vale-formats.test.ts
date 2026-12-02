import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { VALE_FORMAT_TIERS } from "../src/rules/capabilities";
import { findValeBinary } from "../src/rules/vale/binary";
import {
  buildValeGlob,
  CONVERTER_DEPENDENT_EXTENSIONS,
  converterExclusionGlobs,
  converterFor,
  escapeGlobLiteral,
  findConverterDependentFiles,
  skippedFilesNotice,
} from "../src/rules/vale/formats";
import { runVale } from "../src/rules/vale/run";

/**
 * The exclusion derived from the format tiers, and the run that uses it.
 *
 * WHAT VALE DOES WITH AN EXTENSION IS NOT ASSERTED HERE. `VALE_FORMAT_TIERS`
 * lives in `src/rules/capabilities.ts` and every row of it is re-measured
 * against the real binary in `vale-vendor-contract.test.ts` ("Vale engine
 * capabilities"), each tier by the discriminating property only that tier has.
 * This file asserts what our code does *given* those tiers, plus the end-to-end
 * behaviour of a run that contains a converter-dependent file. Two files
 * probing the same extension with different fixtures is how a weaker probe gets
 * to overrule a stronger one, so the probing happens in exactly one of them.
 */

const binary = findValeBinary().path;
const withVale = binary === undefined ? describe.skip : describe;

const workspaces: string[] = [];
afterEach(() => {
  for (const workspace of workspaces.splice(0)) {
    rmSync(workspace, { recursive: true, force: true });
  }
});

/**
 * A DITA topic carrying the token. Through Vale 3.27.0 AsciiDoc was this
 * file's example of a format that needs an external converter; 3.29.0 reads
 * AsciiDoc itself, and DITA (`dita`) is the converter format that remains.
 */
const DITA =
  '<topic id="t"><title>T</title><body><p>Just simply do it.</p></body></topic>\n';

const existenceRule =
  "extends: existence\nmessage: \"Avoid 'simply'\"\nlevel: warning\ntokens:\n  - simply\n";

/**
 * A project whose single rule matches **every** file, which is the scoping that
 * makes the crash reachable: Vale only routes a file to a parser when the
 * configuration gives it a check to run, so a rule scoped `[*.md]` never asks
 * for `dita` in the first place.
 */
function makeProject(documents: Record<string, string>): string {
  const cwd = mkdtempSync(join(tmpdir(), "vale-formats-"));
  workspaces.push(cwd);
  mkdirSync(join(cwd, ".taskless", "rules", "vale", "no-simply"), {
    recursive: true,
  });
  writeFileSync(
    join(cwd, ".taskless", "rules", "vale", "no-simply", "no-simply.yml"),
    existenceRule
  );
  writeFileSync(
    join(cwd, ".taskless", ".vale.ini"),
    "StylesPath = rules/vale\nMinAlertLevel = suggestion\n\n[*]\nno-simply.no-simply = YES\n"
  );
  for (const [path, body] of Object.entries(documents)) {
    const full = join(cwd, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, body);
  }
  return cwd;
}

describe("the format tier table", () => {
  it("derives the exclusion list from the tiers, with nothing hand-written", () => {
    // One place, so the merge with `capabilities.ts` is mechanical: adding a
    // measured entry to the table is the entire change, and no second list can
    // fall behind it.
    const expected = Object.entries(VALE_FORMAT_TIERS)
      .filter(([, tier]) => tier.startsWith("converter:"))
      .map(([extension]) => extension)
      .toSorted();
    expect(expected.length).toBeGreaterThan(0);
    expect([...CONVERTER_DEPENDENT_EXTENSIONS]).toEqual(expected);
    // Every excluded format names the program a user would install. A skip the
    // user cannot act on is only marginally better than a silent one.
    for (const extension of CONVERTER_DEPENDENT_EXTENSIONS) {
      expect(converterFor(`doc${extension}`)).toBeTruthy();
    }
  });

  it("no longer excludes the formats Vale 3.29.0 reads in process", () => {
    // AsciiDoc, reStructuredText and Typst were this list's founding members:
    // through 3.27.0 each one aborted the run on a host without its converter.
    // 3.29.0 reads all three itself, so excluding them now would drop files
    // Vale lints perfectly well. `.asc` is here for the reason it was here
    // before: the third AsciiDoc spelling is the one a transcription drops.
    for (const extension of [
      ".adoc",
      ".asciidoc",
      ".asc",
      ".rst",
      ".rest",
      ".typ",
    ]) {
      expect(converterFor(`guide${extension}`)).toBeUndefined();
    }
  });

  it("reads the extension case-sensitively, exactly as Vale routes it", () => {
    // Measured, not assumed: `doc.dita` exits 2 with an `E100` while
    // `doc.DITA` is read as plain text and exits 0 with findings — even when
    // the uppercase spelling names a lowercase file on a case-insensitive
    // filesystem, because Vale routes on the path string it was handed. This
    // function used to lowercase on the opposite assumption, which named a
    // file Vale had linted normally as one it never checked. The vendor
    // contract pins the binary's half of this.
    expect(converterFor("topics/intro.dita")).toBe("dita");
    expect(converterFor("topics/intro.DITA")).toBeUndefined();
    expect(converterFor("guide.Dita")).toBeUndefined();
  });

  it("treats an unmeasured extension as needing no converter", () => {
    // The safe path and the unknown path are the same path: Vale reads an
    // extension it does not recognize as plain text, which cannot shell out.
    expect(converterFor("script.py")).toBeUndefined();
    expect(converterFor("Makefile")).toBeUndefined();
    expect(converterFor("notes.md")).toBeUndefined();
  });

  it("hands over the formats measured as plaintext, converter-free", () => {
    // `.mkd` and `.mkdn` read as markup and are not — the first table to be
    // written by hand put `.tex` and `.rmd` in the native tier, years before
    // either earned it (`.rmd` on 3.18.0, `.tex` on 3.29.0). Being wrong about the tier is survivable; being wrong about needing
    // a converter is not, because it excludes a file Vale would have linted
    // perfectly well. This is that half of the claim.
    for (const extension of [".mkd", ".mkdn", ".pyi"]) {
      expect(converterFor(`doc${extension}`)).toBeUndefined();
    }
    // The other half, and the reason this list is re-derived rather than
    // remembered: `.typ` was plaintext until Vale 3.18.0 gave Typst a parser
    // that shells out, and converter-free again once 3.29.0 embedded it, so
    // the same extension flips between "must not be excluded" and "must be"
    // from one version to the next.
    expect(converterFor("doc.typ")).toBeUndefined();
    // `.mdx` went the other way in the same release — native now, so excluding
    // it would drop a file Vale reads perfectly well.
    expect(converterFor("doc.mdx")).toBeUndefined();
  });
});

describe("the exclusion glob", () => {
  it("anchors every pattern with **/ so nested files are excluded too", () => {
    // Vale matches a `--glob` against the basename when the pattern contains no
    // `/`, and against the path when it does. Combined with `.taskless/**` the
    // whole expression goes path-wise, and a bare `*.adoc` branch then stops
    // matching `docs/guide.adoc` — excluding the file you tested and not the
    // one in the next directory down.
    for (const pattern of converterExclusionGlobs()) {
      expect(pattern.startsWith("**/*.")).toBe(true);
    }
  });

  it("emits one negated alternation, because Vale honours only one --glob", () => {
    expect(buildValeGlob([".taskless/**", "**/*.adoc"])).toBe(
      "--glob=!{.taskless/**,**/*.adoc}"
    );
  });

  it("emits no flag when there is nothing to exclude", () => {
    expect(buildValeGlob([])).toBeUndefined();
  });
});

describe("escaping a literal path for buildValeGlob's alternation (taskless/cli#323 review)", () => {
  it("escapes every character the alternation would otherwise reinterpret", () => {
    // Mirrors GLOB_METACHARACTERS in git-ignored.ts exactly: the same nine
    // characters, escaped here instead of dropped, because dropping a target
    // file from the per-file retry's exclusion leaves the one file that aborts
    // the run inside it.
    expect(escapeGlobLiteral("big,comma.md")).toBe(String.raw`big\,comma.md`);
    expect(escapeGlobLiteral("a{b}c.md")).toBe(String.raw`a\{b\}c.md`);
    expect(escapeGlobLiteral("weird[1].md")).toBe(String.raw`weird\[1\].md`);
    expect(escapeGlobLiteral("plain.md")).toBe("plain.md");
  });

  withVale("against the real binary", () => {
    it("actually excludes a file whose name contains a comma", () => {
      // Confirmed by hand while investigating this review: unescaped,
      // `--glob=!{big,comma.md}` splits into two patterns — "big" and
      // "comma.md" — neither of which matches the real file, so it is
      // NOT excluded. This is the guard against that regressing.
      const cwd = makeProject({
        "a.md": "Just simply do it.\n",
        "big,comma.md": "Just simply do it.\n",
      });

      const excluded = buildValeGlob([escapeGlobLiteral("big,comma.md")]);
      const result = spawnSync(
        binary as string,
        [
          "--config",
          join(".taskless", ".vale.ini"),
          "--output=JSON",
          "--no-exit",
          excluded as string,
          "--",
          ".",
        ],
        { cwd, encoding: "utf8" }
      );

      // MUTATION CHECK: pass `buildValeGlob(["big,comma.md"])` (unescaped)
      // instead and this fails — Vale's own JSON output then contains
      // "big,comma.md", because the comma split the alternation and
      // neither half matched the real file. Verified locally.
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("a.md");
      expect(result.stdout).not.toContain("big,comma.md");
    });
  });
});

describe("the skipped-files notice", () => {
  it("is absent when nothing was skipped", () => {
    expect(skippedFilesNotice([])).toBeUndefined();
  });

  it("names the files and says the format is unsupported, not that a tool is missing", () => {
    const notice =
      skippedFilesNotice(["topics/intro.dita", "spec/api.xml"]) ?? "";
    expect(notice).toContain("topics/intro.dita");
    expect(notice).toContain("spec/api.xml");
    expect(notice).toContain("every other file was checked normally");
    // The programs are still named — they are the REASON, and a user reading
    // "dita" understands what kind of gap this is.
    expect(notice).toContain("dita");
    expect(notice).toContain("xsltproc");
    // But the notice must not read as an offer. We do not support any format
    // that needs an external program, so telling a user to install one promises
    // a path that is untested, and for `.xml` impossible — an XSLT stylesheet is
    // specific to the document. It would also make behaviour host-dependent:
    // macOS ships /usr/bin/xsltproc and Linux CI images do not, so the same
    // repository would check differently per machine.
    expect(notice).toContain("not supported by this build");
    expect(notice).not.toMatch(/install/i);
    expect(notice).not.toMatch(/\bPATH\b/);
  });

  it("summarizes rather than printing an unbounded file list", () => {
    const files = Array.from({ length: 9 }, (_, index) => `d${index}.dita`);
    const notice = skippedFilesNotice(files) ?? "";
    expect(notice).toContain("9 file(s)");
    expect(notice).toContain("and 4 more");
  });
});

describe("finding converter-dependent files", () => {
  it("finds them at the root and nested, and ignores everything else", async () => {
    const cwd = makeProject({
      "a.md": "simply\n",
      "d.dita": DITA,
      "docs/deep/f.dita": DITA,
      "docs/g.xml": "<doc/>\n",
      "docs/guide.adoc": "= T\n",
      "node_modules/pkg/vendor.dita": DITA,
    });
    expect(await findConverterDependentFiles(cwd, [])).toEqual([
      "d.dita",
      "docs/deep/f.dita",
      "docs/g.xml",
    ]);
  });

  it("answers an explicitly named file from its own name", async () => {
    const cwd = makeProject({ "a.md": "simply\n", "d.dita": DITA });
    expect(await findConverterDependentFiles(cwd, ["a.md", "d.dita"])).toEqual([
      "d.dita",
    ]);
  });

  it("does not name an uppercase-extension file Vale lints normally", async () => {
    // Node's `glob` folds case with the filesystem, so on macOS the pattern
    // matches `docs/GUIDE.DITA` — but Vale routes that to its plain-text
    // reader and lints it. Naming it in the notice would tell the user a file
    // was skipped that was checked, on one platform only. The walk defers to
    // `converterFor`, which is the only thing that models Vale's routing.
    const cwd = makeProject({
      "docs/GUIDE.DITA": DITA,
      "docs/real.dita": DITA,
    });
    expect(await findConverterDependentFiles(cwd, [])).toEqual([
      "docs/real.dita",
    ]);
    expect(await findConverterDependentFiles(cwd, ["docs/GUIDE.DITA"])).toEqual(
      []
    );
  });
});

withVale(
  "runVale against the real binary, with converter-dependent files",
  () => {
    it("still reports every Markdown finding when a DITA file is present", async () => {
      // The bug, as one case. Vale aborts the whole process on the first `E100`
      // and writes nothing at all to stdout, so before the exclusion these three
      // findings did not arrive late or partially — they never existed.
      const cwd = makeProject({
        "a.md": "Just simply do it.\n",
        "b.md": "You can simply run it.\n",
        "c.md": "You simply go.\n",
        "d.dita": DITA,
        "docs/nested.dita": DITA,
      });

      const outcome = await runVale({
        cwd,
        configPath: join(".taskless", ".vale.ini"),
      });

      expect(outcome.status).toBe("ok");
      if (outcome.status !== "ok") return;
      expect(outcome.results.map((result) => result.file).toSorted()).toEqual([
        "a.md",
        "b.md",
        "c.md",
      ]);
    });

    it("says which files it skipped, rather than dropping them silently", async () => {
      // Silence is the bug. A run that quietly checks less than it was asked to
      // is indistinguishable from a clean one, which is exactly how the engine
      // got disabled without anyone noticing.
      const cwd = makeProject({
        "a.md": "Just simply do it.\n",
        "docs/nested.dita": DITA,
      });

      const outcome = await runVale({
        cwd,
        configPath: join(".taskless", ".vale.ini"),
      });

      expect(outcome.status).toBe("ok");
      if (outcome.status !== "ok") return;
      // One skip notice, as one element: the converter-skip advisory is a
      // single notice, not two glued together by a separator.
      expect(outcome.notices).toHaveLength(1);
      expect(outcome.notices[0]).toContain("docs/nested.dita");
      expect(outcome.notices[0]).toContain("dita");
    });

    it("declines a converter-dependent file even when named explicitly", async () => {
      // The one place we override an explicit request. Honouring it does not
      // check that file badly — it aborts the process, so the request would cost
      // the user the rest of their check.
      const cwd = makeProject({
        "a.md": "Just simply do it.\n",
        "d.dita": DITA,
      });

      const outcome = await runVale({
        cwd,
        paths: ["a.md", "d.dita"],
        configPath: join(".taskless", ".vale.ini"),
      });

      expect(outcome.status).toBe("ok");
      if (outcome.status !== "ok") return;
      expect(outcome.results.every((result) => result.file === "a.md")).toBe(
        true
      );
      expect(outcome.results.length).toBeGreaterThan(0);
      expect(outcome.notices).toHaveLength(1);
      expect(outcome.notices[0]).toContain("d.dita");
    });

    it("keeps out of .taskless/ while excluding converter formats", () => {
      // The two exclusions have to travel in one `--glob`, because Vale keeps
      // only the last one. This is the case that catches a future edit that adds
      // a second flag and silently drops the first.
      const cwd = makeProject({
        "a.md": "Just simply do it.\n",
        "d.dita": DITA,
      });
      // The rule's own fixture directory: prose about the machinery, which a
      // whole-project run must not report as a user's finding.
      mkdirSync(
        join(
          cwd,
          ".taskless",
          "rules",
          "vale",
          "no-simply",
          "tests",
          "fail",
          "hedged"
        ),
        { recursive: true }
      );
      writeFileSync(
        join(
          cwd,
          ".taskless",
          "rules",
          "vale",
          "no-simply",
          "tests",
          "fail",
          "hedged",
          "hedged.md"
        ),
        "Just simply do it.\n"
      );

      const result = spawnSync(
        binary as string,
        [
          "--config",
          join(".taskless", ".vale.ini"),
          "--output=JSON",
          "--no-exit",
          buildValeGlob([
            ".taskless/**",
            ...converterExclusionGlobs(),
          ]) as string,
          "--",
          ".",
        ],
        { cwd, encoding: "utf8" }
      );

      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain(".taskless");
      expect(result.stdout).toContain("a.md");
    });
  }
);
