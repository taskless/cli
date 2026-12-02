import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { findValeBinary } from "../src/rules/vale/binary";
import { findValeGrammars } from "../src/rules/vale/grammars";
import { valeEnvironment } from "../src/rules/vale/run";
import { asValeConfigError } from "../src/rules/vale/map";
import {
  VALE_COMMENT_EXTENSIONS,
  VALE_CONVERTER_READERS,
  VALE_CONVERTER_DEPENDENT,
  VALE_CONVERTER_DEPENDENT_EXTENSIONS,
  VALE_FORMAT_TIERS,
  VALE_MARKUP_EXTENSIONS,
  VALE_PLAINTEXT_EXTENSIONS,
  VALE_VERSION,
  valeCommentList,
  valeConverterList,
  valeMarkupList,
  valePlaintextList,
} from "../src/rules/capabilities";
import { parseValeRuleConfig } from "../src/schemas/vale-config";
import { VALE_CHECK_TYPES } from "../src/schemas/vale-rule";

/**
 * Vale's observable behaviour, pinned.
 *
 * Everything here is a property of a **vendored third-party binary** that we
 * upgrade on Vale's cadence, not ours. `vale-run.test.ts` asserts that our code
 * behaves correctly *given* these; this file asserts the givens, so a Vale
 * upgrade that changes one fails here — naming the assumption and the code that
 * rests on it — instead of surfacing as a mysterious mapping bug.
 *
 * Each case says what breaks if it changes. That is the point of the file: a
 * red test here is a instruction to go change specific code, not a puzzle.
 *
 * These invoke Vale directly rather than through `runVale`, deliberately. A
 * test that went through our wrapper would be asserting our interpretation of
 * Vale, which is the thing under test everywhere else.
 */

const binary = findValeBinary().path;
const grammars = findValeGrammars().path;
const withVale = binary === undefined ? describe.skip : describe;

const workspaces: string[] = [];
afterEach(() => {
  for (const workspace of workspaces.splice(0)) {
    rmSync(workspace, { recursive: true, force: true });
  }
});

function project(
  config: string,
  rules: Record<string, string>,
  documents: Record<string, string>
): string {
  const cwd = mkdtempSync(join(tmpdir(), "vale-contract-"));
  workspaces.push(cwd);
  mkdirSync(join(cwd, ".taskless", "vale", "rules"), { recursive: true });
  writeFileSync(join(cwd, ".taskless", "vale", ".vale.ini"), config);
  for (const [name, body] of Object.entries(rules)) {
    writeFileSync(join(cwd, ".taskless", "vale", "rules", `${name}.yml`), body);
  }
  for (const [path, body] of Object.entries(documents)) {
    writeFileSync(join(cwd, path), body);
  }
  return cwd;
}

/** Invoke Vale exactly as `runVale` does, but capture the raw streams. */
function runRaw(cwd: string, paths: string[], extraArguments: string[] = []) {
  return spawnSync(
    binary as string,
    [
      "--config",
      ".taskless/vale/.vale.ini",
      "--output=JSON",
      ...extraArguments,
      "--",
      ...paths,
    ],
    { cwd, encoding: "utf8", env: valeEnvironment(grammars) }
  );
}

const header = "StylesPath = .\nMinAlertLevel = suggestion\n";

const existence = (token: string, level = "warning") =>
  `extends: existence\nmessage: "Avoid '${token}'"\nlevel: ${level}\ntokens:\n  - ${token}\n`;

/** A project whose single document trips its single rule. */
const findingProject = (level = "warning") =>
  project(
    `${header}\n[*.md]\nrules.no-simply = YES\n`,
    { "no-simply": existence("simply", level) },
    { "doc.md": "Just simply do it.\n" }
  );

/** Exit status of a run at `level`, without `--no-exit`. */
const exitStatusAtLevel = (level: string) =>
  runRaw(findingProject(level), ["doc.md"]).status;

/**
 * Findings in `doc.md` for one rule, enabled as `rules.no-hedging`.
 *
 * The id avoids the token the rules below look for, deliberately: at `raw`
 * scope a directive line is itself linted text, so a rule named `no-simply`
 * that looks for `simply` reports a finding on the marker silencing it.
 */
const hedgingFindings = (rule: string, document: string) => {
  const cwd = project(
    `${header}\n[*.md]\nrules.no-hedging = YES\n`,
    { "no-hedging": rule },
    { "doc.md": document }
  );
  const parsed = JSON.parse(
    runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
  ) as Record<string, unknown[]>;
  return parsed["doc.md"]?.length ?? 0;
};

/**
 * Findings for one rule over one document, as the lines they landed on.
 *
 * The rule is enabled under `[*]` so the document's extension decides only
 * which parser Vale runs, not whether the rule applies. The raw streams and
 * the exit status ride along, for the cases that assert a load failure.
 */
function lines(
  rule: string,
  document: string,
  name = "doc.md"
): {
  lines: number[];
  messages: string[];
  stderr: string;
  status: number | null;
} {
  const cwd = project(
    `${header}\n[*]\nrules.r = YES\n`,
    { r: rule },
    { [name]: document }
  );
  const result = runRaw(cwd, [name], ["--no-exit"]);
  const parsed = JSON.parse(result.stdout || "{}") as Record<
    string,
    Array<{ Line: number; Message: string }>
  >;
  const findings = parsed[name] ?? [];
  return {
    lines: findings.map((finding) => finding.Line),
    messages: findings.map((finding) => finding.Message),
    stderr: result.stderr,
    status: result.status,
  };
}

/** An existence rule over `worth noting`, at some `doc(...)`-bearing scope. */
const hedge = (scope: string) =>
  `extends: existence\nmessage: "hedge: %s"\nlevel: warning\nscope: '${scope}'\ntokens:\n  - worth noting\n`;

/**
 * An existence rule with one `tokens` or `raw` entry, `message: "%s"` so a
 * finding's message is the match, and `extra` lines above the list.
 */
const existenceOver = (
  key: "tokens" | "raw",
  pattern: string,
  extra = ""
): string =>
  `extends: existence\nmessage: "%s"\nlevel: warning\n${extra}${key}:\n  - ${pattern}\n`;

/**
 * A `substitution` rule whose single `swap` key is the pattern under test,
 * `message: "%s -> %s"` so a finding shows the replacement and the match.
 */
const swapPatternRule = (pattern: string): string =>
  `extends: substitution\nmessage: "%s -> %s"\nlevel: warning\nswap:\n  '${pattern}': REPLACED\n`;

/** A `consistency` rule whose single `either` key is the pattern under test. */
const consistencyEither = (key: string): string =>
  `extends: consistency\nmessage: "%s"\nlevel: warning\nnonword: false\neither:\n  '${key}': 'zzzz'\n`;

/** A `conditional` rule whose `first` is the pattern under test. */
const conditionalFirst = (first: string): string =>
  `extends: conditional\nmessage: "%s"\nlevel: warning\nfirst: '${first}'\nsecond: 'zzzz'\n`;

/** A word budget of 8 over whatever `scope` names. */
const budget = (scope: string) =>
  `extends: metric\nmessage: "%s words"\nlevel: error\nscope: '${scope}'\nformula: words\ncondition: "> 8"\n`;

/**
 * Two rules on the assembled layout, `a-rule` then `b-rule`, in id order
 * as `assembleValeConfig` emits them, each matcher carrying the
 * breadcrumb and whatever `extra` lines the case puts beside it. The
 * config is written where the assembler writes it (`.taskless/.vale.ini`,
 * `StylesPath = rules/vale`), so a rule at `rules/vale/<id>/<id>.yml`
 * resolves as `<id>.<id>` exactly as it does under `check`.
 */
function assembled(
  sections: string
): Record<"doc.md" | "docs/inner.md" | "doc.markdown", string[]> {
  const cwd = mkdtempSync(join(tmpdir(), "vale-contract-"));
  workspaces.push(cwd);
  for (const id of ["a-rule", "b-rule"]) {
    mkdirSync(join(cwd, ".taskless", "rules", "vale", id), {
      recursive: true,
    });
    writeFileSync(
      join(cwd, ".taskless", "rules", "vale", id, `${id}.yml`),
      existence(id === "a-rule" ? "alpha" : "bravo")
    );
  }
  writeFileSync(
    join(cwd, ".taskless", ".vale.ini"),
    `StylesPath = rules/vale\nMinAlertLevel = suggestion\n\n${sections}`
  );
  mkdirSync(join(cwd, "docs"));
  const body = "Just alpha and bravo here.\n";
  const names = ["doc.md", "docs/inner.md", "doc.markdown"] as const;
  for (const name of names) writeFileSync(join(cwd, name), body);
  const result = spawnSync(
    binary as string,
    [
      "--config",
      ".taskless/.vale.ini",
      "--output=JSON",
      "--no-exit",
      "--",
      ...names,
    ],
    { cwd, encoding: "utf8", env: valeEnvironment(grammars) }
  );
  expect(result.status, result.stderr).toBe(0);
  const parsed = JSON.parse(result.stdout || "{}") as Record<
    string,
    Array<{ Check: string }>
  >;
  return {
    "doc.md": (parsed["doc.md"] ?? []).map((finding) => finding.Check),
    "docs/inner.md": (parsed["docs/inner.md"] ?? []).map(
      (finding) => finding.Check
    ),
    "doc.markdown": (parsed["doc.markdown"] ?? []).map(
      (finding) => finding.Check
    ),
  };
}
const matcher = (glob: string, id: string, ...extra: string[]) =>
  [`[${glob}]`, `tskl) rule = ${id}`, ...extra, `${id}.${id} = YES`, ""].join(
    "\n"
  );
const A = "a-rule.a-rule";
const B = "b-rule.b-rule";

withVale("Vale vendor contract", () => {
  it("reports its own name in --version", () => {
    // Depended on by: PlatformBinarySpec.identity (/vale/i). If Vale stops
    // saying "vale" here, resolution rejects the real binary as a placeholder
    // and the engine silently reports unavailable.
    const result = spawnSync(binary as string, ["--version"], {
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/vale/i);
  });

  describe("exit codes", () => {
    it("exits 0 with --no-exit despite findings", () => {
      // Depended on by: runVale treating any non-zero exit as Vale failing.
      // Without --no-exit Vale exits non-zero merely for finding something, and
      // every run with a finding would be reported as a failed engine.
      const result = runRaw(findingProject(), ["doc.md"], ["--no-exit"]);
      expect(result.status).toBe(0);
      expect(result.stdout).not.toBe("");
    });

    it("exits non-zero WITHOUT --no-exit only for error-level findings", () => {
      // Measured, and narrower than expected: Vale's exit code keys off
      // SEVERITY, not off having found something. suggestion and warning exit
      // 0 even without --no-exit; only error exits 1. So --no-exit is
      // load-bearing exactly for error-level rules, which is precisely where
      // dropping it would be most damaging — every check with a real violation
      // would be reported as a failed engine rather than as findings.
      expect(exitStatusAtLevel("suggestion")).toBe(0);
      expect(exitStatusAtLevel("warning")).toBe(0);
      expect(exitStatusAtLevel("error")).not.toBe(0);
    });
  });

  it("prints an empty JSON object when there are no findings", () => {
    // Depended on by: runVale parsing stdout and mapping `{}` to no results.
    // Measured — it is `{}`, not an empty stream, so the empty-stdout branch in
    // runVale is insurance rather than the live path. If Vale ever printed a
    // human-readable "no issues" line instead, JSON.parse would fail and a
    // clean run would be reported as a failure.
    const cwd = project(
      `${header}\n[*.md]\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      { "doc.md": "Nothing objectionable.\n" }
    );
    const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("{}");
  });

  it("keys findings by path, with the documented field names", () => {
    // Depended on by: the ValeFinding interface and toValeCheckResults, which
    // pushes the outer key down as `file`. A rename on any of these arrives as
    // `undefined` in a CheckResult rather than as an error.
    //
    // `Suggestions` arrived in 3.21.0, beside `Action` rather than replacing
    // it. Measured: it carries the same replacement a `replace` action names
    // in `Params`, and is `[]` for a rule with no action, a `substitution`
    // included. `toFix` keeps reading `Action`, which is the older and the
    // stricter of the two: `Suggestions` will fill for other action kinds as
    // upstream teaches them to compute a result, and "here is a suggestion"
    // is not the promise `fix` makes.
    const cwd = project(
      `${header}\n[*.md]\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      { "doc.md": "One\nTwo\nJust simply do it.\n" }
    );
    const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
    const parsed = JSON.parse(result.stdout) as Record<
      string,
      Array<Record<string, unknown>>
    >;

    expect(Object.keys(parsed)).toEqual(["doc.md"]);
    const finding = parsed["doc.md"]?.[0];
    expect(finding).toBeDefined();
    expect(Object.keys(finding ?? {}).toSorted()).toEqual([
      "Action",
      "Check",
      "Description",
      "Line",
      "Link",
      "Match",
      "Message",
      "Severity",
      "Span",
      "Suggestions",
    ]);
  });

  it("mirrors a replace action's parameter into Suggestions", () => {
    // Depended on by: nothing yet, and that is the point of pinning it. If
    // `Suggestions` ever carries a replacement `Action.Params` does not (a
    // computed `edit`, say), `toFix` is leaving a real fix on the floor and
    // should be taught to read both. Until then the two agree, and this is
    // what says so.
    const cwd = project(
      `${header}\n[*.md]\nrules.swap = YES\n`,
      {
        swap: `extends: existence\nmessage: "Avoid '%s'"\nlevel: warning\naction:\n  name: replace\n  params:\n    - just\ntokens:\n  - simply\n`,
      },
      { "doc.md": "Just simply do it.\n" }
    );
    const parsed = JSON.parse(
      runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
    ) as Record<
      string,
      Array<{
        Action: { Name: string; Params: string[] };
        Suggestions: string[];
      }>
    >;
    const finding = parsed["doc.md"]?.[0];
    expect(finding?.Action).toEqual({ Name: "replace", Params: ["just"] });
    expect(finding?.Suggestions).toEqual(["just"]);
  });

  it("prefixes check names with the StylesPath directory", () => {
    // Depended on by: stripRulesPrefix. The prefix is the *directory* name, so
    // it is `rules.` only because the engine layout puts styles in
    // `.taskless/vale/rules/`. If that directory is ever renamed, the strip
    // must be renamed with it.
    const cwd = project(
      `${header}\n[*.md]\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      { "doc.md": "Just simply do it.\n" }
    );
    const parsed = JSON.parse(
      runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
    ) as Record<string, Array<{ Check: string }>>;
    expect(parsed["doc.md"]?.[0]?.Check).toBe("rules.no-simply");
  });

  it("reports Span as 1-based inclusive columns on a single line", () => {
    // Depended on by: toValeCheckResult building `range` from Line + Span, with
    // start and end sharing the line. "Just simply do it." puts `simply` at
    // columns 6-11.
    const cwd = project(
      `${header}\n[*.md]\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      { "doc.md": "Just simply do it.\n" }
    );
    const parsed = JSON.parse(
      runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
    ) as Record<string, Array<{ Line: number; Span: [number, number] }>>;
    const finding = parsed["doc.md"]?.[0];
    expect(finding?.Line).toBe(1);
    expect(finding?.Span).toEqual([6, 11]);
  });

  it("accepts exactly [suggestion warning error] as levels", () => {
    // Depended on by: normalizeSeverity. Its default branch is future-proofing
    // *because* of this — Vale refuses anything outside the vocabulary, so a
    // fourth level cannot reach us until Vale adds one. If this test fails
    // because Vale gained a level, normalizeSeverity needs a real case for it.
    const cwd = project(
      `${header}\n[*.md]\nrules.bogus = YES\n`,
      { bogus: existence("simply", "catastrophe") },
      { "doc.md": "Just simply do it.\n" }
    );
    const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
    expect(result.stderr).toContain(
      "must be one of [suggestion warning error]"
    );
  });

  it("emits each accepted level verbatim in Severity", () => {
    for (const level of ["suggestion", "warning", "error"]) {
      const cwd = project(
        `${header}\n[*.md]\nrules.lvl = YES\n`,
        { lvl: existence("simply", level) },
        { "doc.md": "Just simply do it.\n" }
      );
      const parsed = JSON.parse(
        runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
      ) as Record<string, Array<{ Severity: string }>>;
      expect(parsed["doc.md"]?.[0]?.Severity).toBe(level);
    }
  });

  it("sends a config error to stderr with a non-zero exit", () => {
    // Depended on by: runVale's non-zero-exit branch reporting `failed`. This
    // is the measured behaviour — an earlier reading of "exit 0 on stdout" was
    // an artifact of piping through `head` with 2>&1. If Vale ever moves this
    // to stdout with exit 0, the asValeConfigError guard in map.ts becomes
    // load-bearing rather than defensive.
    const cwd = project(
      `${header}\n[*.md]\nrules.bogus = YES\n`,
      { bogus: existence("simply", "catastrophe") },
      { "doc.md": "Just simply do it.\n" }
    );
    const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
    expect(result.status).not.toBe(0);
    expect(result.stdout.trim()).toBe("");
    const parsed = JSON.parse(result.stderr) as { Code?: string };
    expect(parsed.Code).toBe("E201");
  });

  it("reports a config error's Path relative for a target file, absolute for a rule", () => {
    // Depended on by: `targetFileParseError` in run.ts, which uses exactly this
    // distinction to tell "one unreadable TARGET file, exclude it and retry"
    // from "our own rule config is broken, stop". That is the whole mechanism
    // behind taskless/cli#300, and it rests on Vale's choice of path shape
    // rather than on anything this repository controls.
    //
    // Pinned HERE, in the vendor contract, and not only through run.ts's
    // behaviour tests, because of what each one says when it breaks. If Vale
    // starts reporting target files absolutely, run.ts's tests fail with
    // "expected ok to be failed" and someone has to work backwards to the
    // cause. This one names it. The upgrade procedure re-probes this file on
    // every bump, which is the moment the answer can change.
    //
    // The failure direction is the safe one either way: an unrecognised target
    // error stops the run rather than excluding a rule config and continuing,
    // so a change here degrades #300 back to its old behaviour rather than
    // silently checking nothing. Loud, not silent, but still wrong.

    // A target file Vale cannot parse: unquoted colon in its front matter.
    const targetCwd = project(
      `${header}\n[*.md]\nrules.lvl = YES\n`,
      { lvl: existence("simply") },
      {
        "doc.md":
          "---\ndescription: has a colon: right here\n---\n\nJust simply do it.\n",
      }
    );
    const targetError = JSON.parse(
      runRaw(targetCwd, ["doc.md"], ["--no-exit"]).stderr
    ) as { Path?: string };
    expect(targetError.Path).toBe("doc.md");
    expect(isAbsolute(targetError.Path ?? "")).toBe(false);

    // A rule file Vale cannot load, reached through StylesPath rather than
    // named on the command line.
    const ruleCwd = project(
      `${header}\n[*.md]\nrules.bogus = YES\n`,
      { bogus: existence("simply", "catastrophe") },
      { "doc.md": "Just simply do it.\n" }
    );
    const ruleError = JSON.parse(
      runRaw(ruleCwd, ["doc.md"], ["--no-exit"]).stderr
    ) as { Path?: string };
    expect(isAbsolute(ruleError.Path ?? "")).toBe(true);
  });

  it("reports every unreadable target file, one error object each, and lints the rest", () => {
    // Depended on by: `parseValeConfigErrors` in run.ts, which reads stderr
    // as a stream of objects rather than one document. Through 3.24.0 Vale
    // stopped at the first unreadable document: one object, empty stdout.
    // Since 3.26.0 (upstream b5b8e429) it lints the others, prints their
    // alerts, exits 2, and writes one object per unreadable document. Read
    // as one JSON document, two objects did not parse, the narrowing lost
    // every `Path`, and the run failed with every finding gone: #300 again.
    const bad =
      "---\ndescription: has a colon: right here\n---\n\nJust simply do it.\n";
    const cwd = project(
      `${header}\n[*.md]\nrules.lvl = YES\n`,
      { lvl: existence("simply") },
      { "good.md": "Just simply do it.\n", "bad-1.md": bad, "bad-2.md": bad }
    );
    const result = runRaw(
      cwd,
      ["good.md", "bad-1.md", "bad-2.md"],
      ["--no-exit"]
    );
    expect(result.status).toBe(2);
    expect(Object.keys(JSON.parse(result.stdout) as object)).toEqual([
      "good.md",
    ]);
    const objects = result.stderr.trim().split(/\n(?=\{)/);
    expect(
      objects
        .map((object) => (JSON.parse(object) as { Path?: string }).Path)
        .toSorted()
    ).toEqual(["bad-1.md", "bad-2.md"]);
  });

  describe("matcher semantics", () => {
    const rules = {
      "no-simply": existence("simply"),
      "no-very": existence("very"),
    };

    it("unions duplicate matchers rather than last-one-wins", () => {
      // Depended on by: the spec's "duplicate matchers merge" requirement. If
      // Vale switched to last-one-wins, a rule scoped across two matchers would
      // silently stop running.
      const cwd = project(
        `${header}\n[*.md]\nrules.no-simply = YES\n\n[*.md]\nrules.no-very = YES\n`,
        rules,
        { "doc.md": "Just simply do it, very quickly.\n" }
      );
      const parsed = JSON.parse(
        runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
      ) as Record<string, Array<{ Check: string }>>;
      expect(
        (parsed["doc.md"] ?? []).map((finding) => finding.Check).toSorted()
      ).toEqual(["rules.no-simply", "rules.no-very"]);
    });

    /** `{}` means the rule did not run for that file. */
    const ran = (config: string, paths: string[] = ["doc.md"]) =>
      runRaw(
        project(config, rules, {
          "doc.md": "Just simply do it.\n",
        }),
        paths,
        ["--no-exit"]
      ).stdout.trim() !== "{}";

    it("gives a LATER matcher precedence over an earlier one", () => {
      // The spec originally claimed a disable wins "independent of order".
      // Measured against 3.17.1 that is false in both directions, and the
      // spec has been corrected to match. Both orders are asserted here,
      // because checking only the convenient one is exactly how the wrong
      // claim survived: a test named "regardless of order" passed while
      // exercising a single order.
      expect(
        ran(
          `${header}\n[*.md]\nrules.no-simply = YES\n\n[doc.md]\nrules.no-simply = NO\n`
        )
      ).toBe(false);
      expect(
        ran(
          `${header}\n[doc.md]\nrules.no-simply = NO\n\n[*.md]\nrules.no-simply = YES\n`
        )
      ).toBe(true);
    });

    it("keeps the LAST assignment when one matcher sets a key twice", () => {
      // Duplicate `[glob]` sections are merged, and since 3.21.0 the merge
      // keeps the LATER value, so precedence is positional in both
      // directions: across matchers and within one. Through 3.20.0 it was the
      // FIRST value, the opposite of the across-matcher rule above, and this
      // test asserted that.
      //
      // What moved it is upstream 1e4f6ed, "let the project's rule settings
      // win": a rule's level read `Key.String()`, the first of a key's
      // shadowed values, so a package's setting held against the project's
      // own. It now reads the last (`ValueWithShadows`), and a duplicated
      // section in ONE file shadows the same way a package's file does. The
      // two orders below are both asserted, as in the sibling: a test named
      // for one direction that exercised only the convenient order is how the
      // wrong claim survived last time.
      //
      // Depended on by: `assemble.ts`, whose docstring states the rule, and
      // the recipe's guidance that a disable goes AFTER the enable it narrows.
      // That guidance is now right for both shapes. Tooling that appends a
      // disable to an existing matcher writes a line Vale honors, where it
      // used to write one Vale ignored.
      expect(
        ran(
          `${header}\n[*.md]\nrules.no-simply = YES\n\n[*.md]\nrules.no-simply = NO\n`
        )
      ).toBe(false);
      expect(
        ran(
          `${header}\n[*.md]\nrules.no-simply = NO\n\n[*.md]\nrules.no-simply = YES\n`
        )
      ).toBe(true);
    });

    it("keeps the LAST assignment when one section sets a key twice", () => {
      // The same fact without a duplicate section header: two lines for one
      // key in one `[glob]`. Same mechanism (`ValueWithShadows`), same
      // answer, asserted separately because an ini reader could treat a
      // repeated key and a repeated section differently and this file would
      // otherwise not notice.
      expect(
        ran(`${header}\n[*.md]\nrules.no-simply = YES\nrules.no-simply = NO\n`)
      ).toBe(false);
      expect(
        ran(`${header}\n[*.md]\nrules.no-simply = NO\nrules.no-simply = YES\n`)
      ).toBe(true);
    });
  });

  it("matches existence tokens case-sensitively by default", () => {
    // Depended on by: every fixture we author, and by anyone writing a rule.
    // `Simply` does not match the token `simply`. This cost real time once —
    // a verify fixture that read as a bug in the verifier rather than as a
    // fixture that never matched. If Vale ever changes this default, rules
    // that relied on case sensitivity start firing on prose they ignored.
    const cwd = project(
      `${header}\n[*.md]\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      { "doc.md": "Simply put, simply.\n" }
    );
    const parsed = JSON.parse(
      runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
    ) as Record<string, Array<{ Span: [number, number] }>>;
    // One finding: the lowercase occurrence only.
    expect(parsed["doc.md"]).toHaveLength(1);
  });

  it("ignores a `tskl)` breadcrumb key in the config", () => {
    // Depended on by: the spec's breadcrumb requirement — Taskless writes
    // `tskl) rule = <id>` keys into .vale.ini and relies on Vale's ini parser
    // accepting and ignoring them. If Vale ever validates unknown keys, every
    // committed config becomes unreadable at once.
    const cwd = project(
      `${header}\n[*.md]\ntskl) rule = no-simply\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      { "doc.md": "Just simply do it.\n" }
    );
    const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout) as Record<string, unknown[]>;
    expect(parsed["doc.md"]).toHaveLength(1);
  });

  describe("comment directives", () => {
    // A directive pair at a list item's continuation indent, with no blank
    // line separating it from the prose it wraps. Both halves matter: the
    // indent is what fails CommonMark's HTML-block test, and the absence of a
    // blank line is what leaves the directive inline INSIDE the paragraph.
    //
    // SIX SPACES UNDER A `- ` BULLET IS FOUR PAST THE CONTENT COLUMN, WHICH IS
    // THE INDENTED-CODE THRESHOLD, AND IT IS STILL A PARAGRAPH. An indented
    // code block cannot interrupt a paragraph, so with no blank line these are
    // lazy continuation lines however deep they sit. Measured, same rule and
    // same indent: no blank line reports 2, and inserting one before each line
    // reports 0 because the content is then a code block and code is not
    // prose. `unzoned` asserting 2 below is what holds that distinction in
    // place — a fixture that had drifted into a code block would report 0, and
    // the zoned assertion of 1 could not then pass either.
    const zoned = [
      "- **A bullet.** Some lead-in text here.",
      "      <!-- vale rules.no-hedging = NO -->",
      "      A sentence that simply hedges inside the zone.",
      "      <!-- vale rules.no-hedging = YES -->",
      "      A sentence that simply hedges after the zone.",
      "",
    ].join("\n");
    const unzoned = zoned.replaceAll(/^ *<!-- vale.*\n/gm, "");

    const rawRule =
      "extends: existence\nmessage: \"Avoid 'simply'\"\nlevel: warning\n" +
      "scope: raw\ntokens:\n  - simply\n";

    it("honors a directive at a continuation indent", () => {
      // Depended on by: the exception-zone guidance in `create-vale-rule`,
      // which tells an author where a zone may go and what it costs.
      //
      // NEW IN 3.20.0, AND THE OLD BEHAVIOUR WAS SILENT. Through 3.19.0 an
      // inline pair was read once per block, so the NO and the YES cancelled
      // out before the paragraph was linted and the zone did nothing at all —
      // no error, no warning, the words still reported. Measured: 3.19.0
      // reports both sentences here, 3.20.0 only the one after the YES.
      //
      // If this regresses, the recipe is teaching a zone that silently does
      // not apply, which is worse than teaching that zones are unavailable.
      expect(hedgingFindings(existence("simply"), unzoned)).toBe(2);
      expect(hedgingFindings(existence("simply"), zoned)).toBe(1);
    });

    it("honors a directive for a `scope: raw` rule", () => {
      // Depended on by: the same guidance, which until 3.20.0 had to say that
      // choosing `raw` gave up case-by-case exemption entirely.
      //
      // `raw` rules run after ResetComments and never saw a directive before
      // 3.20.0, which records the region each directive covers and suppresses
      // a located alert inside one. Measured on this document: 3.19.0 reports
      // both sentences, 3.20.0 one.
      //
      // THE RULE IS NAMED `no-hedging` RATHER THAN `no-simply` ON PURPOSE. At
      // `raw` scope the directive line is itself linted text, so a rule whose
      // token appears in its own name matches the `<!-- vale rules.no-simply
      // ... -->` line and reports a finding on the directive that silences it.
      expect(hedgingFindings(rawRule, unzoned)).toBe(2);
      expect(hedgingFindings(rawRule, zoned)).toBe(1);
    });
  });

  /**
   * How an `existence` rule's `raw` list is read, and what `nonword` does and
   * does not govern. Both from the 2026-09-21 dogfood notes (taskless/cli#360):
   * a second `raw` entry added to a working rule never fired, and its fail
   * fixture failed, with no error anywhere.
   *
   * Depended on by: the `validate` advisory in `schemas/vale-rule.ts` that
   * warns on a multi-entry `raw`, and the recipe's guidance to write
   * alternation as one `(a|b)` entry. If Vale ever started treating the
   * entries as alternatives the advisory would be telling authors to fix a
   * rule that works.
   */
  describe("existence `raw` entries join into one pattern", () => {
    /** Two entries, each a real pattern on its own. */
    const twoEntries =
      'extends: existence\nmessage: "%s"\nlevel: warning\nraw:\n' +
      '  - "\\\\bstops being\\\\b"\n' +
      '  - "[^.]{0,20}\\\\band becomes\\\\b"\n';
    /** The same two patterns as one entry, alternated. */
    const oneAlternation =
      'extends: existence\nmessage: "%s"\nlevel: warning\nraw:\n' +
      '  - "(\\\\bstops being\\\\b|[^.]{0,20}\\\\band becomes\\\\b)"\n';
    const secondOnly = "It and becomes fun.\n";
    const firstOnly = "It stops being fun.\n";
    const both = "It stops being dull and becomes fun.\n";

    it("never matches an entry on its own", () => {
      // Vale joins `raw` with no separator (`strings.Join(rule.Raw, "")`),
      // so the list is one regex whose pieces happen to be on separate
      // lines. A line that matches only the second entry is silent, and so
      // is one that matches only the first.
      expect(lines(twoEntries, secondOnly).lines).toEqual([]);
      expect(lines(twoEntries, firstOnly).lines).toEqual([]);
    });

    it("matches the entries in sequence, as the one regex they became", () => {
      expect(lines(twoEntries, both).messages).toEqual([
        "stops being dull and becomes",
      ]);
    });

    it("joins three the same way: the middle entry alone is silent", () => {
      const three =
        'extends: existence\nmessage: "%s"\nlevel: warning\nraw:\n' +
        '  - "alpha"\n  - "bravo"\n  - "charlie"\n';
      expect(
        lines(three, "bravo alone. alphabravocharlie together.\n").messages
      ).toEqual(["alphabravocharlie"]);
    });

    it("fires on either branch when the alternation is inside one entry", () => {
      // The form the recipe teaches. Same two patterns, one entry.
      expect(lines(oneAlternation, secondOnly).messages).toEqual([
        "It and becomes",
      ]);
      expect(lines(oneAlternation, firstOnly).messages).toEqual([
        "stops being",
      ]);
    });
  });

  describe("lookaround and backreferences compile", () => {
    // Vale compiles EVERY pattern with `regexp2` in RE2 compatibility mode,
    // unconditionally -- `regexp2.Compile(expr, regexp2.RE2)`, the whole body
    // of `Compile` in `internal/regex/regex.go:63`. There is no Go-`regexp`
    // path and nothing falls back to anything, so constructs Go's own engine
    // has never had are simply available. The recipe said the opposite from
    // topic v1 (2026-08-13, the commit that introduced the claim) through v12,
    // and sent authors off to split a rule that one pattern expresses. v13
    // (taskless/cli#371) fixed the user-facing conclusion but explained it
    // with a two-engine fallback that does not exist; v14 (taskless/cli#392)
    // corrects the explanation. The conclusion is pinned against the binary
    // rather than restated in prose: if a future Vale narrows the engine,
    // these go red and the recipe's step 3 is wrong again.
    //
    // The recipe scopes the claim to `tokens` and `swap`, so those are
    // measured here too rather than inferred from `raw`. They do not behave
    // the same, and the two differences below are why the prose now carries
    // caveats instead of a flat "they work".
    //
    // Each case is asserted in both directions. A pattern that fails to
    // compile produces no findings at all, which is indistinguishable from a
    // pattern that compiled and did not match, so the negative half alone
    // would pass for the wrong reason.
    it("matches a backreference to an earlier group", () => {
      const repeated = existenceOver("raw", String.raw`'\b(\w+) \1\b'`);
      expect(lines(repeated, "A the the repeated word.\n").messages).toEqual([
        "the the",
      ]);
      expect(lines(repeated, "A sentence with no repeat.\n").lines).toEqual([]);
    });

    it("matches a lookahead", () => {
      const ahead = existenceOver("raw", "'foo(?= bar)'");
      expect(lines(ahead, "We wrote foo bar here.\n").messages).toEqual([
        "foo",
      ]);
      expect(lines(ahead, "We wrote foo baz here.\n").lines).toEqual([]);
    });

    it("matches a lookbehind", () => {
      const behind = existenceOver("raw", "'(?<=x )y'");
      expect(lines(behind, "Here is x y now.\n").messages).toEqual(["y"]);
      expect(lines(behind, "Here is z y now.\n").lines).toEqual([]);
    });

    // A `tokens` entry is wrapped in `\b…\b` (the block below pins that
    // wrapping directly), and the trailing `\b` lands AFTER a trailing
    // lookahead, because the lookahead is zero-width and leaves the position
    // where the match ended. So the boundary is tested between the match and
    // whatever the lookahead peeked at. With a space there it is a boundary
    // and the rule fires; with a word character it is not, and the pattern
    // cannot match at all however the document is written. `raw` is inserted
    // verbatim and has no such limit, which is the one case where the recipe
    // has to send an author to `raw` for a lookaround.
    it("wraps a `tokens` lookahead in the implicit word boundaries", () => {
      const spaced = existenceOver("tokens", "'foo(?= bar)'");
      expect(lines(spaced, "We wrote foo bar here.\n").messages).toEqual([
        "foo",
      ]);
      expect(lines(spaced, "We wrote foo baz here.\n").lines).toEqual([]);

      // The lookahead peeks at a word character, so the appended `\b` can
      // never hold. Silent under `tokens`, fires under `raw`.
      const glued = "'foo(?=bar)'";
      expect(
        lines(existenceOver("tokens", glued), "We wrote foobar.\n").lines
      ).toEqual([]);
      expect(
        lines(existenceOver("raw", glued), "We wrote foobar.\n").messages
      ).toEqual(["foo"]);
    });

    // `swap` takes the same lookaround, so the recipe's "X but not when
    // followed by Y" advice holds for a substitution rule.
    it("matches lookaround in a `swap` key", () => {
      const ahead = swapPatternRule("foo(?= bar)");
      expect(lines(ahead, "We wrote foo bar here.\n").messages).toEqual([
        "REPLACED -> foo",
      ]);
      expect(lines(ahead, "We wrote foo baz here.\n").lines).toEqual([]);

      const behind = swapPatternRule("(?<=x )y");
      expect(lines(behind, "Here is x y now.\n").messages).toEqual([
        "REPLACED -> y",
      ]);
      expect(lines(behind, "Here is z y now.\n").lines).toEqual([]);
    });

    // ...but a backreference is SILENTLY inert in a `swap` key, where the
    // identical pattern fires under both `tokens` and `raw`. Nothing is
    // written to stderr and the rule loads, so a `swap` rule built on `\1`
    // looks healthy and never fires at all.
    //
    // The cause is not the regex engine, which is the same `regexp2` here as
    // everywhere else. It is that NO CAPTURE GROUP SURVIVES A SWAP KEY.
    // `NewSubstitution` (`internal/check/substitution.go`) compiles all of a
    // rule's keys into one alternation, wrapping each key in a group of its
    // own so the index of the group that matched says which replacement to
    // offer (`tokens += "(" + regexstr + ")|"`). Those wrappers must be
    // numbered 1..n, so any group the author wrote is rewritten away first by
    // `convertCaptureGroups`, whose pattern is `(?<!\\)\((?!\?)` -> `(?:`.
    //
    // That is why the four cases below all behave the same despite differing
    // in whether there is a group to convert: Vale's guard skips the rewrite
    // when the key has no capturing `(`, and then `\1` is the wrapper
    // directly. Either way `\1` is a self-reference to the group still being
    // matched.
    //
    // Depended on by: the `swap` backreference REJECTION in
    // `src/schemas/vale-rule.ts` (and its tests in
    // `vale-schema-contract.test.ts`), which is a hard error. If Vale ever
    // makes these work, this test goes red and that error must come out.
    it("silently ignores a backreference in a `swap` key", () => {
      const repeated = "A the the repeated word.\n";

      // The control: a literal key over the same document does fire.
      expect(lines(swapPatternRule("the the"), repeated).messages).toEqual([
        "REPLACED -> the the",
      ]);

      for (const pattern of [String.raw`(\w+) \1`, String.raw`(the) \1`]) {
        const swapped = lines(swapPatternRule(pattern), repeated);
        expect(swapped.lines, `swap key ${pattern}`).toEqual([]);
        expect(swapped.stderr, `swap key ${pattern}`).toBe("");
        // The same pattern under `tokens` and `raw`, for contrast.
        expect(
          lines(existenceOver("tokens", `'${pattern}'`), repeated).messages
        ).toEqual(["the the"]);
        expect(
          lines(existenceOver("raw", `'${pattern}'`), repeated).messages
        ).toEqual(["the the"]);
      }
    });

    // The half a "does the key have a capture group?" detector would miss.
    // Neither of these has one, so Vale's rewrite never runs -- and both are
    // just as inert, because the number they reference belongs to Vale's own
    // wrapper. The schema's detector therefore looks for the backreference and
    // never for the group.
    it("ignores a `swap` backreference with no capture group to convert", () => {
      const repeated = "A the the repeated word.\n";
      for (const pattern of [String.raw`the \1`, String.raw`(?:\w+) \1`]) {
        const swapped = lines(swapPatternRule(pattern), repeated);
        expect(swapped.lines, `swap key ${pattern}`).toEqual([]);
        expect(swapped.stderr, `swap key ${pattern}`).toBe("");
      }
    });

    // Inside a character class `\1` is an OCTAL escape, not a backreference,
    // so the key works and the schema must not reject it. This is the one
    // case that makes the detector's character-class bookkeeping mandatory
    // rather than polish: there is no suppression mechanism in the CLI, so a
    // false positive here leaves an author with no recourse.
    it("honors `\\1` inside a character class, where it is an octal escape", () => {
      expect(
        lines(swapPatternRule(String.raw`[\1a]bc`), "Here is abc now.\n")
          .messages
      ).toEqual(["REPLACED -> abc"]);
    });

    // The other forms the detector must not mistake for a backreference, each
    // measured firing: an escaped backslash then a literal digit, and escaped
    // parentheses.
    it("honors keys that only look like backreferences", () => {
      expect(
        lines(swapPatternRule(String.raw`a\\1b`), "here a\\1b now.\n").messages
      ).toEqual([String.raw`REPLACED -> a\1b`]);
      expect(
        lines(swapPatternRule(String.raw`q\(1\)z`), "here q(1)z now.\n")
          .messages
      ).toEqual(["REPLACED -> q(1)z"]);
    });

    // The asymmetry worth teaching beside the rejection: `$1` in the swap
    // VALUE does work, because `subMsg` re-applies the ORIGINAL, unconverted
    // key to the observed text to expand it. Only the key is affected by the
    // rewrite, so "capture groups are useless in a substitution rule" would be
    // the wrong lesson to take from the rejection.
    it("expands `$1` in a `swap` value from the unconverted key", () => {
      const rule =
        'extends: substitution\nmessage: "%s"\nlevel: warning\nswap:\n' +
        "  'colour(s?)': 'color$1'\n";
      expect(lines(rule, "Many colours here.\n").messages).toEqual(["colors"]);
      expect(lines(rule, "One colour here.\n").messages).toEqual(["color"]);
    });

    // The mirror of the trailing-lookahead case above, and the recipe
    // documented only one direction until v14. A `tokens` entry is wrapped in
    // `\b…\b`, and the LEADING `\b` lands BEFORE a leading lookbehind, so the
    // boundary is tested between whatever the lookbehind peeked at and the
    // match. With a word character there it is not a boundary and the pattern
    // cannot match at all. `swap` wraps the same way and behaves the same;
    // `raw` is verbatim and fires.
    it("wraps a leading lookbehind in the implicit word boundaries", () => {
      const glued = String.raw`(?<=x)foo`;
      const document = "We wrote xfoo here.\n";
      expect(
        lines(existenceOver("tokens", `'${glued}'`), document).lines
      ).toEqual([]);
      expect(lines(swapPatternRule(glued), document).lines).toEqual([]);
      expect(
        lines(existenceOver("raw", `'${glued}'`), document).messages
      ).toEqual(["foo"]);
    });

    // The blast radius, measured rather than assumed. `swap` is the only
    // pattern field with this defect: `consistency` wraps each `either` key in
    // a NAMED group (`(?P<chk2>…)`, `internal/check/consistency.go`) and
    // regexp2 numbers named groups after unnamed ones, so the author's `\1`
    // still points at the author's group; `conditional` compiles `first` and
    // `second` directly with no wrapping at all. If a future Vale widens
    // `convertCaptureGroups` to either, these go red and the schema's
    // rejection has to widen with it.
    //
    // Each direction is asserted, because a pattern that fails to compile and
    // a pattern that compiled and did not match are indistinguishable from a
    // finding count alone.
    it("honors a backreference in a `consistency` key", () => {
      const both = "A the the repeat and a zzzz here.\n";
      const neither = "A the cat sat and a zzzz here.\n";

      // The literal control establishes what "working" looks like: both forms
      // present flags the minority spelling, one form alone says nothing.
      expect(lines(consistencyEither("the the"), both).messages).toEqual([
        "zzzz",
      ]);
      expect(lines(consistencyEither("the the"), neither).lines).toEqual([]);

      // The backreference tracks it exactly, so it matched.
      const backref = consistencyEither(String.raw`(\w+) \1`);
      expect(lines(backref, both).messages).toEqual(["zzzz"]);
      expect(lines(backref, neither).lines).toEqual([]);
    });

    it("honors a backreference in a `conditional` first", () => {
      const repeated = "A the the repeated word.\n";
      const satisfied = "A the the repeated word and zzzz.\n";

      expect(lines(conditionalFirst("the the"), repeated).messages).toEqual([
        "the the",
      ]);
      for (const first of [String.raw`(\w+) \1`, String.raw`(the) \1`]) {
        expect(
          lines(conditionalFirst(first), repeated).messages,
          first
        ).toEqual(["the the"]);
        expect(lines(conditionalFirst(first), satisfied).lines, first).toEqual(
          []
        );
      }
    });
  });

  describe("`nonword` governs `tokens`, not `raw`", () => {
    // Vale wraps the pattern in `\b…\b` only when the rule has `tokens` and
    // `nonword` is unset, and `raw` is inserted verbatim either way. So a
    // `tokens` entry that starts or ends on punctuation needs `nonword: true`
    // to be reachable at all (`\b` needs a word character on one side), while
    // a `raw` pattern edged on punctuation fires with or without it. The
    // corpus row `field/existence+nonword` (`vale-corpus.ts`) proves the
    // em dash token fires WITH the key; this is the other half, that it is
    // silent without it, and that `raw` does not care.
    //
    // Depended on by: the recipe's `nonword` guidance, which must say which
    // key the flag is for. Issue #360's worked example carries `nonword:
    // true` beside a `raw` list, where it is harmless and does nothing.
    const emDash = "This is a sentence — with an em dash.\n";
    const twist = "That is the twist. Yes.\n";
    const twistPattern = String.raw`"(The|That|This) is the twist\\."`;
    const NONWORD = "nonword: true\n";

    it("a punctuation-only token is silent until nonword: true", () => {
      expect(lines(existenceOver("tokens", '"—"'), emDash).lines).toEqual([]);
      expect(
        lines(existenceOver("tokens", '"—"', NONWORD), emDash).messages
      ).toEqual(["—"]);
    });

    it("a raw pattern edged on punctuation fires with or without it", () => {
      expect(lines(existenceOver("raw", '"—"'), emDash).messages).toEqual([
        "—",
      ]);
      expect(
        lines(existenceOver("raw", '"—"', NONWORD), emDash).messages
      ).toEqual(["—"]);
      expect(lines(existenceOver("raw", twistPattern), twist).messages).toEqual(
        ["That is the twist."]
      );
      expect(
        lines(existenceOver("raw", twistPattern, NONWORD), twist).messages
      ).toEqual(["That is the twist."]);
    });
  });

  /**
   * Which scopes see YAML front matter. From the same dogfood notes
   * (taskless/cli#361): a `scope: raw` casing rule flagged `target: taskless`
   * in blog front matter, where lowercase is a machine key.
   *
   * Depended on by: the recipe's scope guidance, which must say that `raw`
   * (and, measured here, the default scope) lint front matter as prose, and
   * that `frontmatter.<key>` is how a rule reaches one key and nothing else.
   */
  describe("front matter under each scope", () => {
    // `taskless` on line 2 (a front-matter value) and line 5 (body prose).
    const document =
      "---\ntarget: taskless\n---\n\nSee taskless in the body.\n";
    const at = (scope: string) =>
      lines(
        existenceOver(
          "tokens",
          "taskless",
          scope === "" ? "" : `scope: ${scope}\n`
        ),
        document
      ).lines;

    it("`raw` lints a front-matter value as text", () => {
      expect(at("raw")).toEqual([2, 5]);
    });

    it("so do `text` and the default scope", () => {
      // The surprise is not confined to `raw`. A rule with no `scope` at all
      // reads the front matter too, so the recipe cannot say "just drop
      // `scope: raw`" as the fix.
      expect(at("text")).toEqual([2, 5]);
      expect(at("")).toEqual([2, 5]);
    });

    it("`paragraph` and `sentence` skip it", () => {
      expect(at("paragraph")).toEqual([5]);
      expect(at("sentence")).toEqual([5]);
    });

    it("`frontmatter.<key>` reaches that key and never the body", () => {
      expect(at("frontmatter.target")).toEqual([2]);
      // A key the document does not have: silent, not an error.
      expect(at("frontmatter.title")).toEqual([]);
    });

    it("`frontmatter` reaches the block and never the body", () => {
      expect(at("frontmatter")).toEqual([2]);
    });

    it("`occurrence` with `min: 1` at `raw` can require a field", () => {
      // The flip side, and the shape the recipe now recommends for "a draft
      // needs a description". `(?m)` is what lets `^` and `$` anchor to a
      // line inside the raw text.
      const requireDescription =
        'extends: occurrence\nmessage: "needs a description"\nlevel: error\n' +
        "scope: raw\nmin: 1\ntoken: '(?m)^description: .+$'\n";
      const without = "---\ntitle: x\n---\n\nBody.\n";
      const withField =
        "---\ntitle: x\ndescription: a real one\n---\n\nBody.\n";
      expect(lines(requireDescription, without).lines).toEqual([1]);
      expect(lines(requireDescription, withField).lines).toEqual([]);
      // No front matter at all is the same shortfall, reported the same way.
      expect(lines(requireDescription, "Body only.\n").lines).toEqual([1]);
    });
  });

  /**
   * What 3.21.0 added that a rule under `.taskless/rules/vale/` can reach.
   *
   * Each case is a behaviour the recipe or the changeset now promises, so
   * each says what promise breaks. Not here, deliberately: TextFSM Views and
   * the `conditional` check's `in` key. Both need a View file under
   * `<StylesPath>/config/views/`, a directory the rule layout has no home
   * for, so neither can be made to work through this CLI — `in` is a
   * measured member of the field table (see `vale-corpus.ts`,
   * `field/conditional+in`) and every use of it fails at load.
   */
  describe("Vale 3.21.0", () => {
    // Two `h2` sections. `worth noting` appears once in each, on lines 5 and
    // 9, so a selection of one section is told from the other by the line.
    const adr = [
      "# Use a bearer token",
      "",
      "## Context",
      "",
      "It is worth noting that this hedges.",
      "",
      "## Decision",
      "",
      "We will issue tokens. It is worth noting that too.",
      "",
    ].join("\n");
    const inContext = 'doc(section:has(> h2:contains("Context")))';

    describe("doc(...) selects elements by CSS selector", () => {
      // Depended on by: the `doc(` family in `src/schemas/vale-rule.ts` and
      // the recipe's guidance on scoping a rule to one section of a
      // document. If any shape here stops firing, `validate` is accepting a
      // scope that Vale silently ignores, which is the failure that module
      // exists to catch.

      it("narrows a text scope to blocks inside the selected element", () => {
        expect(lines(hedge(`text & ${inContext}`), adr).lines).toEqual([5]);
      });

      it("narrows a sentence scope the same way", () => {
        expect(lines(hedge(`sentence & ${inContext}`), adr).lines).toEqual([5]);
      });

      it("negates to everything outside the element", () => {
        expect(lines(hedge(`~${inContext}`), adr).lines).toEqual([9]);
      });

      it("lints a selected container as one block on its own", () => {
        // A standalone term lints what is INSIDE the element as one block. A
        // section is a container. A match is still placed where it lies in
        // the file (line 5, not the section's line 3); it is a metric, which
        // has no match, that reports at the block's first line — see below.
        expect(lines(hedge(inContext), adr).lines).toEqual([5]);
      });

      it("reads a leaf element's own text when chained", () => {
        // `text & doc(h2)` reads the heading's own block. On 3.21.0 and
        // 3.22.0 it was the only spelling that did: `doc(h2)` alone matched
        // nothing, with no error anywhere, and the recipe taught the chained
        // form around that. 3.23.0 made the standalone form fire too (pinned
        // in the 3.23.0 block below), so the chained one is no longer the
        // workaround, but it is still what the recipe shows, and if it stops
        // firing the recipe is wrong.
        const heading = `extends: existence\nmessage: "%s"\nlevel: warning\nscope: 'SCOPE'\ntokens:\n  - Decision\n`;
        expect(
          lines(heading.replace("SCOPE", "text & doc(h2)"), adr).lines
        ).toEqual([7]);
      });

      it("rejects a selector it cannot compile at load, with E201", () => {
        // Depended on by: the schema's decision NOT to parse the selector.
        // That is safe only while Vale reports a bad one itself, loudly and
        // at load. If this ever becomes a silent no-op, the schema has to
        // grow a selector check.
        const result = lines(hedge("doc(h2[)"), adr);
        expect(result.status).not.toBe(0);
        const diagnostic = asValeConfigError(JSON.parse(result.stderr));
        expect(diagnostic?.Code).toBe("E201");
        expect(diagnostic?.Text).toContain("invalid selector in 'doc(...)'");
      });

      it("lets a metric measure the selected block rather than the document", () => {
        // Depended on by: the changeset's claim that a word budget can be
        // put on one section. `words` over the whole document is 20; over
        // the Decision section it is 11, and over Context it is 7, so a
        // budget of 8 separates the three answers.
        expect(
          lines(budget('doc(section:has(> h2:contains("Decision")))'), adr)
            .lines
        ).toEqual([7]);
        expect(lines(budget(inContext), adr).lines).toEqual([]);
      });
    });

    it("lets a metric honor an ordinary scope instead of forcing the summary", () => {
      // Depended on by: any metric rule that declares a scope. Through
      // 3.20.0 `NewMetric` overwrote the scope with `summary`, so a
      // `scope: sentence` metric measured the whole document; 3.21.0 keeps
      // a declared scope (`measuredScope`) and only an absent one, or
      // `text`, still means the document. The fixture separates the two:
      // the document is 6 words, every sentence is 2, so a budget of 3 fires
      // on the old reading and not on the new.
      const perSentence = `extends: metric\nmessage: "%s words"\nlevel: error\nscope: sentence\nformula: words\ncondition: "> 3"\n`;
      const whole = perSentence.replace("scope: sentence\n", "");
      const document = "One two. Three four. Five six.\n";
      expect(lines(perSentence, document).lines).toEqual([]);
      expect(lines(whole, document).lines).toEqual([1]);
    });

    it("reports a sequence match once under a negated scope", () => {
      // Depended on by: any `sequence` rule with `scope: ~code` or similar,
      // the spelling the recipe suggests for keeping a grammar rule out of
      // inline code. Upstream #1169 says 3.20.0 reported each match twice.
      // MEASURED AGAINST THE 3.20.0 BINARY, IT DID NOT, on this shape or on
      // upstream's own (`pattern: widget` / `pattern: arrived, skip: 1`
      // under `~list`): both binaries report one. Upstream's regression test
      // dispatches blocks by hand below the linter, so whatever de-duplicated
      // the pair on the way out is above it. Pinned at one anyway, because
      // that is the number a rule author sees and the number the recipe's
      // guidance assumes; the ledger says "nothing to do unless you see one".
      const modal = `extends: sequence\nmessage: "%s is a modal and a verb"\nlevel: warning\nscope: "~code"\ntokens:\n  - tag: MD\n  - tag: VB\n`;
      expect(lines(modal, "We could keep sessions.\n").lines).toEqual([1]);
    });

    describe("BlockIgnores and TokenIgnores apply to HTML", () => {
      // Depended on by: a rule's own `.vale.ini`, which is carried into the
      // assembled config verbatim, so an `[*.html]` matcher can carry these
      // keys. Through 3.20.0 both were silently ignored for `.html`.
      const document =
        '<p>Just simply do it.</p>\n<div class="skip"><p>Also simply here.</p></div>\n<p>And [[simply]] too.</p>\n';
      const html = (extra: string) => {
        const cwd = project(
          `${header}\n[*.html]\nrules.no-simply = YES\n${extra}`,
          { "no-simply": existence("simply") },
          { "doc.html": document }
        );
        const parsed = JSON.parse(
          runRaw(cwd, ["doc.html"], ["--no-exit"]).stdout
        ) as Record<string, Array<{ Line: number }>>;
        return (parsed["doc.html"] ?? []).map((finding) => finding.Line);
      };

      it("reads every occurrence without them", () => {
        expect(html("")).toEqual([1, 2, 3]);
      });

      it("drops a block a BlockIgnores pattern matches", () => {
        expect(
          html('BlockIgnores = (?s)<div class="skip">.*?</div>\n')
        ).toEqual([1, 3]);
      });

      it("drops a token a TokenIgnores pattern matches", () => {
        expect(html(String.raw`TokenIgnores = \[\[.*?\]\]` + "\n")).toEqual([
          1, 2,
        ]);
      });
    });

    it("rejects an unknown action name at load, taking the run with it", () => {
      // Depended on by: `actionMessages` in `src/schemas/vale-rule.ts`,
      // which exists because of this. Measured on 3.20.0: the rule loaded,
      // and a document its token matched died with an `E100` carrying no
      // path, while a document it did not match linted normally. 3.21.0
      // checks the action when the rule loads, and a load failure is one
      // E201 for the whole run — the second rule here is valid and reports
      // nothing, on a document where the first would not even have fired.
      const cwd = project(
        `${header}\n[*.md]\nrules.no-simply = YES\nrules.act = YES\n`,
        {
          "no-simply": existence("simply"),
          act: `extends: existence\nmessage: "%s"\nlevel: warning\naction:\n  name: bogus\ntokens:\n  - just\n`,
        },
        { "doc.md": "Just simply do it.\n" }
      );
      const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
      expect(result.status).toBe(2);
      expect(result.stdout.trim()).toBe("");
      const diagnostic = asValeConfigError(JSON.parse(result.stderr));
      expect(diagnostic?.Code).toBe("E201");
      expect(diagnostic?.Text).toBe("unknown action 'bogus'");
    });

    describe("a Jupyter notebook is read cell by cell", () => {
      // Depended on by: the `.ipynb` row of VALE_FORMAT_TIERS, which the
      // markup probe above pins by tier only. These pin what the tier means
      // for a notebook, which the changeset states: Markdown cells as
      // Markdown, code cells as their kernel's comments, nothing else.
      const simply = existence("simply");
      const cells = (rows: NotebookCell[], name = "nb.ipynb") =>
        lines(simply, notebook(rows), name);

      it("lints a code cell's comments and not its code", () => {
        expect(
          cells([{ cell_type: "code", source: ["x = 1\n", "# simply\n"] }])
            .lines
        ).toHaveLength(1);
        expect(
          cells([{ cell_type: "code", source: ["simply = 1\n"] }]).lines
        ).toHaveLength(0);
      });

      it("skips raw cells and outputs", () => {
        expect(
          cells([{ cell_type: "raw", source: ["simply raw\n"] }]).lines
        ).toHaveLength(0);
        expect(
          cells([
            {
              cell_type: "code",
              source: ["x = 1\n"],
              outputs: [
                { output_type: "stream", name: "stdout", text: ["simply\n"] },
              ],
            },
          ]).lines
        ).toHaveLength(0);
      });

      it("places a finding on the notebook file's own line", () => {
        // The fixture puts each cell on its own line: line 3 is the first
        // cell, line 4 the second. A finding in the second cell's Markdown
        // is reported at line 4 of the .ipynb, not at line 2 of the cell.
        expect(
          cells([
            { cell_type: "code", source: ["x = 1\n"] },
            { cell_type: "markdown", source: ["One.\n", "Two simply.\n"] },
          ]).lines
        ).toEqual([4]);
      });
    });
  });

  /**
   * What 3.22.0 changed under a rule this CLI assembles, and what it added.
   *
   * The first group is the one that moved the config schema: every case is
   * measured against the exact shape `assembleValeConfig` writes, because the
   * question is not "what does Vale do with `BasedOnStyles`" but "what does
   * Vale do with the file this CLI hands it". Every case here was run against
   * the 3.21.0 binary as well, and the comments record what that one said.
   */
  describe("Vale 3.22.0", () => {
    describe("an empty BasedOnStyles clears what a file inherited from earlier matchers", () => {
      // Depended on by: `vale-config-no-based-on-styles` in
      // `src/schemas/vale-config.ts`, migration 0008, and the recipe's
      // `.vale.ini` template, which through 3.21.0 told every author to
      // write `BasedOnStyles =` in every matcher. Upstream c2d62437, "let an
      // empty BasedOnStyles reset a file's inherited rule settings". The
      // word doing the damage is INHERITED: it is not only bundled styles
      // that are cleared but every `<id>.<id> = YES` an earlier matcher set
      // for the file, and the assembled config is every rule's matchers in
      // id order. Measured on 3.21.0, every case in this group fired both
      // rules on every file both globs reach.

      it("spares two rules whose globs are byte-identical, which Vale merges", () => {
        // The shape the recipe's template produces when every rule uses
        // `[*.md]`, and the reason this repository's own five rules did not
        // notice: duplicate section headers fold into one section, so there
        // is no earlier section to inherit from.
        const findings = assembled(
          matcher("*.md", "a-rule", "BasedOnStyles =") +
            "\n" +
            matcher("*.md", "b-rule", "BasedOnStyles =")
        );
        expect(findings["doc.md"]).toEqual([A, B]);
        expect(findings["docs/inner.md"]).toEqual([A, B]);
      });

      it("silences the earlier rule wherever a later, different glob also matches", () => {
        // `[*.md]` and `[*.{md,markdown}]` reach the same `.md` files and
        // are not the same section, so b-rule's `BasedOnStyles =` clears
        // a-rule's enable on every one of them. 3.21.0: both fire on doc.md.
        const findings = assembled(
          matcher("*.md", "a-rule", "BasedOnStyles =") +
            "\n" +
            matcher("*.{md,markdown}", "b-rule", "BasedOnStyles =")
        );
        expect(findings["doc.md"]).toEqual([B]);
        expect(findings["docs/inner.md"]).toEqual([B]);
        expect(findings["doc.markdown"]).toEqual([B]);
      });

      it("silences the earlier rule under a narrower later glob", () => {
        // 3.21.0: docs/inner.md reported both.
        const findings = assembled(
          matcher("*.md", "a-rule", "BasedOnStyles =") +
            "\n" +
            matcher("docs/**", "b-rule", "BasedOnStyles =")
        );
        expect(findings["doc.md"]).toEqual([A]);
        expect(findings["docs/inner.md"]).toEqual([B]);
      });

      it("is decided by position, so id order decides which rule survives", () => {
        // The same two matchers with the ids swapped: now `[docs/**]` comes
        // first and `[*.md]` clears IT under docs/. Which rule a project
        // loses depends on how its rule ids sort, which is the property
        // that made this a schema rejection rather than a documented trap.
        // 3.21.0: docs/inner.md reported both.
        const findings = assembled(
          matcher("docs/**", "a-rule", "BasedOnStyles =") +
            "\n" +
            matcher("*.md", "b-rule", "BasedOnStyles =")
        );
        expect(findings["doc.md"]).toEqual([B]);
        expect(findings["docs/inner.md"]).toEqual([B]);
      });

      it("does nothing when neither rule writes the key", () => {
        // What migration 0008 leaves behind, and what the schema now
        // requires. Same answer on 3.21.0.
        const findings = assembled(
          matcher("*.md", "a-rule") + "\n" + matcher("docs/**", "b-rule")
        );
        expect(findings["doc.md"]).toEqual([A]);
        expect(findings["docs/inner.md"]).toEqual([A, B]);
      });

      it("turns a rule off under its own later matcher that carries only the key", () => {
        // A single rule's second matcher with `BasedOnStyles =` and no
        // assignment at all: the rule is off under docs/. 3.21.0: on.
        const findings = assembled(
          matcher("*.md", "a-rule", "BasedOnStyles =") +
            "\n[docs/**]\ntskl) rule = a-rule\nBasedOnStyles =\n"
        );
        expect(findings["doc.md"]).toEqual([A]);
        expect(findings["docs/inner.md"]).toEqual([]);
      });

      it("reaches every rule when a NO matcher carries the key", () => {
        // The recipe's exclusion shape with the key copied into the NO
        // block: a-rule's `[docs/**] NO` also silences b-rule under docs/.
        // Without the key, the same config reports b-rule there, on both
        // binaries.
        const withKey = assembled(
          matcher("*.md", "a-rule", "BasedOnStyles =") +
            "\n" +
            matcher("*.md", "b-rule", "BasedOnStyles =") +
            "\n[docs/**]\ntskl) rule = a-rule\nBasedOnStyles =\na-rule.a-rule = NO\n"
        );
        expect(withKey["docs/inner.md"]).toEqual([]);
        const without = assembled(
          matcher("*.md", "a-rule") +
            "\n" +
            matcher("*.md", "b-rule") +
            "\n[docs/**]\ntskl) rule = a-rule\na-rule.a-rule = NO\n"
        );
        expect(without["docs/inner.md"]).toEqual([B]);
      });
    });

    describe("UNSET", () => {
      // The same upstream commit's second half. Recorded because the schema
      // accepts only YES and NO as a value, and an author reading the release
      // notes will ask whether UNSET should be a third. Measured: as a
      // rule's value it behaves as NO on both binaries (3.21.0 reads any
      // value that is not YES as off), and at the STYLE level, the shape
      // the release note describes, it does not reach a rule this CLI
      // enabled by name. Nothing here is a reason to accept it.

      it("as a rule's value turns the rule off, like NO", () => {
        const findings = assembled(
          matcher("*.md", "a-rule") +
            "\n" +
            matcher("*.md", "b-rule") +
            "\n[docs/**]\na-rule.a-rule = UNSET\n"
        );
        expect(findings["doc.md"]).toEqual([A, B]);
        expect(findings["docs/inner.md"]).toEqual([B]);
      });

      it("at the style level leaves a rule enabled by name alone", () => {
        const findings = assembled(
          matcher("*.md", "a-rule") +
            "\n" +
            matcher("*.md", "b-rule") +
            "\n[docs/**]\na-rule = UNSET\n"
        );
        expect(findings["docs/inner.md"]).toEqual([A, B]);
      });
    });

    it("loads no bundled style when no BasedOnStyles is written anywhere", () => {
      // Depended on by: `buildIsolatingConfig`, the generator's `probe()`
      // and `runOne` in `vale-schema-contract.test.ts`, which wrote
      // `BasedOnStyles =` on the belief that its absence let `Vale.Spelling`
      // fire on a fixture. It never did; measured the same on 3.21.0. The
      // control proves the bait works: naming the style fires all of it.
      const bait =
        "Teh alpha is very very good, so utilize it. Recieve the the thing.\n";
      const checks = (section: string) => {
        const cwd = project(
          `${header}\n[*.md]\n${section}rules.no-alpha = YES\n`,
          { "no-alpha": existence("alpha") },
          { "doc.md": bait }
        );
        const parsed = JSON.parse(
          runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
        ) as Record<string, Array<{ Check: string }>>;
        return [
          ...new Set((parsed["doc.md"] ?? []).map((finding) => finding.Check)),
        ].toSorted();
      };
      expect(checks("")).toEqual(["rules.no-alpha"]);
      expect(checks("BasedOnStyles = Vale\n")).toEqual([
        "Vale.Repetition",
        "Vale.Spelling",
        "rules.no-alpha",
      ]);
    });

    describe("a negated inline scope blanks the element's text out of the block", () => {
      // Depended on by: the recipe's scope guidance and the `~link` /
      // `~strong` / `~emphasis` corpus rows. Upstream 79a48752. Through
      // 3.21.0 `~link` only kept the rule off the link's own fragment; the
      // paragraph the link sits in still carried the link text, so a token
      // inside the link was reported from the paragraph. 3.22.0 blanks the
      // element out of the paragraph, rune for rune, so positions after it
      // hold. The inline scopes it applies to are `link`, `strong`,
      // `emphasis` and `code`, from `inlineScopes` in
      // `internal/check/scope.go`; the release note's `text.raw` and
      // `paragraph.link` are not operands on either binary, and the corpus
      // records both as inert.
      const document =
        "Plain bogus one. See [bogus link](http://x) and **bogus strong** and *bogus em* and `bogus code`.\n\n# Heading bogus\n";
      const at = (scope: string) =>
        lines(hedge(scope).replace("worth noting", "bogus"), document).lines;
      /** The spans on line 1 at `scope`, for the rune-for-rune claim. */
      const spans = (scope: string) => {
        const cwd = project(
          `${header}\n[*]\nrules.r = YES\n`,
          { r: hedge(scope).replace("worth noting", "bogus") },
          { "doc.md": document }
        );
        const parsed = JSON.parse(
          runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
        ) as Record<string, Array<{ Line: number; Span: [number, number] }>>;
        return (parsed["doc.md"] ?? [])
          .filter((finding) => finding.Line === 1)
          .map((finding) => finding.Span);
      };

      it("reaches every prose occurrence at `text`", () => {
        // Five: plain, link, strong, emphasis, heading. Inline code was
        // never prose, on any version.
        expect(at("text")).toEqual([1, 1, 1, 1, 3]);
      });

      it("drops the link text under ~link, keeping the paragraph", () => {
        // 3.21.0: five.
        expect(at("~link")).toEqual([1, 1, 1, 3]);
        expect(at("text & ~link")).toEqual([1, 1, 1, 3]);
      });

      it("drops strong and emphasis text under their negations", () => {
        // 3.21.0: five.
        expect(at("~strong & ~emphasis")).toEqual([1, 1, 3]);
      });

      it("combines with a block negation", () => {
        // `~heading` was already honored; `~link` now is too. 3.21.0: four.
        expect(at("~heading & ~link")).toEqual([1, 1, 1]);
      });

      it("keeps the positions after a blanked element", () => {
        // The strong text sits after the link. Its span is the same with
        // and without the link blanked, which is the rune-for-rune claim.
        expect(spans("~link")).toEqual([
          [7, 11],
          [51, 55],
          [71, 75],
        ]);
        expect(spans("text")).toEqual([
          [7, 11],
          [23, 27],
          [51, 55],
          [71, 75],
        ]);
      });

      it("does not know the release note's dotted spellings", () => {
        expect(at("text.raw")).toEqual([]);
        expect(at("~text.raw")).toEqual([1, 1, 1, 1, 3]);
        expect(at("paragraph.link")).toEqual([]);
        expect(at("~paragraph.link")).toEqual([1, 1, 1, 1, 3]);
      });
    });

    describe("a [formats] key can be a file name or a glob", () => {
      // Depended on by: nothing this CLI writes. The assembled header
      // carries no `[formats]`, and a rule's own `.vale.ini` cannot: the
      // schema reads `[formats]` as a matcher named `formats` and refuses
      // it for the breadcrumb it lacks and the foreign key it assigns
      // (`vale-config-schema.test.ts`). Pinned so the tier table's claim
      // that an extension decides the parser stays a claim about THIS
      // config: a `[formats]` line would move a file between tiers, and
      // 3.22.0 widened what such a line can name. Upstream 6c2d99d9.
      // Measured on 3.21.0: the file-name and glob keys were accepted and
      // ignored, so NOTES was linted as plain text and the fence fired.
      const fenced = "Prose simply.\n\n```\nsimply fenced\n```\n";
      const under = (formats: string, name: string) => {
        const cwd = project(
          `${header}\n${formats}[*]\nrules.no-simply = YES\n`,
          { "no-simply": existence("simply") },
          { [name]: fenced }
        );
        const parsed = JSON.parse(
          runRaw(cwd, [name], ["--no-exit"]).stdout
        ) as Record<string, Array<{ Line: number }>>;
        return (parsed[name] ?? []).map((finding) => finding.Line);
      };

      it("routes a file with no extension to Markdown by its name", () => {
        expect(under("", "NOTES")).toEqual([1, 4]);
        expect(under("[formats]\nNOTES = md\n\n", "NOTES")).toEqual([1]);
      });

      it("routes a glob's files to Markdown", () => {
        expect(under("", "thing.special")).toEqual([1, 4]);
        expect(under("[formats]\n*.special = md\n\n", "thing.special")).toEqual(
          [1]
        );
      });

      it("still routes by bare extension, the shape 3.21.0 had", () => {
        expect(under("[formats]\nspecial = md\n\n", "thing.special")).toEqual([
          1,
        ]);
      });
    });

    it("places a front-matter finding at the field's own position, every occurrence", () => {
      // Depended on by: `toValeCheckResults`, which passes `Line` and `Span`
      // through, and any `frontmatter` or `frontmatter.<key>` rule. Upstream
      // 5ab91a5d: alerts were placed by searching the file for the field's
      // text, so a token appearing twice in one field was found once (the
      // first occurrence, on 3.21.0), and a value that also appeared earlier
      // in the file could be placed on the wrong line. Now the field's own
      // span is used.
      const cwd = project(
        `${header}\n[*]\nrules.r = YES\n`,
        {
          r: `extends: existence\nmessage: "%s"\nlevel: warning\nscope: frontmatter\ntokens:\n  - bogus\n`,
        },
        {
          "doc.md":
            "---\ntitle: bogus\ndescription: bogus twice bogus\n---\n\nbogus body.\n",
        }
      );
      const parsed = JSON.parse(
        runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
      ) as Record<string, Array<{ Line: number; Span: [number, number] }>>;
      expect(
        (parsed["doc.md"] ?? []).map((finding) => [
          finding.Line,
          ...finding.Span,
        ])
      ).toEqual([
        [2, 8, 12],
        [3, 14, 18],
        [3, 26, 30],
      ]);
    });

    it("lints a rule file's message and description, not its patterns", () => {
      // Depended on by: nothing under `check`, which excludes `.taskless/`
      // before Vale runs, so `.taskless/rules/vale/<id>/<id>.yml` is never a
      // target (`vale-run.test.ts` pins the exclusion). Pinned because a
      // project that keeps other Vale styles outside `.taskless/` under a
      // `[*.yml]` matcher now sees fewer findings from them. Upstream
      // f2785853. Measured on 3.21.0: every line was prose, so `link`,
      // `tokens` and `exceptions` fired too (six findings).
      const style =
        'extends: existence\nmessage: "Avoid bogus wording"\ndescription: |\n  A bogus description.\nlevel: warning\nlink: https://x/bogus\ntokens:\n  - bogus\n  - "(?i)bogus-pattern"\nexceptions:\n  - bogus-exception\n';
      const cwd = project(
        `${header}\n[*]\nrules.r = YES\n`,
        { r: existence("bogus"), other: style },
        {}
      );
      const target = join(".taskless", "vale", "rules", "other.yml");
      const parsed = JSON.parse(
        runRaw(cwd, [target], ["--no-exit"]).stdout
      ) as Record<string, Array<{ Line: number }>>;
      expect((parsed[target] ?? []).map((finding) => finding.Line)).toEqual([
        2, 4,
      ]);
    });

    it("lints a one-line MDX element's text", () => {
      // Upstream 49422de5. The other MDX changes in the release (indented
      // blocks, an expression followed by prose) measured the same on both
      // binaries for the shapes tried and are not pinned. 3.21.0: line 7
      // absent.
      const document =
        'import X from "y"\n\n# Heading bogus\n\nProse bogus {expr} after bogus.\n\n<Note>bogus inside one-line element</Note>\n\n    indented bogus block\n';
      expect(
        lines(
          hedge("text").replace("worth noting", "bogus"),
          document,
          "page.mdx"
        ).lines
      ).toEqual([3, 5, 5, 7, 9]);
    });

    it("checks the parts of an identifier under split: true", () => {
      // Upstream 85992f2a. 3.21.0 accepted the key, reported `recieveData`
      // whole and missed `getHTTPResponsze_v2` entirely. The `split` field
      // is a measured member of the `spelling` field table, so the schema
      // already accepts it; this pins what it does.
      const cwd = project(
        `${header}\n[*]\nrules.sp = YES\n`,
        {
          sp: 'extends: spelling\nmessage: "spell: %s"\nlevel: warning\nsplit: true\n',
        },
        { "doc.md": "Call getHTTPResponsze_v2 and recieveData now.\n" }
      );
      const parsed = JSON.parse(
        runRaw(cwd, ["doc.md"], ["--no-exit"]).stdout
      ) as Record<string, Array<{ Match: string; Span: [number, number] }>>;
      expect(
        (parsed["doc.md"] ?? []).map((finding) => [
          finding.Match,
          ...finding.Span,
        ])
      ).toEqual([
        ["Responsze", 13, 21],
        ["recieve", 30, 36],
      ]);
    });
  });

  describe("Vale 3.23.0", () => {
    // Every case below was run against both binaries, 3.22.0 and 3.23.0, on
    // the same fixture, and differs between them. Each is a narrowing or a
    // closed trap: findings appear where a rule was inert, or disappear from
    // text that was never prose. Nothing here fails a run.

    it("reads a leaf element on its own, where 3.22.0 was inert", () => {
      // Upstream 459d3cda, "Selectors Level 4 in doc(...)". Through 3.22.0 a
      // standalone `doc(h2)` selected the heading and linted what was inside
      // it as one block, which for a leaf is nothing: no finding, no error.
      // The corpus row `scope/doc-leaf-standalone` recorded that as a
      // divergence and the recipe taught `text & doc(h2)` around it. Both
      // spellings now fire on the same line.
      const document = "# Title\n\n## Decision\n\nWe will do it.\n";
      const heading = `extends: existence\nmessage: "%s"\nlevel: warning\nscope: 'SCOPE'\ntokens:\n  - Decision\n`;
      expect(
        lines(heading.replace("SCOPE", "doc(h2)"), document).lines
      ).toEqual([3]);
      expect(
        lines(heading.replace("SCOPE", "text & doc(h2)"), document).lines
      ).toEqual([3]);
    });

    describe("a comment addressed to a tool is not read", () => {
      // Upstream 0ea6b7a1, "mask doc-comment conventions". 3.22.0 linted each
      // of these directive comments as prose, so a rule over comments fired
      // on a linter's suppression list. The ordinary comment beside each one
      // is the control: the file is still comment-aware, only the directive
      // is dropped. The masking is per language: a `// eslint-disable` line
      // in a `.go` file is still read, because it is not Go's convention.
      const rule = existence("simply");

      it("drops a Go //nolint line", () => {
        expect(
          lines(rule, "//nolint:simply\n// simply here\nfunc f() {}\n", "a.go")
            .lines
        ).toEqual([2]);
      });

      it("drops a Python # noqa line", () => {
        expect(
          lines(rule, "# noqa: simply\n# simply here\nx = 1\n", "a.py").lines
        ).toEqual([2]);
      });

      it("drops a JavaScript eslint-disable line", () => {
        expect(
          lines(
            rule,
            "// eslint-disable-next-line simply\n// simply here\nconst a = 1;\n",
            "a.js"
          ).lines
        ).toEqual([2]);
      });
    });

    it("does not read a docstring's :param: field as prose", () => {
      // Same upstream commit. The docstring's own sentence is still linted;
      // the field naming the parameter is not. 3.22.0 reported both.
      const document =
        'def f(simply):\n    """Do it simply.\n\n    :param simply: a flag\n    """\n';
      expect(lines(existence("simply"), document, "a.py").lines).toEqual([2]);
    });
  });

  describe("Vale 3.24.0", () => {
    // Each case below was run against 3.22.0 and 3.24.0 on the same fixture.
    // The first three are what assembly and `runVale` rest on, the next two
    // change which findings a rule reports, and the last is a narrowing that
    // `formats.ts` does not take advantage of yet.

    it("warns W101 about a key it does not recognise inside a matcher", () => {
      // Upstream's `validateLevel` now says what it ignores. Through 3.23.0
      // an unknown key in a matcher was read as a rule switched off, in
      // silence, which is what made `tskl) rule = <id>` a safe breadcrumb.
      // Now it costs one W101 per matcher on every run, and that line ahead
      // of a fatal error's JSON broke the #300 narrowing. Assembly comments
      // the breadcrumb out for that reason (`valeRuleBlock` in assemble.ts).
      // If this ever becomes an error, the breadcrumb must leave the file
      // Vale reads before the next bump.
      const cwd = project(
        `${header}\n[*.md]\ntskl) rule = no-simply\nrules.no-simply = YES\n`,
        { "no-simply": existence("simply") },
        { "doc.md": "Just simply do it.\n" }
      );
      const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
      expect(result.status).toBe(0);
      expect(result.stderr.trim()).toBe(
        "W101 'tskl) rule' isn't a section option; Vale is ignoring it."
      );
      const parsed = JSON.parse(result.stdout) as Record<string, unknown[]>;
      expect(parsed["doc.md"]).toHaveLength(1);
    });

    it("says nothing about a commented breadcrumb", () => {
      // The other half of the assembly fix: the commented form is silent.
      const cwd = project(
        `${header}\n[*.md]\n# tskl) rule = no-simply\nrules.no-simply = YES\n`,
        { "no-simply": existence("simply") },
        { "doc.md": "Just simply do it.\n" }
      );
      const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
      expect(result.status).toBe(0);
      expect(result.stderr).toBe("");
    });

    it("writes its warnings first, one per line, then a fatal error's JSON", () => {
      // The order `splitValeWarnings` in run.ts rests on. A misspelled level
      // is new in 3.24.0 too: read as off, as before, but now said.
      const cwd = project(
        `${header}\n[*.md]\nstray key = x\nrules.no-simply = YES\nrules.other = maybe\n`,
        { "no-simply": existence("simply") },
        {
          "doc.md": "Just simply do it.\n",
          "bad.md": "---\nd: a: b\n---\n\nsimply\n",
        }
      );
      const result = runRaw(cwd, ["doc.md", "bad.md"], ["--no-exit"]);
      expect(result.status).toBe(2);
      const [first, second, ...rest] = result.stderr.split("\n");
      expect(first).toBe(
        "W101 'stray key' isn't a section option; Vale is ignoring it."
      );
      expect(second).toBe(
        "W101 'rules.other = maybe' isn't YES, NO, UNSET, or a level; Vale is switching the rule off."
      );
      const error = JSON.parse(rest.join("\n")) as Record<string, unknown>;
      expect(error).toMatchObject({ Code: "E201", Path: "bad.md" });
    });

    it("drops a C# ReSharper or NOSONAR comment", () => {
      // Upstream 8cbda873 gave C# its own grammar; 3.23.0 read `.cs` with the
      // C one, which is why the tier did not move. What moved is the 3.23.0
      // directive masking reaching C#: both lines below were linted as prose.
      // The plain comment is the control.
      expect(
        lines(
          existence("simply"),
          "// ReSharper disable simply\n// NOSONAR simply\n// simply here\nint x = 1;\n",
          "a.cs"
        ).lines
      ).toEqual([3]);
    });

    it("keeps a non-breaking space after a link as a word break", () => {
      // Upstream 84deb6c3. Through 3.23.0 the U+00A0 after inline markup was
      // dropped, fusing `there` and `simply` into one word, so a token after
      // a link went unmatched. It now fires.
      expect(
        lines(existence("simply"), "Go [there](x)\u00A0simply now.\n").lines
      ).toEqual([1]);
    });

    it("does not parse a file no rule runs on, converter or not", () => {
      // Upstream bc8b91d8. Through 3.23.0 a file was parsed whenever any
      // matcher named a rule for it, even to switch it off, so an `.adoc`
      // under `[*.adoc] rule = NO` still aborted the run. Now it is skipped
      // unparsed. `formats.ts` still excludes every converter-dependent file
      // by extension, which stays correct: a rule that IS on still crashes.
      const cwd = project(
        `${header}\n[*]\nrules.no-simply = YES\n\n[*.adoc]\nrules.no-simply = NO\n`,
        { "no-simply": existence("simply") },
        { "doc.md": "Just simply do it.\n", "doc.adoc": "We simply do it.\n" }
      );
      const result = runRaw(cwd, ["doc.md", "doc.adoc"], ["--no-exit"]);
      expect(result.status, result.stderr).toBe(0);
      const parsed = JSON.parse(result.stdout) as Record<string, unknown[]>;
      expect(parsed["doc.md"]).toHaveLength(1);
      expect(parsed["doc.adoc"]).toBeUndefined();
    });
  });
});

/**
 * The reach `src/rules/capabilities.ts` publishes, pinned by probe.
 *
 * A separate top-level block from the contract suite above, because it asserts
 * something different: those cases pin how Vale behaves when we drive it, these
 * pin a constant we transcribed *from* it.
 *
 * PROBE-MEASURED, BECAUSE VALE SELF-REPORTS NOTHING. There is no `--list-formats`
 * and no capability listing anywhere in the binary, so the only way to know
 * which tier an extension lands in is to lint a file and look at what came
 * back. Each tier therefore has its own discriminating fixture rather than a
 * shared one — on ordinary prose all three tiers are indistinguishable, which
 * is exactly how a wrong claim would survive a lazier test:
 *
 * - **markup** is separated from plaintext by a construct only a real parser
 *   skips (a fenced code block, an Org `#` line, an HTML comment).
 * - **comment-only** is separated from plaintext by the NEGATIVE — the same
 *   token on a bare non-comment line must yield nothing. A file type that fires
 *   on both is the plaintext fallback wearing a code extension.
 * - **plaintext** is the tier that needs no separating — a bare line fires —
 *   but the entries listed in it do: each names a construct a parser WOULD have
 *   skipped, and the probe asserts Vale lints it. That is the assertion that
 *   `.mkd` and `.mkdn` are not markup, and it is the one the first
 *   hand-written table got backwards. It is also the assertion that expires: on
 *   3.17.1 `.rmd` belonged here, and 3.18.0 gave it a real parser and moved it
 *   into MARKUP_FIXTURES; `.tex` did the same on 3.29.0.
 * - **converter-dependent** is separated from everything by failing.
 *
 * See taskless/cli#151.
 */
/** The comment syntax Vale must see through, per extension. */
/**
 * A correct comment for `extension`, which is the whole difficulty of this
 * file: a wrong delimiter reads exactly like absent support. `.css` looks
 * unsupported if fed `//` and is comment-aware with a block comment; `.pod` is
 * linted as Perl, so a `#` comment fires while a `=head1` POD block does not.
 */
function comment(extension: string): string {
  const HASH = new Set([
    ".ex",
    ".exs",
    ".jl",
    ".pl",
    ".pm",
    ".ps1",
    ".pod",
    ".py",
    ".py3",
    ".pyw",
    ".r",
    ".R",
    ".rb",
  ]);
  if (HASH.has(extension)) return "# simply\n";
  if (extension === ".css") return "/* simply */\n";
  // Vale 3.18.0 parses PHP with tree-sitter, so a comment only counts inside
  // real PHP — on 3.17.1 a bare `// simply` was linted without the open tag.
  if (extension === ".php") return "<?php\n// simply\n";
  // QDoc documentation lives in a `/*! */` block, not an ordinary comment.
  if (extension === ".qdoc") return "/*!\n    simply\n*/\n";
  if (extension === ".hs" || extension === ".lua") return "-- simply\n";
  if (extension === ".clj") return "; simply\n";
  return "// simply\n";
}

/** A cell of a Jupyter notebook, as the fixture builder below needs it. */
interface NotebookCell {
  cell_type: "markdown" | "code" | "raw";
  source: string[];
  outputs?: unknown[];
}

/**
 * A minimal nbformat 4 notebook with a Python kernel, one cell per line.
 *
 * Pretty-printed with each cell on its own line, so a `Line` in a finding can
 * be read against the fixture. The kernel matters: Vale lints a code cell as
 * its kernel's language, so `# simply` is a comment only because this says
 * `python`.
 */
function notebook(cells: NotebookCell[]): string {
  const rendered = cells.map((cell) =>
    JSON.stringify({
      ...cell,
      metadata: {},
      ...(cell.cell_type === "code" ? { execution_count: null } : {}),
    })
  );
  return [
    "{",
    ' "cells": [',
    rendered.map((line) => `  ${line}`).join(",\n"),
    " ],",
    ' "metadata": {"kernelspec": {"name": "python3", "language": "python"}, "language_info": {"name": "python"}},',
    ' "nbformat": 4,',
    ' "nbformat_minor": 5',
    "}",
    "",
  ].join("\n");
}

withVale("Vale engine capabilities", () => {
  /** A project whose single rule applies to every extension. */
  const anyExtension = (documents: Record<string, string>) =>
    project(
      `${header}\n[*]\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      documents
    );

  /** Findings Vale reports for one document, under `--no-exit`. */
  function findings(name: string, body: string): unknown[] {
    const cwd = anyExtension({ [name]: body });
    const result = runRaw(cwd, [name], ["--no-exit"]);
    expect(result.status, `${name}: ${result.stderr}`).toBe(0);
    const parsed = JSON.parse(result.stdout || "{}") as Record<
      string,
      unknown[]
    >;
    return parsed[name] ?? [];
  }

  /**
   * Prose Vale must find in a markup document, plus a construct it must skip.
   * The second half is the whole test: without it, `.md` and `.zzz` behave
   * identically and the markup tier asserts nothing.
   */
  const MARKUP_FIXTURES: Record<string, { prose: string; skipped: string }> = {
    ".md": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n",
    },
    ".markdown": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n",
    },
    ".mdown": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n",
    },
    ".org": { prose: "We simply do it.\n", skipped: "# simply\nFine.\n" },
    // Native as of 3.18.0. `.mdx` arrived from the converter tier, `.rmd` from
    // plaintext, and `.qmd` and `.myst` are new rows — four new claims, none of
    // them carried over from the 3.17.1 table.
    ".mdx": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n",
    },
    ".myst": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n",
    },
    ".qmd": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```{r}\nsimply <- 1\n```\n",
    },
    ".rmd": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```{r}\nsimply <- 1\n```\n",
    },
    ".htm": {
      prose: "<p>We simply do it.</p>\n",
      skipped: "<!-- simply -->\n",
    },
    ".html": {
      prose: "<p>We simply do it.</p>\n",
      skipped: "<!-- simply -->\n",
    },
    ".xhtml": {
      prose: "<p>We simply do it.</p>\n",
      skipped: "<!-- simply -->\n",
    },
    // Native as of 3.29.0, measured with none of `asciidoctor`, `rst2html` or
    // `typst2vast` on PATH: on 3.27.0 these six exited 2 with an E100 and took
    // the whole run down. The skipped construct is a listing or literal block
    // and the format's comment, so a plaintext read would fire twice.
    ".adoc": {
      prose: "Fine.\n\nWe simply do it.\n",
      skipped: "Fine.\n\n----\nsimply\n----\n\n// simply\n",
    },
    ".asc": {
      prose: "Fine.\n\nWe simply do it.\n",
      skipped: "Fine.\n\n----\nsimply\n----\n\n// simply\n",
    },
    ".asciidoc": {
      prose: "Fine.\n\nWe simply do it.\n",
      skipped: "Fine.\n\n----\nsimply\n----\n\n// simply\n",
    },
    ".rst": {
      prose: "Fine.\n\nWe simply do it.\n",
      skipped: "Fine.\n\n::\n\n    simply\n\n.. simply\n",
    },
    ".rest": {
      prose: "Fine.\n\nWe simply do it.\n",
      skipped: "Fine.\n\n::\n\n    simply\n\n.. simply\n",
    },
    ".typ": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n\n// simply\n",
    },
    // LaTeX, read without running TeX (3.29.0). `.tex` was a plaintext row
    // through 3.27.0, and `.ltx`/`.latex` the unnamed fallback. Math, `\verb`
    // and a `%` comment are the constructs a plaintext read would lint.
    ".tex": {
      prose: "We simply do it.\n",
      skipped: "Fine. $simply$ \\verb|simply| % simply\n",
    },
    ".ltx": {
      prose: "We simply do it.\n",
      skipped: "Fine. $simply$ \\verb|simply| % simply\n",
    },
    ".latex": {
      prose: "We simply do it.\n",
      skipped: "Fine. $simply$ \\verb|simply| % simply\n",
    },
    // Markdoc (3.29.0), the unnamed plaintext fallback on 3.27.0.
    ".mdoc": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n",
    },
    ".markdoc": {
      prose: "We simply do it.\n",
      skipped: "Fine.\n\n```\nsimply\n```\n",
    },
    // Native as of 3.21.0 (`internal/lint/notebook.go`). The skipped construct
    // is the token in a CODE cell's body: on 3.20.0 a notebook was read as the
    // JSON it is and this fired, which is what a plaintext fallback looks like.
    ".ipynb": {
      prose: notebook([
        { cell_type: "markdown", source: ["We simply do it.\n"] },
      ]),
      skipped: notebook([
        { cell_type: "code", source: ["simply = 1\n"], outputs: [] },
      ]),
    },
  };

  it("reports the pinned version", () => {
    // VALE_VERSION is rendered beside the reach lists in route.md and
    // create-vale-rule.md, so it is the attribution for every claim below.
    // 3.18.0 moved rows in both directions: `.mdx` gained a native parser and
    // left the converter tier, while `.typ` gained a `typst2vast` converter and
    // entered it. A bump re-measures the whole table — the fixtures below are
    // the record of the last time that was done, not a forecast of the next.
    const result = spawnSync(binary as string, ["--version"], {
      encoding: "utf8",
    });
    expect(result.stdout.trim()).toBe(`vale version ${VALE_VERSION}`);
  });

  it("probes every row of VALE_FORMAT_TIERS", () => {
    // The table is the claim and this is its coverage check: every extension in
    // it is reached by one of the tier suites below, so a row cannot be added
    // without being measured. Reconciling two independently written tables
    // turned up six rows that disagreed, every one of them in a tier nothing
    // probed.
    const probed = [
      ...VALE_MARKUP_EXTENSIONS,
      ...VALE_COMMENT_EXTENSIONS,
      ...VALE_PLAINTEXT_EXTENSIONS,
      ...VALE_CONVERTER_DEPENDENT.flatMap(({ extensions }) => extensions),
    ].toSorted();
    expect(probed).toEqual(Object.keys(VALE_FORMAT_TIERS).toSorted());
  });

  it("covers every markup extension in VALE_MARKUP_EXTENSIONS", () => {
    // A fixture missing here would let an extension be added to the constant
    // without ever being probed, which is the drift the constant exists to
    // prevent.
    expect(Object.keys(MARKUP_FIXTURES).toSorted()).toEqual(
      [...VALE_MARKUP_EXTENSIONS].toSorted()
    );
  });

  it.each([...VALE_MARKUP_EXTENSIONS])(
    "parses %s as markup: prose is linted, the format's own syntax is not",
    (extension) => {
      const fixture = MARKUP_FIXTURES[extension]!;
      expect(findings(`doc${extension}`, fixture.prose)).toHaveLength(1);
      expect(
        findings(`skip${extension}`, fixture.skipped),
        `${extension} linted a construct a real parser would skip — it is the plaintext fallback, not markup`
      ).toHaveLength(0);
    }
  );

  it.each([...VALE_COMMENT_EXTENSIONS])(
    "lints comment text but not the code body in %s",
    (extension) => {
      expect(
        findings(`c${extension}`, comment(extension)),
        `${extension} did not lint its comment text`
      ).toHaveLength(1);
      expect(
        findings(`b${extension}`, "simply\n"),
        `${extension} linted a bare non-comment line — it is the plaintext fallback, not comment-aware`
      ).toHaveLength(0);
    }
  );

  /**
   * For each listed plaintext extension, the construct a parser for the format
   * its spelling suggests would have skipped.
   *
   * Vale lints it, which is the whole finding: `.mkd` is not Markdown to Vale. The mirror image of the markup fixtures — same
   * documents, opposite expectation.
   */
  const PLAINTEXT_FIXTURES: Record<string, string> = {
    ".mkd": "Fine.\n\n```\nsimply\n```\n",
    ".mkdn": "Fine.\n\n```\nsimply\n```\n",
    // Documented by Vale as comment-aware, measured as plaintext on the pinned
    // binary — the construct here is the comment a parser would have skipped.
    // `.qml` and `.scss` were here until 3.18.0 gave them real parsers, and
    // `.rmd` left for MARKUP_FIXTURES in the same bump, which is why the tier is
    // re-measured on every bump rather than carried over.
    ".pyi": "# simply\nFine.\n",
  };

  it("covers every extension in VALE_PLAINTEXT_EXTENSIONS", () => {
    expect(Object.keys(PLAINTEXT_FIXTURES).toSorted()).toEqual(
      [...VALE_PLAINTEXT_EXTENSIONS].toSorted()
    );
  });

  it.each([...VALE_PLAINTEXT_EXTENSIONS])(
    "reads %s as plaintext, lint-through-syntax and all",
    (extension) => {
      // A bare line fires: the tier of last resort has no syntax to hide behind.
      expect(
        findings(`bare${extension}`, "simply\n"),
        `${extension} ignored a bare line — it has a parser, and is not plaintext`
      ).toHaveLength(1);
      // And the format's own non-prose syntax fires too, which is what makes it
      // plaintext rather than markup. `.mkdn` and `.mkd` are the cautionary
      // pair: they read as Markdown spellings and Vale lints straight through a
      // fenced code block in both.
      expect(
        findings(`syntax${extension}`, PLAINTEXT_FIXTURES[extension]!),
        `${extension} skipped its own syntax — it is parsed, and belongs in a markup or comment tier`
      ).toHaveLength(1);
    }
  );

  it("lints an unrecognized extension as whole-file prose", () => {
    // The fallback, stated as an assertion because it is a routing hazard
    // rather than a convenience: `.yml` has no parser, so a Vale rule scoped to
    // YAML flags key names and values, not only the comments. Both lines below
    // are findings, and neither is a comment.
    expect(findings("workflow.yml", "name: simply\n")).toHaveLength(1);
    expect(findings("script.sh", "simply\n")).toHaveLength(1);
    expect(findings("unknown.zzz", "simply\n")).toHaveLength(1);
  });

  it.each(
    VALE_CONVERTER_DEPENDENT.flatMap(({ extensions, converter }) =>
      extensions.map((extension) => [extension, converter] as const)
    )
  )("fails the whole run on %s, needing %s", (extension) => {
    // The blast radius is the point. Vale exits 2 and abandons the RUN, not
    // the file — `--no-exit` does not suppress it — so one such file caught
    // by any rule's glob silences every other Vale rule over every other
    // file. That is why route.md and create-vale-rule.md both say never to
    // put these extensions in a matcher.
    const cwd = anyExtension({
      [`doc${extension}`]: "We simply do it.\n",
    });
    const result = runRaw(cwd, [`doc${extension}`], ["--no-exit"]);
    expect(result.status, `${extension} no longer fails`).not.toBe(0);
    const output = `${result.stdout}${result.stderr}`;
    expect(output).toContain("E100");
    // Assert the format Vale names, not the program. The format is the same
    // everywhere; the program is not — `.xml` says `xsltproc not found` where
    // the program is absent and `no XSLT transform provided` where it is
    // present, and macOS ships `/usr/bin/xsltproc` while the Linux CI image
    // does not. Deriving the expectation from our own `converter` string
    // (`replace(/^an /, "").split(" ")[0]`) matched `XSLT` locally and failed
    // in CI on exactly that split — a host-dependent assertion dressed up as a
    // vendor contract. `converter` is still asserted, one level up, against
    // our own data where no binary is involved.
    //
    // Through 3.23.0 this asserted the checker tag, `[lintAdoc]`. 3.24.0's
    // typed errors dropped it and name the format in the sentence instead;
    // the run still dies the same way, which is the half that matters.
    const stylesheetMissing =
      extension === ".xml" && output.includes("no XSLT transform provided");
    if (!stylesheetMissing) {
      expect(output).toContain(
        `it's needed to read ${VALE_CONVERTER_READERS[extension]!}`
      );
    }
  });

  it("routes to a converter by EXACT-case extension", () => {
    // The half of the case question only the binary can answer, and it is not
    // the intuitive one: Vale routes on the extension exactly as spelled, so
    // an uppercase converter-dependent extension falls through to the
    // plain-text reader instead of crashing. `converterFor` matches this
    // exactly, which is why it no longer lowercases — a lowercasing lookup
    // named files in the skip notice that Vale had linted normally.
    //
    // Pinned rather than assumed because the direction matters in both ways.
    // If a future Vale becomes case-insensitive, `doc.ADOC` starts exiting
    // non-zero, this case goes red, and the lowercasing has to come back
    // before the crash reaches a user's run.
    for (const extension of VALE_CONVERTER_DEPENDENT_EXTENSIONS) {
      const upper = extension.toUpperCase();
      const name = `doc${upper}`;
      const cwd = anyExtension({ [name]: "We simply do it.\n" });
      const result = runRaw(cwd, [name], ["--no-exit"]);
      expect(result.status, `${upper} now needs a converter`).toBe(0);
      expect(`${result.stdout}${result.stderr}`).not.toContain("E100");
    }
  });

  it("names a format for every converter-dependent extension", () => {
    // Set-equality, so an extension added to one and not the other fails here
    // rather than asserting on `undefined` inside the probe above.
    expect(Object.keys(VALE_CONVERTER_READERS).toSorted()).toEqual(
      [...VALE_CONVERTER_DEPENDENT_EXTENSIONS].toSorted()
    );
  });

  it("names something installable for every converter-dependent format", () => {
    // The actionability claim the probe used to make, asserted against our own
    // data instead of against a vendor string that varies by host. `.xml` is
    // deliberately allowed to name two things: the program AND the stylesheet,
    // because installing the program alone does not make `.xml` lintable.
    for (const { extensions, converter } of VALE_CONVERTER_DEPENDENT) {
      expect(converter, `${extensions.join("/")} names no tool`).not.toBe("");
      expect(converter).toMatch(/^[a-z]/);
    }
  });

  it("renders each list as recipe prose with no gaps", () => {
    expect(valeMarkupList().split(", ")).toEqual([...VALE_MARKUP_EXTENSIONS]);
    expect(valeCommentList().split(", ")).toEqual([...VALE_COMMENT_EXTENSIONS]);
    expect(valePlaintextList().split(", ")).toEqual([
      ...VALE_PLAINTEXT_EXTENSIONS,
    ]);
    for (const { extensions, converter } of VALE_CONVERTER_DEPENDENT) {
      expect(valeConverterList()).toContain(
        `${extensions.join("/")} (needs ${converter})`
      );
    }
  });
});

/**
 * The set Vale prints when rejecting an unknown `extends`.
 *
 * Structure first, free text second, the same order `enumerateFromBinary` in
 * `scripts/generate-vale-schema.ts` uses over the same diagnostic, and for the
 * same reason. This function feeds `VALE_CHECK_TYPES`, which the schema treats
 * as authoritative, and **a truncated enum is stricter than the binary**: a
 * loose scan of concatenated `stdout`+`stderr` that half-matched a changed
 * message would quietly shrink the vocabulary and start rejecting rules Vale
 * runs. So the exit status, the JSON envelope and the `E201` code are all
 * checked before the `Text` is read at all, and anything unfamiliar throws
 * rather than guesses.
 */
function enumeratedCheckTypes(): string[] {
  const cwd = project(
    `${header}\n[*.md]\nrules.bogus = YES\n`,
    { bogus: 'extends: nonsense\nmessage: "x"\nlevel: warning\n' },
    { "doc.md": "Just simply do it.\n" }
  );
  const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
  if (result.status === 0) {
    throw new Error(
      `Vale ${VALE_VERSION} no longer fails the run over an unknown ` +
        `'extends'. stdout: ${result.stdout}`
    );
  }

  // `asValeConfigError` is the CLI's own guard over this payload, reused
  // rather than re-stated, so a change to Vale's diagnostic envelope has one
  // place to be found instead of three.
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stderr.trim());
  } catch {
    throw new Error(
      `Vale ${VALE_VERSION} did not answer an unknown 'extends' with a JSON ` +
        `diagnostic on stderr: ${result.stderr}`
    );
  }
  const diagnostic = asValeConfigError(
    Array.isArray(parsed) ? parsed[0] : parsed
  );
  if (diagnostic === undefined) {
    throw new Error(
      `Vale ${VALE_VERSION} answered with a payload that is not a config ` +
        `error: ${result.stderr}`
    );
  }
  if (diagnostic.Code !== "E201") {
    throw new Error(
      `expected diagnostic code E201 for an unknown 'extends', got ` +
        `${diagnostic.Code} ("${diagnostic.Text}"). Refusing to read a ` +
        `vocabulary out of an error shape this test does not know.`
    );
  }

  const listed = /^'extends'[^[\]]*\[([^\]]+)]\.?$/.exec(
    diagnostic.Text.trim()
  );
  const names = listed?.[1];
  if (names === undefined) {
    throw new Error(
      `Vale ${VALE_VERSION} answered "${diagnostic.Text}", which no longer ` +
        `matches the enumeration shape this test reads. A short enum is ` +
        `STRICTER than the binary, so a partial parse would start rejecting ` +
        `rules Vale accepts. Fix the pattern against the new message.`
    );
  }
  return names.trim().split(/\s+/).filter(Boolean).toSorted();
}

/**
 * The check-type vocabulary, straight from the binary.
 *
 * Separate from the corpus in `vale-schema-contract.test.ts`, which measures
 * *behavior* — that a rule of each type fires. This asks the binary to
 * enumerate the set itself, which it does when handed an `extends` it does not
 * know. It is the version-bump tripwire: a Vale release that adds, drops or
 * renames a check type fails here and names the value, rather than leaving
 * `VALE_CHECK_TYPES` quietly wrong.
 */
withVale("check types", () => {
  it("rejects an unknown extends instead of ignoring it", () => {
    // Depended on by: the schema layer's claim that this defect has the same
    // blast radius as E201 rather than being the silent case. If Vale ever
    // starts ignoring an unknown `extends`, the rule becomes inert instead of
    // fatal and the recipe's wording is wrong.
    const cwd = project(
      `${header}\n[*.md]\nrules.bogus = YES\nrules.no-simply = YES\n`,
      {
        bogus: 'extends: nonsense\nmessage: "x"\nlevel: warning\n',
        "no-simply": existence("simply"),
      },
      { "doc.md": "Just simply do it.\n" }
    );
    const result = runRaw(cwd, ["doc.md"], ["--no-exit"]);
    expect(result.status).not.toBe(0);
    // And it takes the other rule down with it: one config per run.
    expect(result.stdout).not.toContain("no-simply");
  });

  it("enumerates exactly the check types the schema encodes", () => {
    // Depended on by: VALE_CHECK_TYPES in src/schemas/vale-rule.ts. A value
    // there that Vale does not list makes `validate` accept a rule that takes
    // the whole run down; a value Vale lists that is missing there makes
    // `validate` reject a rule that works.
    expect(enumeratedCheckTypes()).toEqual([...VALE_CHECK_TYPES].toSorted());
  });

  it("counts twelve, not the eleven the documentation enumerates", () => {
    // The docs fold `readability` into `metric`. They are separate checks with
    // disjoint fields, and each rejects the other's — see the corpus.
    const enumerated = enumeratedCheckTypes();
    expect(enumerated).toHaveLength(12);
    expect(enumerated).toContain("readability");
    expect(enumerated).toContain("metric");
  });
});

/**
 * Whether a `[section]` header's OWN matching shares the `--glob` CLI flag's
 * basename-at-any-depth behavior for a slash-free pattern.
 *
 * Raised in review of taskless/cli#323, when the (since removed) oversized-
 * file guard globbed `AssembledValeConfig.sections` — the literal `[...]`
 * header strings a rule's `.vale.ini` declares, e.g. `[CLAUDE.md]` — through
 * node's `fs.promises.glob`. `converterExclusionGlobs`'s docblock, pinned
 * elsewhere in this file, establishes that Vale's `--glob` CLI flag matches a
 * slash-free pattern against a file's basename AT ANY DEPTH. If `[section]`
 * matching shared that behavior, a bare pattern like `[CLAUDE.md]` would scope
 * a rule to every `CLAUDE.md` in the tree, while node's `glob("CLAUDE.md")`
 * matches only the one at the project root — a real dialect mismatch for any
 * code that resolves section patterns outside Vale.
 *
 * It does not share that behavior — measured here. `[section]` matching, for
 * a slash-free pattern, is anchored at the project root, exactly like node's
 * `glob()` already treats it. The guard that prompted the question is gone
 * (taskless/cli#351), but the fact outlives it: anything that reads
 * `AssembledValeConfig.sections` to predict what Vale will visit depends on
 * this, so it stays pinned.
 *
 * If Vale ever changes this — unifying `[section]` matching with `--glob`'s
 * basename-recursive semantics — this test fails, and any section-globbing
 * needs the same depth-matching adjustment `converterFor`'s callers already
 * carry for the CLI flag.
 */
withVale("[section] header matching vs. the --glob CLI flag", () => {
  it("does NOT match a slash-free pattern's basename at every depth, unlike --glob", () => {
    const cwd = project(
      `${header}\n[CLAUDE.md]\nrules.no-simply = YES\n`,
      { "no-simply": existence("simply") },
      { "CLAUDE.md": "Just simply do it.\n" }
    );
    // `project`'s `documents` writer does not create parent directories, so
    // the nested fixture is added afterward.
    mkdirSync(join(cwd, "sub"), { recursive: true });
    writeFileSync(join(cwd, "sub", "CLAUDE.md"), "Just simply do it.\n");
    const result = runRaw(cwd, ["."], ["--no-exit"]);
    const stdout = JSON.parse(result.stdout) as Record<string, unknown>;
    // The root file is in scope...
    expect(Object.keys(stdout)).toContain("CLAUDE.md");
    // ...but the nested one, at a different depth, is not — confirming
    // `[section]` matching does not recurse a bare pattern the way `--glob`
    // does. If this ever changes, `sub/CLAUDE.md` starts appearing here.
    expect(Object.keys(stdout)).not.toContain("sub/CLAUDE.md");
  });
});

withVale(
  "[section] globs read by the config parser match what Vale enables",
  () => {
    /**
     * For each glob shape the corpus uses, the section name `parseValeRuleConfig`
     * reads out of a config is the matcher Vale applies: the rule fires on the
     * files the glob names and nowhere else.
     *
     * Depended on by: `schemas/vale-config.ts`, whose `sections` is what
     * assembly will report as the run's matcher patterns, and every `validate`
     * rejection that names a matcher. If the parser ever read a header
     * differently from Vale — a character class truncated at its `]`, a numeric
     * segment resolved to a number — a rejection would name a matcher that is
     * not in the file, and `sections` would describe a run Vale did not make.
     */
    const shapes: {
      glob: string;
      fires: string[];
      quiet: string[];
    }[] = [
      // `*` crosses `/`: Vale compiles a matcher without a path separator, so
      // `[*.md]` is every markdown file at any depth. The block above shows the
      // other half: a literal name does not recurse.
      { glob: "*.md", fires: ["doc.md", "docs/deep.md"], quiet: ["doc.txt"] },
      {
        glob: "docs/**/*.md",
        fires: ["docs/deep.md", "docs/a/b.md"],
        quiet: ["doc.md", "docs/deep.txt"],
      },
      {
        glob: "docs/[a-z]*.md",
        fires: ["docs/deep.md"],
        quiet: ["docs/Deep.md", "docs/1.md", "doc.md"],
      },
      { glob: "2024/**", fires: ["2024/note.md"], quiet: ["2023/note.md"] },
    ];

    it.each(shapes)("$glob", ({ glob, fires, quiet }) => {
      const config = `${header}\n[${glob}]\ntskl) rule = no-simply\nrules.no-simply = YES\n`;
      // The parser's reading of the header, before Vale's.
      expect(parseValeRuleConfig(config).sections.at(-1)?.name).toBe(glob);

      const documents = Object.fromEntries(
        [...fires, ...quiet].map((path) => [path, "Just simply do it.\n"])
      );
      const cwd = project(config, { "no-simply": existence("simply") }, {});
      for (const [path, body] of Object.entries(documents)) {
        mkdirSync(join(cwd, path, ".."), { recursive: true });
        writeFileSync(join(cwd, path), body);
      }
      // The whole tree, as `check` runs it. Measured the same with the paths
      // passed explicitly; `.` is used so the block above and this one ask
      // Vale the same way.
      const result = runRaw(cwd, ["."], ["--no-exit"]);
      expect(result.status, result.stderr).toBe(0);
      const parsed = JSON.parse(result.stdout) as Record<string, unknown[]>;
      expect(Object.keys(parsed).toSorted()).toEqual(fires.toSorted());
    });
  }
);

/**
 * A styles tree, a config directory beside it, and one case tree, all
 * separate, as `verifyValeRule` lays them out.
 */
function caseLayout(matcher: string, documents: string[]) {
  const root = mkdtempSync(join(tmpdir(), "vale-contract-cwd-"));
  workspaces.push(root);
  const styles = join(root, "styles");
  mkdirSync(join(styles, "no-simply"), { recursive: true });
  writeFileSync(
    join(styles, "no-simply", "no-simply.yml"),
    existence("simply")
  );
  const configDirectory = join(root, "config");
  mkdirSync(configDirectory);
  const config = join(configDirectory, "scoped.ini");
  writeFileSync(
    config,
    `StylesPath = ${styles}\nMinAlertLevel = suggestion\n\n[${matcher}]\nno-simply.no-simply = YES\n`
  );
  const caseDirectory = join(root, "run", "case");
  for (const path of documents) {
    mkdirSync(join(caseDirectory, path, ".."), { recursive: true });
    writeFileSync(join(caseDirectory, path), "Just simply do it.\n");
  }
  return { config, caseDirectory, parent: join(root, "run") };
}

/** The documents Vale reported a finding in. */
function firing(cwd: string, config: string, path: string): string[] {
  const result = spawnSync(
    binary as string,
    ["--config", config, "--output=JSON", "--no-exit", "--", path],
    { cwd, encoding: "utf8", env: valeEnvironment(grammars) }
  );
  expect(result.status, result.stderr).toBe(0);
  return Object.keys(
    JSON.parse(result.stdout) as Record<string, unknown[]>
  ).toSorted();
}

/**
 * A matcher resolves against the working directory, not against `--config`.
 *
 * Depended on by: `verifyValeRule` in `rules/vale/verify.ts`, which judges a
 * fixture case by running Vale with the case directory as its working
 * directory, under a config written to a temp directory with an absolute
 * `StylesPath`. That is how a rule's own matchers apply to a case the way
 * they apply to a project: under `[docs/**\/*.md]`, a case document at
 * `docs/guide/x.md` is in scope and one at `x.md` is not.
 *
 * If Vale ever resolved matchers against the config file's directory, every
 * scoped rule's fail cases would go quiet and verification would blame the
 * scope for all of them. If it resolved them against a path argument instead,
 * running from the case would still work but the parent-directory case below
 * would start firing, and the cwd discipline in `runCase` would be redundant
 * rather than load-bearing.
 */
withVale("a matcher resolves against the working directory", () => {
  it("applies [docs/**/*.md] to the tree below the cwd, with --config elsewhere", () => {
    const { config, caseDirectory } = caseLayout("docs/**/*.md", [
      "docs/guide/x.md",
      "x.md",
    ]);
    expect(firing(caseDirectory, config, ".")).toEqual(["docs/guide/x.md"]);
  });

  it("fires nothing when the same tree is passed as a path from its parent", () => {
    // The path argument does not re-root the matcher: from the parent the
    // document is `case/docs/guide/x.md`, which `docs/**/*.md` does not match.
    // This is why a case is run FROM its directory rather than pointed at.
    const { config, parent } = caseLayout("docs/**/*.md", [
      "docs/guide/x.md",
      "x.md",
    ]);
    expect(firing(parent, config, "case")).toEqual([]);
  });

  it("walks a document under .github/", () => {
    // Vale walks hidden directories, so a fixture for a rule scoped to
    // `.github/**` can place its document there and be linted. If Vale ever
    // skipped dot-directories, such a case would go quiet under every config,
    // and the unscoped re-run would report "did not match" for a rule that
    // works.
    const { config, caseDirectory } = caseLayout("*", [
      ".github/x.md",
      "docs/guide/x.md",
      "x.md",
    ]);
    expect(firing(caseDirectory, config, ".")).toEqual([
      ".github/x.md",
      "docs/guide/x.md",
      "x.md",
    ]);
  });
});

withVale("Vale grammars (3.27.0 and later)", () => {
  // Since 3.27.0 the tree-sitter grammars ship apart from the binary, and a
  // comment-tier extension whose grammar is missing is read by its delimiters
  // instead: directive comments become prose and one-line CSS comments are
  // skipped, with only a W101 on stderr to say so. The binary is asked which
  // grammar each listed extension needs, rather than keeping a mapping here,
  // so a grammar upstream drops or renames fails this, naming the extension.
  const document =
    "// simply\n# simply\n/* simply */\n-- simply\n; simply\nx = 1\n";

  it("resolves the pinned grammar package", () => {
    expect(grammars, "@taskless/vale-grammars did not resolve").toBeDefined();
  });

  it.each([...VALE_COMMENT_EXTENSIONS])(
    "has a pinned grammar for every comment-tier extension: %s",
    (extension) => {
      const { stderr } = lines(existence("simply"), document, `g${extension}`);
      const missing = /grammar "([^"]+)" is not installed/.exec(stderr);
      expect(
        missing,
        `${extension} needs grammar "${missing?.[1]}", which @taskless/vale-grammars does not carry`
      ).toBeNull();
    }
  );
});
