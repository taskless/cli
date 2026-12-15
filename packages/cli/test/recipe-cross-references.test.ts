import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { SUBCOMMAND_NAMES } from "../src/commands/names";
import { getRecipe } from "../src/prompts/recipes";
import {
  astGrepLanguageList,
  valeCommentList,
  valeConverterList,
  valeMarkupList,
  valePlaintextList,
} from "../src/rules/capabilities";
import { buildInvocation } from "../src/util/invocation";
import { escapeRegExp } from "../src/util/regex";

/**
 * Recipes cite each other by topic name, in prose. Nothing resolves those
 * citations at build time — they are strings an agent reads and then types —
 * so a renamed topic leaves a reference that stays valid-looking and fails
 * only when an agent runs it and gets a non-zero exit and no recipe.
 *
 * That is the failure mode the `taskless help` → `taskless agent` rename
 * created 90 opportunities for.
 *
 * The citation checks read RENDERED recipes, not sources. A recipe names the
 * CLI as `%(TASKLESS_CLI)s`, and a pattern anchored on a package or binary
 * name — the thing that keeps prose ("the agent should…") from being read as a
 * citation — cannot see through a placeholder. Rendering first turns the
 * invocation into a literal the pattern can anchor on, and it is also the text
 * an agent is actually handed. The source is still the authority for the
 * checks that are about how recipes are *written*, which is why the guard
 * below reads it directly.
 */
const recipeDirectory = resolve(import.meta.dirname, "../src/agent");

/**
 * The CLI's subcommands, as a recipe would name one — read from the registry
 * in `src/commands/names.ts` rather than restated here. A restated list is a
 * blind spot with a delay on it: a subcommand added to the CLI but forgotten
 * here drops out of the alternation, and the guard below stops flagging a
 * hand-written `taskless <that-command>` without anything going red.
 */
const SUBCOMMANDS = SUBCOMMAND_NAMES.map((name) => escapeRegExp(name)).join(
  "|"
);

/**
 * Every spelling the CLI can carry in RENDERED recipe text, longest first so
 * the alternation prefers the most specific.
 *
 * `<taskless-cli>` is what a prod build with no detected launcher renders, and
 * `buildInvocation()` is whatever THIS build bakes in — `npx @taskless/cli` for
 * prod, `npx @taskless/cli-nightly@<version>` for a nightly, and a bare
 * `node <path>/index.js` for `self`. That last one is why the list is
 * derived rather than written out: a fixed `taskless|@taskless/cli` anchor
 * matches nothing under `TASKLESS_BUILD_TARGET=self`, so every citation check
 * below would find zero citations and pass without checking anything. The two
 * bare legacy spellings stay in the list so a citation that regresses to one of
 * them is still checked rather than silently skipped.
 */
const CLI_NAMES = [
  escapeRegExp(buildInvocation()),
  "<taskless-cli>",
  "@taskless/cli",
  "taskless",
].join("|");

/**
 * A CLI invocation spelled out in a recipe source instead of deferred to
 * `%(TASKLESS_CLI)s`: a bare `taskless <cmd>` binary that is not on the
 * reader's PATH, or a hardcoded `npx @taskless/cli <cmd>` that pins the
 * released package into a nightly's own instructions.
 *
 * The lookbehind is what keeps `.taskless/rules/…` and `@taskless/cli` from
 * matching the bare form.
 */
const HARDCODED_INVOCATION = new RegExp(
  String.raw`npx @taskless/cli|(?<![\w@/.-])taskless (?=(?:` +
    SUBCOMMANDS +
    String.raw`)\b)`
);

/**
 * The regex alone cannot tell an invocation from prose that happens to read
 * like one: `verify` is a subcommand AND an ordinary English word, so "the
 * taskless verify suite" would be reported as a hardcoded invocation and fail
 * CI on a sentence nobody should have to reword.
 *
 * An invocation is always *code* — a fenced block or an inline code span — so
 * that is where the guard looks. Checking only inline spans would be the
 * tempting simplification and the wrong one: a raw command on its own line
 * inside a fence carries no backticks, and that is the likelier way to write
 * one by hand.
 */
function codeFragments(source: string): { line: number; text: string }[] {
  const fragments: { line: number; text: string }[] = [];
  let inFence = false;
  for (const [index, line] of source.split("\n").entries()) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      fragments.push({ line: index + 1, text: line });
      continue;
    }
    for (const span of line.matchAll(/`([^`]+)`/g)) {
      fragments.push({ line: index + 1, text: span[1] ?? "" });
    }
  }
  return fragments;
}

/**
 * The two places a literal invocation is CORRECT, and why. Both are prose
 * *about* invocations rather than an instruction to run one, which is the
 * distinction the regex cannot draw on its own.
 *
 * Kept as content matches rather than line numbers so an edit above them does
 * not silently move the exemption onto a different line. The snippets match
 * the code fragment's text, which carries no surrounding backticks. If the prose changes
 * enough that a snippet stops matching, the staleness test below fails — which
 * is the intended outcome: a reworded exception deserves to be re-justified,
 * not silently carried forward.
 */
const ALLOWED_HARDCODED: { file: string; snippet: string; why: string }[] = [];

function isAllowed(file: string, line: string): boolean {
  return ALLOWED_HARDCODED.some(
    (entry) => entry.file === file && line.includes(entry.snippet)
  );
}

async function recipeFiles(): Promise<string[]> {
  const entries = await readdir(recipeDirectory);
  return entries.filter((entry) => entry.endsWith(".md")).toSorted();
}

/** Topic names that resolve, i.e. `<topic>.md` exists in the recipe directory. */
async function embeddedTopics(): Promise<Set<string>> {
  const files = await recipeFiles();
  return new Set(
    files
      .map((file) => file.replace(/\.md$/, ""))
      .map((name) => name.split(".")[0]!)
  );
}

/** Every shipped recipe as an agent receives it, keyed by its source file. */
async function renderedRecipes(): Promise<Array<[string, string]>> {
  const files = await recipeFiles();
  return files.map((file) => {
    const [topic, variant] = file.replace(/\.md$/, "").split(".") as [
      string,
      string?,
    ];
    const anonymous = variant === "anonymous";
    const tool = variant === undefined || anonymous ? undefined : variant;
    return [
      file,
      getRecipe(topic, { variant: anonymous ? "local" : undefined, tool }) ??
        "",
    ];
  });
}

describe("shipped recipes name only commands that exist", () => {
  it("contains no reference to the former `taskless help` command", async () => {
    const offenders: string[] = [];
    for (const [file, rendered] of await renderedRecipes()) {
      for (const [index, line] of rendered.split("\n").entries()) {
        if (new RegExp(String.raw`(?:${CLI_NAMES}) help\b`).test(line)) {
          offenders.push(`${file}:${String(index + 1)}: ${line.trim()}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  // A topic that does not resolve is the expensive case: the agent has already
  // committed to a plan that routes through it before finding out.
  it("cites only topics that resolve to an embedded recipe", async () => {
    const topics = await embeddedTopics();
    const dangling: string[] = [];
    const citation = new RegExp(
      String.raw`(?:${CLI_NAMES}) agent ([a-z][a-z-]*)`,
      "g"
    );
    let cited = 0;

    for (const [file, rendered] of await renderedRecipes()) {
      for (const [index, line] of rendered.split("\n").entries()) {
        for (const match of line.matchAll(citation)) {
          const topic = match[1];
          if (topic === undefined) continue;
          cited += 1;
          if (!topics.has(topic)) {
            dangling.push(`${file}:${String(index + 1)} cites '${topic}'`);
          }
        }
      }
    }

    expect(dangling).toEqual([]);
    // An empty `dangling` is the same result whether every citation resolved or
    // the pattern matched none of them, and the second reads as a pass. Recipes
    // cross-reference each other heavily, so a run that finds no citation at
    // all has stopped measuring the thing it reports on.
    expect(cited, "found no recipe cross-references to check").toBeGreaterThan(
      10
    );
  });

  // Every recipe is reachable by the name its filename implies. A header that
  // disagrees with the filename means `taskless agent <name>` prints a recipe
  // announcing itself as something else.
  it("opens each recipe with a header naming its own topic", async () => {
    const mismatched: string[] = [];
    for (const file of await recipeFiles()) {
      const source = await readFile(join(recipeDirectory, file), "utf8");
      const topic = file.replace(/\.md$/, "").split(".")[0]!;
      const firstLine = source.split("\n")[0] ?? "";
      if (!firstLine.startsWith(`# Topic: ${topic}`)) {
        mismatched.push(`${file}: ${firstLine}`);
      }
    }
    expect(mismatched).toEqual([]);
  });
});

describe("recipes defer the CLI invocation to the renderer", () => {
  /**
   * The regression guard for the normalization. Read over SOURCE, because the
   * failure it prevents is an author writing the invocation out by hand — and
   * a hardcoded `npx @taskless/cli` is invisible after rendering under a prod
   * build, where it is exactly what a correct `%(TASKLESS_CLI)s` would have
   * produced. Only the source distinguishes the two.
   */
  it("spells no CLI invocation by hand in any recipe source", async () => {
    const offenders: string[] = [];
    const shared = await readdir(join(recipeDirectory, "shared"));
    expect(shared.length).toBeGreaterThan(0);
    const files = [
      ...(await recipeFiles()),
      ...shared.map((file) => join("shared", file)),
    ];
    for (const file of files) {
      const source = await readFile(join(recipeDirectory, file), "utf8");
      for (const { line, text } of codeFragments(source)) {
        if (HARDCODED_INVOCATION.test(text) && !isAllowed(file, text)) {
          offenders.push(`${file}:${String(line)}: ${text.trim()}`);
        }
      }
    }
    // `taskless check` in a recipe sends a reader to a binary they almost
    // certainly do not have on PATH; `npx @taskless/cli check` in a nightly
    // sends them to the released package. Both are `%(TASKLESS_CLI)s check`.
    expect(offenders).toEqual([]);
  });

  // An allowlist nobody rechecks is how a guard quietly stops guarding. Each
  // entry must still match a line the regex would otherwise flag: if the prose
  // was reworded, or the exception removed, the entry is dead and the reason
  // attached to it no longer describes anything.
  it("carries no stale entry in the hardcoded-invocation allowlist", async () => {
    const stale: string[] = [];
    for (const entry of ALLOWED_HARDCODED) {
      const source = await readFile(join(recipeDirectory, entry.file), "utf8");
      const stillNeeded = codeFragments(source).some(
        ({ text }) =>
          text.includes(entry.snippet) && HARDCODED_INVOCATION.test(text)
      );
      if (!stillNeeded) {
        stale.push(`${entry.file}: "${entry.snippet}" no longer matches`);
      }
    }
    expect(stale).toEqual([]);
  });

  // The narrowing is only worth having if it still catches what it is for, so
  // this pins both halves: prose is ignored, code is not.
  it.each([
    ["the taskless verify suite is green", false, "prose naming a subcommand"],
    ["run the taskless check before pushing", false, "prose, unfenced"],
    ["`taskless check`", true, "inline code span"],
    ["`npx @taskless/cli check`", true, "hardcoded launcher, inline"],
    ["`%(TASKLESS_CLI)s check`", false, "the correct form"],
    ["a rule under `.taskless/rules/foo.yml`", false, "a path, not a binary"],
  ])("scans %j → flagged=%s (%s)", (line, expected) => {
    const flagged = codeFragments(line).some((fragment) =>
      HARDCODED_INVOCATION.test(fragment.text)
    );
    expect(flagged).toBe(expected);
  });

  it("still flags a raw invocation on its own line inside a fence", () => {
    const fenced = ["Run it:", "```", "taskless check", "```"].join("\n");
    const flagged = codeFragments(fenced).some((fragment) =>
      HARDCODED_INVOCATION.test(fragment.text)
    );
    expect(flagged).toBe(true);
  });

  it("renders a real invocation into every recipe that names the CLI", async () => {
    const rendered = await renderedRecipes();
    // Same build-target reasoning as CLI_NAMES: a prod build with no detected
    // launcher renders the `<taskless-cli>` marker, every other target renders
    // its own invocation, and hardcoding the marker would make this assert
    // nothing under `dev`/`self`.
    const naming = rendered.filter(
      ([, text]) =>
        text.includes("<taskless-cli>") || text.includes(buildInvocation())
    );
    // Nearly every recipe tells the reader to run something; if this drops to
    // a handful, the normalization has been undone rather than improved.
    expect(naming.length).toBeGreaterThan(15);

    for (const [file, text] of naming) {
      expect(text, `${file} leaked a placeholder`).not.toContain(
        "%(TASKLESS_CLI)s"
      );
    }
  });
});

/**
 * `route` is the only recipe that states what each local engine can read, and
 * it states it through `%(…)s` variables resolved from
 * `src/rules/capabilities.ts` rather than by transcribing two lists into the
 * `.md`. A transcription would go stale on the next engine bump with nothing
 * to catch it, and a stale claim about engine reach is worse than the silence
 * it replaced — an agent acts on it and escalates a buildable rule to the
 * runtime tier, which needs a login. That is taskless/cli#151.
 *
 * The vendor-contract tests pin the constants to the binaries; these pin that
 * the constants reach the text an agent is handed.
 */
/** One rendered recipe, or a failure naming the topic rather than `undefined`. */
async function rendered(file: string): Promise<string> {
  const all = await renderedRecipes();
  const found = all.find(([name]) => name === file);
  expect(found, `no rendered recipe for ${file}`).toBeDefined();
  return found![1];
}

describe("recipes state engine reach from the pinned versions", () => {
  // Same shape as "renders a real invocation into every recipe that names the
  // CLI": a placeholder that survives rendering reaches the agent as literal
  // `%(AST_GREP_LANGUAGES)s`, which reads as a variable it is supposed to fill
  // in — the worst possible failure for a recipe whose job is to state facts.
  it("leaves no unsubstituted marker in any rendered recipe", async () => {
    const leaked: string[] = [];
    for (const [file, text] of await renderedRecipes()) {
      for (const match of text.matchAll(/%\([A-Z_]+\)s/g)) {
        leaked.push(`${file}: ${match[0]}`);
      }
    }
    expect(leaked).toEqual([]);
  });

  it("names ast-grep's languages in rendered route.md", async () => {
    const route = await rendered("route.md");
    // Yaml is the issue's own question — an Actions workflow is YAML, and
    // nothing told the agent ast-grep parses it. TypeScript is the control: a
    // language nobody doubts, so a route.md that lost the list entirely fails
    // here too rather than passing on a lucky substring.
    expect(route).toContain("Yaml");
    expect(route).toContain("TypeScript");
    expect(route).toContain(astGrepLanguageList());
  });

  it("names Vale's three readable tiers and its unreadable one", async () => {
    const route = await rendered("route.md");
    expect(route).toContain(valeMarkupList());
    expect(route).toContain(valeCommentList());
    expect(route).toContain(valeConverterList());
    expect(route).toContain(valePlaintextList());
    // The consequence, not just the list. A recipe that names `.mdx` without
    // saying it takes the whole pass down has not conveyed the hazard.
    expect(route).toContain("E100");
    // The pair that swapped in 3.18.0, asserted by name because getting either
    // backwards is a user-visible error in opposite directions: telling an
    // author `.mdx` is unsupported costs them a format Vale reads fine, and
    // telling them `.typ` is readable takes their whole Vale pass down.
    expect(route).toContain("`.mdx` is supported");
    // `.typ` alone would pass on the converter list rendered above, which names
    // it whatever the prose says. Pin the hazard sentence instead, so dropping
    // the warning fails here even while the extension is still mentioned.
    expect(route).toContain("`.typ` moved the other way");
    // And back again: 3.29.0 embedded the Typst reader, so the hazard glob
    // names the converter format that remains.
    expect(route).toContain("brought AsciiDoc, reStructuredText and Typst");
    expect(route).toContain("`[*.{md,dita}]`");
    expect(route).not.toContain("`[*.{md,typ}]`");
  });

  it("names ast-grep's languages in rendered create-sg-rule.md", async () => {
    // create-sg-rule.md is where a `language:` field is actually written, and
    // it is the one field nothing local validates — the vendored schema types
    // it as a bare string and `validate` never reads it. So the spellings have to
    // reach the recipe, or the first thing with an opinion is the binary.
    const recipe = await rendered("create-sg-rule.md");
    expect(recipe).toContain(astGrepLanguageList());
    // `Tsx` by name: a reader who assumes it is an alias of `TypeScript`
    // writes a rule that reads `.tsx` files not at all, and this pins the
    // warning rather than letting it fall out of the list above.
    expect(recipe).toContain("Tsx");
    // Asserted per-file as well as in the sweep above, because this recipe is
    // the one that renders BOTH the version and the language list: a marker
    // that survives here reaches an agent as a variable it thinks it should
    // fill in, in the middle of the field it is being warned about.
    expect(recipe).not.toMatch(/%\([A-Z_]+\)s/);
  });

  it("repeats the reach where a Vale matcher is written", async () => {
    // create-vale-rule.md is where a glob is authored, which is the only
    // place the converter-dependent extensions can actually do damage.
    const recipe = await rendered("create-vale-rule.md");
    expect(recipe).toContain(valeConverterList());
    // The recipe used to offer `[*.{md,mdx}]` as a worked example of widening
    // a matcher. It may still cite it — as the counter-example it now is — so
    // this pins the warning rather than the absence of the string.
    expect(recipe).toContain("Never put one of those extensions in a glob.");
    expect(recipe).toContain(valePlaintextList());
    expect(recipe).toContain("`.mdx` is supported");
    // The cautionary glob must name a currently-dangerous extension. It said
    // `[*.{md,mdx}]` until 3.18.0 made that matcher legitimate, and
    // `[*.{md,typ}]` until 3.29.0 did the same for Typst, which is exactly the
    // kind of staleness a version bump introduces silently.
    expect(recipe).toContain("[*.{md,dita}]");
    expect(recipe).not.toContain("[*.{md,typ}] is not");
    expect(recipe).not.toContain("[*.{md,mdx}] is not");
    // No date. The bump is expected, not scheduled, and a recipe that implies
    // otherwise is stale the moment it slips.
    expect(recipe).not.toMatch(/\b20\d\d-\d\d\b/);
  });

  it("does not tell a Vale author that lookaround is unavailable", async () => {
    // The recipe claimed `tokens` and `swap` compile as RE2 and that
    // lookaround therefore does not exist (taskless/cli#371). It does: Vale
    // falls back to `regexp2`, measured in `vale-vendor-contract.test.ts`.
    // The claim is worth pinning as an absence because it does not fail
    // anything — it only costs an author a rule split into two that one
    // pattern expresses.
    const recipe = await rendered("create-vale-rule.md");
    expect(recipe).not.toMatch(/do not exist in RE2/);
    expect(recipe).toContain("regexp2");
    // The two notes that shared that bullet list and did measure true. Losing
    // them to the rewrite above would be the quiet half of the same edit.
    expect(recipe).toContain("Word boundaries are applied for you");
    expect(recipe).toContain("A hyphen is a boundary");
  });

  it("sends the author to verify --json for a rendered message", async () => {
    // A `substitution` rule can render its `%s` slots in the wrong order and
    // still pass every case, so the rendered message is the only evidence.
    // It used to be read by running `check` on a fixture bucket, which no
    // longer applies the rule's matchers the way `verify` does now that each
    // case is run as its own root. `verify --json` reports every finding,
    // the `fail/` ones included on a passing rule.
    const recipe = await rendered("create-vale-rule.md");
    expect(recipe).toContain("`verify --json` shows you every finding");
    expect(recipe).not.toContain(".tests/");
  });
});

/** How many spaces `line` starts with. */
function indentOf(line: string): number | undefined {
  return /^ */.exec(line)?.[0].length;
}

describe("a substituted block keeps one indent", () => {
  it("indents the fixture layout block's first line like the rest", async () => {
    // Block variables indent every line after the first by three spaces, so
    // a placeholder at any other column renders a block whose first line is
    // flush and whose body is indented: two markdown units where the source
    // meant one.
    const offenders: string[] = [];
    for (const [file, rendered] of await renderedRecipes()) {
      const lines = rendered.split("\n");
      const index = lines.findIndex((line) =>
        line.includes("**How fixtures are laid out and judged.**")
      );
      if (index === -1) continue;
      if (indentOf(lines[index] ?? "") !== indentOf(lines[index + 1] ?? "")) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
