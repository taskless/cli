import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { sprintf } from "sprintf-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  PROMPTS,
  TOPICS,
  INTERNAL_TOPICS,
  getInstructions,
  getPrompt,
  getRawInstructions,
  type PromptOptions,
} from "../src/prompts/index";
import {
  buildVariables,
  canonicalRecipeTopics,
  getRawRecipe,
  oneCommandPerCall,
  stripValeDirectives,
  getRecipe,
  getRenderedRecipe,
} from "../src/prompts/recipes";
import { CUSTOM_RULE_THRESHOLD } from "../src/detect/custom-rule-threshold";
import { builtDirectory } from "./support/built-cli";

const execFileAsync = promisify(execFile);

const recipeDirectory = resolve(import.meta.dirname, "../src/agent");
const distributionDirectory = builtDirectory();
const binPath = resolve(distributionDirectory, "index.js");
const distributionPromptsPath = resolve(distributionDirectory, "prompts.js");

/** A `%(KEY)s` placeholder that survived rendering. */
const UNRESOLVED_PLACEHOLDER = /%\([A-Z_]+\)s/;

/**
 * Import the built prompts entry the way a consumer would. The specifier is a
 * runtime value so it stays a real ESM import of the artifact rather than
 * something the bundler or the type-checker resolves back to source.
 */
async function importBuiltPrompts(): Promise<{
  getPrompt: (topic: "create-sg-rule", options?: PromptOptions) => string;
  TOPICS: readonly string[];
}> {
  const url = pathToFileURL(distributionPromptsPath).href;
  return (await import(/* @vite-ignore */ url)) as {
    getPrompt: (topic: "create-sg-rule", options?: PromptOptions) => string;
    TOPICS: readonly string[];
  };
}

/** Canonical `<topic>.md` names on disk, excluding `.anonymous` variants. */
async function canonicalTopicsOnDisk(): Promise<string[]> {
  const entries = await readdir(recipeDirectory);
  return (
    entries
      .filter((name) => name.endsWith(".md"))
      .map((name) => name.slice(0, -".md".length))
      // A variant (`.anonymous`, or a tool such as `.ruff`) is not a topic.
      .filter((stem) => !stem.includes("."))
      .toSorted()
  );
}

describe("prompt rendering", () => {
  it("resolves every placeholder in every canonical recipe", async () => {
    for (const topic of await canonicalTopicsOnDisk()) {
      const rendered = getRecipe(topic);
      expect(rendered, `no recipe embedded for ${topic}`).toBeDefined();
      expect(rendered, `unresolved placeholder in ${topic}`).not.toMatch(
        UNRESOLVED_PLACEHOLDER
      );
    }
  });

  it("renders the CLI version into the header", () => {
    expect(getPrompt("create-sg-rule")).toContain(`CLI v${__VERSION__}`);
  });

  it("keeps a one-line header in every recipe file on disk", async () => {
    // The directive is added by the renderer on the `agent` command's
    // request, never written into a file: a recipe read through the prompts
    // export must not claim the reader can re-run a CLI.
    const allEntries = await readdir(recipeDirectory);
    const entries = allEntries.filter((name) => name.endsWith(".md"));
    expect(entries.length).toBeGreaterThan(0);
    for (const name of entries) {
      const content = await readFile(join(recipeDirectory, name), "utf8");
      const lines = content.split("\n");
      expect(lines[0], `${name} line 1`).toMatch(/^# Topic:/);
      expect(lines[1], `${name} line 2`).toBe("");
      expect(content, name).not.toContain("do not reuse this copy");
    }
  });

  it("does not carry the directive through the prompts export", () => {
    for (const topic of TOPICS) {
      expect(getPrompt(topic), topic).not.toContain("do not reuse this copy");
    }
  });

  it("adds the directive as line 2 of the header block when asked", () => {
    const plain = getRecipe("check", { invocation: "npx @taskless/cli" })!;
    const served = getRecipe("check", {
      directive: true,
      invocation: "npx @taskless/cli",
    })!;
    const plainLines = plain.split("\n");
    const servedLines = served.split("\n");
    expect(servedLines[0]).toBe(plainLines[0]);
    expect(servedLines[1]).toContain("do not reuse this copy");
    expect(servedLines[1]).toContain("`npx @taskless/cli agent <topic>`");
    expect(servedLines[1]).toContain("stale");
    expect(servedLines[2]).toBe("");
    // The body is untouched: everything after the header block matches.
    expect(servedLines.slice(3).join("\n")).toBe(
      plainLines.slice(2).join("\n")
    );
  });

  it.each([
    ["create-remote-rule", "prompt"],
    ["improve-rule", "ruleId"],
  ])("renders the JSON Schema for %s", (topic, property) => {
    const rendered = getRecipe(topic) ?? "";
    expect(rendered, `${topic} lost its schema`).not.toContain(
      "(no input schema for this topic)"
    );
    // The rendered schema is JSON, so its keys survive verbatim.
    expect(rendered, `${topic} schema not rendered`).toContain('"$schema"');
    expect(rendered).toContain(`"${property}"`);
  });

  it("renders the package-manager marker by default and honors an override", () => {
    // No shipped recipe uses the placeholder since `ci` moved to the project
    // launcher, but it stays part of the prompts API, so the table still
    // carries it.
    expect(buildVariables("", "any-topic").PACKAGE_MANAGER_DLX).toBe(
      "<package-manager-dlx>"
    );
    expect(
      buildVariables("", "any-topic", { packageManagerDlx: "pnpm dlx" })
        .PACKAGE_MANAGER_DLX
    ).toBe("pnpm dlx");
  });

  it("runs the pre-commit hook through the project launcher", () => {
    const hooks = getRecipe("hooks") ?? "";
    expect(hooks).toContain("node .taskless/bin/cli.mjs check");
    expect(hooks).not.toContain("<local-taskless>");
    expect(hooks).not.toMatch(/pnpm exec taskless|npx --no taskless/);
  });

  it("wires CI through the project launcher with Node from the job", () => {
    const ci = getRecipe("ci") ?? "";
    expect(ci).toContain("node .taskless/bin/cli.mjs check");
    expect(ci).toContain("uses: actions/setup-node@v4");
    expect(ci).not.toContain("<package-manager-dlx>");
    expect(ci).not.toMatch(/\b(?:pnpm dlx|yarn dlx|bunx) @taskless/);
  });

  it("caches the launcher's installs between CI runs, per platform and lockfile", () => {
    const ci = getRecipe("ci") ?? "";
    expect(ci).toContain("path: .taskless/.cache");
    expect(ci).toContain(
      "key: taskless-${{ runner.os }}-${{ hashFiles('.taskless/bin/cli.lock.json') }}"
    );
  });

  it("returns undefined for an unknown topic", () => {
    expect(getRecipe("no-such-topic")).toBeUndefined();
  });
});

/**
 * The `TASKLESS_CLI` value for a set of options. Resolution is asserted on the
 * variables table rather than on rendered recipe text: the table is where the
 * three-step decision is made, and its answer is the same whether or not any
 * given recipe happens to cite the CLI.
 */
function invocationVariable(options?: PromptOptions): string {
  return buildVariables("", "any-topic", options).TASKLESS_CLI!;
}

describe("the CLI invocation variable", () => {
  const TASKLESS_CLI = invocationVariable;

  it("renders the agent-fill marker from a prod build with no invocation", () => {
    // The test build is prod, so no build-target invocation is available and
    // nothing was passed in. The marker is the correct answer; `npx
    // @taskless/cli` would be a guess about a launcher the reader may not use.
    expect(TASKLESS_CLI()).toBe("<taskless-cli>");
    expect(TASKLESS_CLI({})).toBe("<taskless-cli>");
  });

  it("renders a supplied invocation verbatim", () => {
    expect(TASKLESS_CLI({ invocation: "pnpm dlx @taskless/cli@latest" })).toBe(
      "pnpm dlx @taskless/cli@latest"
    );
    expect(TASKLESS_CLI({ invocation: "node dist/index.js" })).toBe(
      "node dist/index.js"
    );
  });

  it("is provided on every render, alongside the other markers", () => {
    const table = buildVariables("", "any-topic");
    expect(Object.keys(table).toSorted()).toEqual([
      "AST_GREP_LANGUAGES",
      "AST_GREP_VERSION",
      "CLI_VERSION",
      "CUSTOM_RULE_THRESHOLD",
      "DETECT_EVIDENCE",
      "ENVIRONMENT_STATUS",
      "FIXTURE_LAYOUT",
      "FIXTURE_LINTERS",
      "FIXTURE_SOURCES",
      "FIXTURE_VARIATION",
      "HOST_TOOLS",
      "LEGACY_LINTERS",
      "LOGIN_EVIDENCE",
      "NAME_DESTINATION",
      "ONE_COMMAND_PER_CALL",
      "PACKAGE_MANAGER_DLX",
      "RECIPE_FETCH",
      "SOURCE_PR_REVIEW",
      "TASKLESS_CLI",
      "VALE_COMMENT_FORMATS",
      "VALE_CONVERTER_FORMATS",
      "VALE_MARKUP_FORMATS",
      "VALE_PLAINTEXT_FORMATS",
      "VALE_VERSION",
    ]);
    // INPUT_SCHEMA stays conditional on the placeholder being present.
    expect(buildVariables("%(INPUT_SCHEMA)s", "improve-rule")).toHaveProperty(
      "INPUT_SCHEMA"
    );
  });
});

describe("raw and rendered instructions", () => {
  it("round-trips: rendering the raw template reproduces the rendered text", async () => {
    for (const topic of await canonicalTopicsOnDisk()) {
      const raw = getRawRecipe(topic);
      const rendered = getRenderedRecipe(topic);
      expect(raw, `no raw recipe for ${topic}`).toBeDefined();
      expect(rendered, `no rendered recipe for ${topic}`).toBeDefined();
      expect(
        sprintf(raw!.text, buildVariables(raw!.text, topic)),
        `${topic} does not round-trip`
      ).toBe(rendered!.text);
    }
  });

  it("reports the same variables from both forms, and only real ones", async () => {
    for (const topic of await canonicalTopicsOnDisk()) {
      const raw = getRawRecipe(topic)!;
      expect(getRenderedRecipe(topic)!.variables.toSorted()).toEqual(
        raw.variables.toSorted()
      );
      // Every name sprintf asked for must be one the renderer can answer, or
      // the recipe carries a placeholder nothing resolves.
      const table = buildVariables(raw.text, topic);
      for (const name of raw.variables) {
        expect(table, `${topic} names an unresolvable ${name}`).toHaveProperty(
          name
        );
      }
    }
  });

  it("reports variables for the text it returns when the header is dropped", async () => {
    // The header line carries %(CLI_VERSION)s, so a header-less accessor must
    // not keep reporting a variable its own `text` no longer contains.
    const topics = await canonicalTopicsOnDisk();
    let droppedSomewhere = false;

    for (const topic of topics) {
      const raw = getRawRecipe(topic, { header: false })!;
      const rendered = getRenderedRecipe(topic, { header: false })!;

      expect(
        rendered.variables.toSorted(),
        `${topic} raw/rendered differ`
      ).toEqual(raw.variables.toSorted());
      for (const name of raw.variables) {
        expect(
          raw.text,
          `${topic} reports ${name} but the text has no placeholder for it`
        ).toContain(`%(${name})`);
      }

      const withHeader = getRawRecipe(topic)!.variables;
      expect(
        withHeader,
        `${topic} gained a variable by dropping the header`
      ).toEqual(expect.arrayContaining(raw.variables));
      if (
        withHeader.includes("CLI_VERSION") &&
        !raw.variables.includes("CLI_VERSION")
      ) {
        droppedSomewhere = true;
      }
    }

    expect(droppedSomewhere, "no recipe exercises a header-only variable").toBe(
      true
    );
  });

  it("keeps `%%` escaped in raw text and collapses it once rendered", async () => {
    // sprintf collapses `%%` to `%` irreversibly while parsing, which is why
    // the raw text must be the source template and never the output of the
    // variable-collecting pass.
    const topics = await canonicalTopicsOnDisk();
    const escaped = topics
      .map((topic) => ({ topic, raw: getRawRecipe(topic)!.text }))
      .filter(({ raw }) => raw.includes("%%"));

    expect(escaped.length, "no recipe exercises a `%%` escape").toBeGreaterThan(
      0
    );
    for (const { topic, raw } of escaped) {
      const rendered = getRecipe(topic) ?? "";
      expect(rendered, `${topic} kept its escape`).not.toContain("%%");
      expect(sprintf(raw, buildVariables(raw, topic))).toBe(rendered);
    }
  });

  it("exposes both forms as public API and matches getPrompt", () => {
    for (const topic of TOPICS) {
      expect(getInstructions(topic).text).toBe(getPrompt(topic));
      expect(getRawInstructions(topic).variables).toEqual(
        getInstructions(topic).variables
      );
      // Raw is a template, rendered is not.
      expect(getRawInstructions(topic).text).not.toBe(
        getInstructions(topic).text
      );
    }
  });

  it("renders getPrompt's text from the raw template and its defaults alone", () => {
    // A host that supplies nothing gets the default render, every package-side
    // value included, the custom-rule threshold among them.
    const optionSets: PromptOptions[] = [
      {},
      { mechanics: false },
      { header: false },
      { invocation: "pnpm dlx @taskless/cli@1.2.3" },
    ];
    for (const topic of TOPICS) {
      for (const options of optionSets) {
        const raw = getRawInstructions(topic, options);
        expect(Object.keys(raw.defaults).toSorted(), topic).toEqual(
          raw.variables.toSorted()
        );
        expect(sprintf(raw.text, raw.defaults), topic).toBe(
          getPrompt(topic, options)
        );
      }
    }
    expect(getRawInstructions("route").defaults.CUSTOM_RULE_THRESHOLD).toBe(
      String(CUSTOM_RULE_THRESHOLD)
    );
  });

  it("throws on an unknown topic while getRecipe still returns undefined", () => {
    // @ts-expect-error "no-such-topic" is not a member of PromptTopic
    expect(() => getInstructions("no-such-topic")).toThrow(/packaging fault/);
    // @ts-expect-error "no-such-topic" is not a member of PromptTopic
    expect(() => getRawInstructions("no-such-topic")).toThrow(
      /packaging fault/
    );
    expect(getRawRecipe("no-such-topic")).toBeUndefined();
    expect(getRenderedRecipe("no-such-topic")).toBeUndefined();
  });
});

describe("host mechanics suppression", () => {
  it("renders the CLI steps by default, exactly as the recipe always has", () => {
    const rendered = getPrompt("route");
    expect(rendered).toContain("detect --json");
    expect(rendered).toContain("info --json");
    // The fenced command block, not merely the words somewhere in the text.
    expect(rendered).toMatch(/Run:\n {3}```\n {3}.*detect --json\n {3}```/);
  });

  it("replaces them with what the caller must supply", () => {
    const rendered = getPrompt("route", { mechanics: false });
    expect(rendered).not.toContain("detect --json");
    expect(rendered).not.toContain("info --json");
    expect(rendered).toContain("The caller supplies");
  });

  it("reduces every recipe citation in an exported topic to its name", () => {
    // `mechanics: false` promises a citation renders as the topic name, not
    // as `<taskless-cli> agent <topic>` (taskless/cli#652). The topic list
    // comes from the recipes on disk so a citation of a new recipe is caught
    // too, and `\s+` catches a citation wrapped across a line break.
    const names = canonicalRecipeTopics().join("|");
    const citation = new RegExp(String.raw`\bagent\s+(?:${names})\b`);
    for (const topic of TOPICS) {
      const rendered = getPrompt(topic, { mechanics: false });
      expect(rendered, topic).not.toMatch(citation);
      // The default render still cites them as commands.
      expect(getPrompt(topic), topic).toMatch(citation);
    }
  });

  it("leaves no malformed command behind when the caller has no CLI", () => {
    // The defect this option exists for. `invocation` substitutes a binary
    // NAME inside a command, so a consumer with no CLI that sets it to a
    // phrase renders `Run: <phrase> detect --json` — an instruction to execute
    // something that does not parse, which is worse than either honest answer.
    const withInvocation = getPrompt("route", {
      invocation: "no CLI is available",
    });
    expect(withInvocation).toContain("no CLI is available detect --json");

    const withMechanicsOff = getPrompt("route", {
      mechanics: false,
      invocation: "no CLI is available",
    });
    expect(withMechanicsOff).not.toContain("no CLI is available detect");
    expect(withMechanicsOff).not.toMatch(/Run:\n {3}```/);
  });

  it("leaves no dangling connective where the command was", () => {
    // Replacing only the command left "This returns" with nothing to refer to
    // and "and note" as a fragment. The connective is part of the substitution
    // for that reason, so each step reads as a sentence in both modes.
    const rendered = getPrompt("route", { mechanics: false });
    expect(rendered).not.toMatch(/^\s*This returns/m);
    expect(rendered).not.toMatch(/^\s*and note/m);
    expect(rendered).toContain(
      "The caller supplies this evidence, which names"
    );
    expect(rendered).toContain("The caller supplies `loggedIn` and `ghOwner`.");
  });

  it("keeps each step's prose attached to the block its placeholder supplies", () => {
    // The seam this option introduced. A step's rendering now comes from two
    // independent sources that agree only by construction: the placeholder
    // supplies the trailing newlines, and `route.md` supplies the tail prose
    // on the SAME template line. Reflowing that line in an editor would
    // separate them and change the rendered bytes.
    //
    // Nothing else would catch it. The agent-command parity test renders both
    // sides from the same source at test time, so a reflow moves them
    // together, and the fenced-block regex above pins the block without
    // pinning where the prose resumes.
    const rendered = getPrompt("route");
    expect(rendered).toContain(
      "```\n   This returns the configured linters, languages, and the repo's own\n   rule styles."
    );
    expect(rendered).toContain(
      "```\n   and note `loggedIn` and `ghOwner`. Do this now, not later: they change\n   which destinations exist,"
    );
  });

  it("names the destination by topic rather than by command", () => {
    // taskless/cli#469. Step 8, the failure fallback and See Also all named a
    // recipe as a command to fetch, so a caller with no terminal still got
    // invocations after asking for none. The citation reduces to the topic
    // name, which is the answer the step asks for.
    const rendered = getPrompt("route", { mechanics: false });
    expect(rendered).toContain("**Name the destination.**");
    expect(rendered).not.toContain("**Name the command.**");
    expect(rendered).toMatch(/```\n {3}create-vale-rule\n {3}```/);
    expect(rendered).toContain("- `create-sg-rule`: author a local ast-grep");
    expect(rendered).toContain("On yes, fetch\n  `create-remote-rule`.");
    expect(rendered).not.toContain("<taskless-cli>");
    expect(rendered).not.toContain(" agent create-");
  });

  it("still renders every recipe citation as a command by default", () => {
    const rendered = getPrompt("route", { invocation: "npx @taskless/cli" });
    expect(rendered).toContain("**Name the command.**");
    expect(rendered).toContain("   npx @taskless/cli agent create-vale-rule\n");
    expect(rendered).toContain(
      "- `npx @taskless/cli agent create-sg-rule`: author a local ast-grep"
    );
    expect(rendered).toContain("`npx @taskless/cli agent create-remote-rule`.");
  });

  it("keeps the evidence itself, since the criteria are stated in terms of it", () => {
    // Dropping the steps entirely would lose the inputs, not just the
    // commands: the prose below each step describes what the evidence holds.
    const rendered = getPrompt("route", { mechanics: false });
    expect(rendered).toContain("linters");
    expect(rendered).toContain("loggedIn");
    expect(rendered).toContain("ghOwner");
  });
});

describe("header suppression", () => {
  it("drops the header line and the blank line after it, leaving the body intact", () => {
    const withHeader = getPrompt("create-sg-rule");
    const withoutHeader = getPrompt("create-sg-rule", { header: false });

    expect(withHeader.startsWith("# Topic: create-sg-rule")).toBe(true);
    expect(withoutHeader.startsWith("# Topic:")).toBe(false);
    // The body is the same string, minus the header line and its blank line.
    expect(withoutHeader).toBe(withHeader.split("\n").slice(2).join("\n"));
  });

  it("drops the fetch-time directive with the version", () => {
    // A header-less rendering is for a consumer embedding the text in its
    // own prompt. "Re-run the CLI" is as wrong there as a version string, so
    // the block is stripped whole, however many lines it holds.
    const served = getRecipe("check", {
      directive: true,
      invocation: "npx @taskless/cli",
      header: false,
    })!;
    expect(served).not.toContain("do not reuse this copy");
    expect(served).not.toMatch(/CLI v\d/);
    expect(served).toBe(
      getRecipe("check", { header: false, invocation: "npx @taskless/cli" })
    );
  });

  it("leaves no CLI version string behind", () => {
    for (const topic of TOPICS) {
      const withoutHeader = getPrompt(topic, { header: false });
      expect(withoutHeader, `${topic} kept the version`).not.toContain(
        __VERSION__
      );
      expect(withoutHeader, `${topic} kept a version header`).not.toMatch(
        /CLI v\d/
      );
    }
  });

  it("keeps the header by default", () => {
    expect(getPrompt("create-sg-rule")).toBe(
      getPrompt("create-sg-rule", { header: true })
    );
    expect(getPrompt("create-sg-rule")).toBe(getPrompt("create-sg-rule", {}));
  });
});

describe("one command per call", () => {
  // The skill states this rule, but an agent deep in a recipe copies the
  // recipe's own examples, and chaining crept back in there (taskless/cli#532).
  // Asserted over every topic and both variants, with and without the header,
  // since `header: false` must not take the rule with it.
  //
  // Except the feedback invite, which is never served alone: the survey gate
  // appends it, header-less, under a recipe that has already stated the rule.
  const FRAGMENT_TOPIC = "feedback-invite";

  it("states the rule beneath every recipe's header", () => {
    const invocation = "npx @taskless/cli@1.2.3";
    const rule = oneCommandPerCall(invocation);
    const variants = canonicalRecipeTopics()
      .filter((topic) => topic !== FRAGMENT_TOPIC)
      .flatMap((topic) => [
        { topic, anonymous: false },
        { topic, anonymous: true },
      ]);
    for (const { topic, anonymous } of variants) {
      const served = getRecipe(topic, { anonymous, invocation });
      expect(served, `${topic} has no recipe`).toBeDefined();
      expect(served!.split("\n").slice(0, 3), topic).toEqual([
        expect.stringMatching(/^# Topic: /),
        "",
        rule,
      ]);
      const withoutHeader = getRecipe(topic, {
        anonymous,
        invocation,
        header: false,
      });
      expect(
        withoutHeader?.startsWith(`${rule}\n`),
        `${topic} lost the rule with its header`
      ).toBe(true);
    }
  });

  it("names no invocation for a caller with no CLI", () => {
    // `mechanics: false` must leave no invocation behind (taskless/cli#469),
    // so the rule is stated against "the Taskless invocation" instead.
    const rule = oneCommandPerCall();
    expect(rule).not.toContain("<taskless-cli>");
    for (const topic of canonicalRecipeTopics()) {
      if (topic === FRAGMENT_TOPIC) continue;
      const rendered = getRecipe(topic, { mechanics: false })!;
      expect(rendered.split("\n")[2], topic).toBe(rule);
    }
  });
});

describe("anonymous variants", () => {
  it("returns the variant text for a topic that has one", () => {
    const canonical = getRecipe("improve-rule");
    const anonymous = getRecipe("improve-rule", { anonymous: true });
    expect(anonymous).toBeDefined();
    expect(anonymous).not.toBe(canonical);
    expect(anonymous).toContain("(local mode)");
  });

  it("falls back to the canonical recipe for a topic without one", () => {
    expect(getRecipe("create-sg-rule", { anonymous: true })).toBe(
      getRecipe("create-sg-rule")
    );
  });
});

describe("typed accessor", () => {
  it("exposes a render function per exported topic", () => {
    expect(Object.keys(PROMPTS).toSorted()).toEqual(TOPICS.toSorted());
    for (const topic of TOPICS) {
      expect(PROMPTS[topic]()).toBe(getPrompt(topic));
    }
  });

  it("passes options through the map", () => {
    expect(PROMPTS["create-sg-rule"]({ header: false })).toBe(
      getPrompt("create-sg-rule", { header: false })
    );
  });

  it("rejects an unknown topic at compile time", () => {
    // @ts-expect-error "nope" is not a member of PromptTopic
    expect(() => getPrompt("nope")).toThrow();
  });
});

describe("agent command parity", () => {
  // The command scans its working directory for the passages that describe
  // detected linters, so it runs against an empty one and the export is told
  // the same measured answer: no linters.
  let emptyDirectory: string;
  beforeAll(async () => {
    emptyDirectory = await mkdtemp(join(tmpdir(), "taskless-parity-"));
  });
  afterAll(async () => {
    await rm(emptyDirectory, { recursive: true, force: true });
  });

  it.each([...TOPICS])(
    "matches `taskless agent %s --full` byte for byte",
    async (topic) => {
      // `--full`, because the default output of a long topic is its outline
      // (taskless/cli#672) and the export renders the whole recipe.
      const { stdout } = await execFileAsync("node", [
        binPath,
        "agent",
        topic,
        "--full",
        `--dir=${emptyDirectory}`,
      ]);
      // The command trims trailing whitespace before printing; console.log then
      // adds the single newline that stdout carries. It also asks for the
      // fetch-time directive, which the export leaves off by default; a
      // consumer that wants the served text asks for it the same way.
      expect(stdout.trimEnd()).toBe(
        getPrompt(topic, { directive: true, linters: [] }).trimEnd()
      );
    }
  );
});

describe("route's per-linter passage", () => {
  const LINTER_HEADINGS = [
    "**ESLint**",
    "**Biome**",
    "**Oxlint**",
    "**Ruff**",
    "**pylint**",
    "**flake8**",
    "**golangci-lint**",
  ];

  it("describes only the linters it is told were detected", () => {
    const route = getPrompt("route", { linters: ["ruff", "prettier"] });
    expect(route).toContain("**Ruff**");
    expect(route).toContain("`banned-api` (TID251)");
    for (const heading of LINTER_HEADINGS.filter((h) => h !== "**Ruff**")) {
      expect(route).not.toContain(heading);
    }
  });

  it("says so when no detected tool can host a rule", () => {
    const route = getPrompt("route", { linters: ["prettier"] });
    for (const heading of LINTER_HEADINGS) {
      expect(route).not.toContain(heading);
    }
    expect(route).toContain("found no linter here that can host a rule");
    expect(route).not.toContain("`prettier`");
  });

  it("describes oxlint when it is the only linter detected", () => {
    const route = getPrompt("route", { linters: ["oxlint"] });
    expect(route).toContain("**Oxlint**");
    expect(route).not.toContain("found no linter here");
  });

  it("describes golangci-lint and its catch-alls when detected", () => {
    const route = getPrompt("route", { linters: ["golangci-lint"] });
    expect(route).toContain("**golangci-lint**");
    expect(route).toContain("`forbidigo`");
    expect(route).toContain("`depguard`");
    expect(route).toContain("create-legacy-rule --tool=golangci-lint`.");
    expect(route).not.toContain("with no guide of their own");
    expect(route).not.toContain("found no linter here");
  });

  it("never drops a detected linter that has no guide of its own", () => {
    const route = getPrompt("route", { linters: ["eslint", "stylelint"] });
    expect(route).toContain("**ESLint**");
    expect(route).toContain("with no guide of their own: `stylelint`");
    expect(route).toContain("create-legacy-rule --tool=stylelint`.");
    expect(route).not.toContain("found no linter here");
  });

  it("names a detected linter even when none of them has a guide", () => {
    const route = getPrompt("route", { linters: ["stylelint"] });
    expect(route).toContain("with no guide of their own: `stylelint`");
    expect(route).not.toContain("found no linter here");
  });

  it("keeps a tool that is not a legacy host out of that list", () => {
    const route = getPrompt("route", {
      linters: ["eslint", "prettier", "vale"],
    });
    expect(route).not.toContain("with no guide of their own");
  });

  it("says detect is a fixed list only when something was scanned", () => {
    const fixedList = "`detect` recognizes a fixed list of tools";
    expect(getPrompt("route", { linters: ["ruff"] })).toContain(fixedList);
    expect(getPrompt("route")).not.toContain(fixedList);
  });

  it("describes every linter when nothing was scanned", () => {
    const route = getPrompt("route");
    for (const heading of LINTER_HEADINGS) {
      expect(route).toContain(heading);
    }
  });

  it("names the topic rather than a command when mechanics are off", () => {
    const route = getPrompt("route", { mechanics: false });
    expect(route).toContain("Fetch `create-legacy-rule` with tool `ruff`.");
    expect(route).not.toContain("--tool=");
  });

  it("is rendered from the repository the agent command scans", async () => {
    const directory = await mkdtemp(join(tmpdir(), "taskless-route-"));
    try {
      await writeFile(join(directory, "ruff.toml"), "line-length = 100\n");
      // The per-linter passage is served on request (taskless/cli#672).
      const { stdout } = await execFileAsync("node", [
        binPath,
        "agent",
        "route",
        "--section=legacy-linters",
        `--dir=${directory}`,
      ]);
      expect(stdout).toContain("The linters `detect` found here");
      expect(stdout).toContain("**Ruff**");
      expect(stdout).toContain("agent create-legacy-rule --tool=ruff`.");
      expect(stdout).not.toContain("**ESLint**");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("topic membership", () => {
  it("classifies every canonical recipe as exported or internal", async () => {
    const onDisk = await canonicalTopicsOnDisk();
    const classified = [...TOPICS, ...INTERNAL_TOPICS].toSorted();

    // Fails in both directions: an unclassified new recipe, and an exported or
    // internal topic whose recipe file is gone.
    expect(classified).toEqual(onDisk);
    // The embed must agree with the disk too, so a stale glob cannot hide a
    // divergence the check is meant to catch.
    expect(canonicalRecipeTopics().toSorted()).toEqual(onDisk);
  });

  it("keeps the two lists disjoint", () => {
    const overlap = TOPICS.filter((topic) =>
      (INTERNAL_TOPICS as readonly string[]).includes(topic)
    );
    expect(overlap).toEqual([]);
  });
});

describe("built prompts entry", () => {
  it("emits the entry and its declarations", async () => {
    await expect(
      readFile(distributionPromptsPath, "utf8")
    ).resolves.toBeTruthy();
    await expect(
      readFile(resolve(distributionDirectory, "prompts/index.d.ts"), "utf8")
    ).resolves.toContain("getPrompt");
  });

  it("leaves the CLI entry untyped", async () => {
    // The `.` export has no `types` condition. A `dist/index.d.ts` emitted
    // beside `dist/index.js` would hand consumers a typed CLI surface the
    // package never promised, as a side effect of typing the prompts entry —
    // which is the whole reason `tsconfig.public.json` scopes its include list.
    await expect(
      readFile(resolve(distributionDirectory, "index.d.ts"), "utf8")
    ).rejects.toThrow(/ENOENT/);
  });

  it("is a library module, not an executable script", async () => {
    const source = await readFile(distributionPromptsPath, "utf8");
    // The shebang plugin serves the `bin` entry. A `#!` line here would be a
    // syntax error for anything that imports the module.
    expect(source.startsWith("#!")).toBe(false);
    const bin = await readFile(binPath, "utf8");
    expect(bin.startsWith("#!/usr/bin/env node")).toBe(true);
  });

  it("inlines every build define", async () => {
    const { getPrompt: getBuiltPrompt } = await importBuiltPrompts();
    const rendered = getBuiltPrompt("create-sg-rule");
    expect(rendered).toContain(`CLI v${__VERSION__}`);
    expect(rendered).not.toMatch(/__[A-Z_]+__/);
    expect(rendered).not.toMatch(UNRESOLVED_PLACEHOLDER);
  });

  it("renders identically from the built artifact and from source", async () => {
    const { getPrompt: getBuiltPrompt } = await importBuiltPrompts();
    expect(getBuiltPrompt("create-sg-rule")).toBe(getPrompt("create-sg-rule"));
    expect(getBuiltPrompt("create-sg-rule", { header: false })).toBe(
      getPrompt("create-sg-rule", { header: false })
    );
  });
});

/**
 * Module specifiers a **source** file imports, static and dynamic.
 *
 * Scoped to hand-written TypeScript on purpose. A regex is sound over a module
 * someone wrote and unsound over one a bundler generated: a built chunk embeds
 * every recipe as a string literal, so prose containing `from "…"` reads as an
 * import. The built graph is checked in the build instead — see
 * `assert-prompts-graph` in `vite.config.ts`, which reads rollup's resolved
 * `imports`/`dynamicImports` rather than guessing at them from text.
 */
function importSpecifiers(source: string): string[] {
  const specifiers = new Set<string>();
  for (const match of source.matchAll(/\bfrom\s*["']([^"']+)["']/g)) {
    specifiers.add(match[1]!);
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']/g)) {
    specifiers.add(match[1]!);
  }
  for (const match of source.matchAll(/\bimport\s*["']([^"']+)["']/g)) {
    specifiers.add(match[1]!);
  }
  return [...specifiers];
}

describe("prompts entry carries no CLI runtime", () => {
  // Everything the render path is allowed to reach: embedded text, the leaf
  // Zod schemas, the invocation rewrite, the engine capability constants, and
  // the templating library.
  //
  // `../rules/capabilities` earns its place by being pure data — the reach of
  // the pinned `sg` and Vale binaries, transcribed rather than probed at render
  // time. It sits under `src/rules/` beside its subject rather than in
  // `src/prompts/`, but it imports nothing at all, so it cannot drag the
  // command layer in behind it. The vendor-contract tests, which do spawn the
  // binaries, are what keep it honest; see taskless/cli#151.
  const ALLOWED_SOURCE_IMPORTS = new Set([
    "sprintf-js",
    "zod",
    "../util/invocation",
    "../rules/capabilities",
    "../schemas/rules-create",
    "../schemas/rules-improve",
    // A third leaf schema, embedded into the `feedback` recipe. It imports
    // `zod` and `src/survey/constants.ts`, which is pure data like
    // `../rules/capabilities` and imports nothing at all.
    "../schemas/feedback",
    // The `report` recipe's facts schema. It imports `zod` and nothing else.
    "../schemas/report-facts",
    // The custom-rule threshold the detector compares against. A constant in a
    // module of its own that imports nothing, kept apart from the detector so
    // this graph does not reach the `node:fs` the detector reads with.
    "../detect/custom-rule-threshold",
    "./recipes.js",
    // The table-of-contents helpers the `agent` command serves a long topic
    // with. String work only, and it imports only `./slots`.
    "./sections",
    // The host extension points. String work only, and it imports nothing.
    // Both are also named with `.js` by `index.ts`, which re-exports their
    // types for the published declarations.
    "./slots",
    "./sections.js",
    "./slots.js",
  ]);

  it("imports nothing outside the allowlist at source level", async () => {
    for (const file of ["index.ts", "recipes.ts"]) {
      const source = await readFile(
        resolve(import.meta.dirname, "../src/prompts", file),
        "utf8"
      );
      for (const specifier of importSpecifiers(source)) {
        expect(
          ALLOWED_SOURCE_IMPORTS.has(specifier),
          `src/prompts/${file} imports ${specifier}`
        ).toBe(true);
      }
    }
  });

  // The built graph is NOT asserted here. `assert-prompts-graph` in
  // `vite.config.ts` fails the build if the prompts entry reaches the CLI entry
  // or imports anything external, so a bundle that leaks cannot be emitted in
  // the first place — there is no artifact left for a test to inspect. This
  // file keeps the source-level constraint, which is about what we wrote rather
  // than about what the build produced.
});

describe("Vale directives never reach a reader", () => {
  // A recipe is checked by this repository's own rules, and two of them teach
  // through a worked example that quotes the words a shipped rule flags. The
  // exclusion is a marker in the file rather than a whole-file exemption, which
  // buys back 33 findings of coverage. It is only honest if the marker is
  // invisible to the agent the recipe is written for.

  it("strips a directive line whole, leaving no blank line behind", () => {
    const source = [
      "before",
      "<!-- vale no-hedging.no-hedging = NO -->",
      "after",
    ].join("\n");
    expect(stripValeDirectives(source)).toBe("before\nafter");
  });

  it("strips an indented directive, and the blanket form", () => {
    expect(stripValeDirectives("a\n   <!-- vale off -->\nb")).toBe("a\nb");
    expect(stripValeDirectives("a\n<!-- vale on -->\nb")).toBe("a\nb");
  });

  it("leaves a documented directive alone, because that is content", () => {
    // create-vale-rule.md TEACHES this syntax. A strip that removed any mention
    // would delete the lesson rather than the marker, so the pattern is
    // anchored to the start of a line and this stays.
    const documented =
      "   `<!-- vale <id>.<id> = NO -->` is applied to the parsed text.";
    expect(stripValeDirectives(documented)).toBe(documented);
  });

  it("leaves an ordinary HTML comment alone", () => {
    const other = "<!-- a note that is not a vale directive -->";
    expect(stripValeDirectives(other)).toBe(other);
  });

  it("serves no recipe containing a directive", () => {
    // The property that actually matters, asserted over every topic in the
    // build rather than only the ones carrying a directive today.
    //
    // Both variants. `canonicalRecipeTopics()` lists canonical names only, so
    // iterating it alone would leave a directive in a `.anonymous` recipe
    // unasserted, and that variant is served by the same path.
    const variants = canonicalRecipeTopics().flatMap((topic) => [
      { topic, options: {} },
      { topic, options: { anonymous: true } },
    ]);
    for (const { topic, options } of variants) {
      const served = getRawRecipe(topic, options);
      // Asserted before the negative match, or an undefined recipe would
      // satisfy "contains no directive" by containing nothing at all.
      expect(served, `${topic} has no recipe`).toBeDefined();
      expect(served?.text, `${topic} leaks a Vale directive`).not.toMatch(
        /^[ \t]*<!--\s*vale\b/m
      );
    }
  });
});

describe("runtime capture quirks", () => {
  // Each is pinned against the bundled binary in
  // ast-grep-vendor-contract.test.ts; this checks the recipe states them
  // (taskless/cli#654).
  it("names the four ast-grep traps a capture hits", () => {
    const rendered = getPrompt("create-runtime-rule");
    expect(rendered).toContain("## Capture quirks");
    expect(rendered).toContain(
      "**`Tsx` and `TypeScript` are two parsers, not aliases.**"
    );
    expect(rendered).toContain(
      "- pattern: foo($VAR)\n      - pattern: foo($VAR, $$$)"
    );
    expect(rendered).toContain(
      "**A match on a chained call starts at the head of the chain.**"
    );
    expect(rendered).toContain(
      "**A `jsx_text` match starts at the end of the opening tag.**"
    );
  });
});

describe("fixture sources", () => {
  // The recipes in which the agent writes fixtures itself. A recipe that only
  // submits cases to the generator carries its own sentence instead.
  const FIXTURE_WRITERS = [
    "create-sg-rule",
    "create-vale-rule",
    "create-runtime-rule",
  ] as const;

  it.each(FIXTURE_WRITERS)("%s carries the shared passage", (topic) => {
    const rendered = getPrompt(topic);
    expect(rendered).toContain("**Where the cases come from.**");
    expect(rendered).toContain("**Copy before you invent.**");
  });

  it("the anonymous improve-rule carries it, since it adds cases itself", () => {
    const rendered = getRecipe("improve-rule", { anonymous: true });
    expect(rendered).toContain("(local mode)");
    expect(rendered).toContain("**Where the cases come from.**");
  });

  it("names the detect command when the CLI is available", () => {
    const rendered = getPrompt("create-sg-rule", {
      invocation: "pnpm dlx @taskless/cli@latest",
    });
    expect(rendered).toContain(
      "otherwise run `pnpm dlx @taskless/cli@latest detect --json`"
    );
  });

  it("names no command, and promises no evidence, with mechanics off", () => {
    const rendered = getPrompt("create-sg-rule", { mechanics: false });
    expect(rendered).toContain(
      "**Write every case to the repository's linters.**"
    );
    expect(rendered).not.toContain("detection evidence");
    expect(rendered).not.toContain("otherwise run");
  });
});

describe("environment status", () => {
  const invocation = "npx @taskless/cli@1.0.0";

  it("says nothing was checked when no environment is supplied", () => {
    const text = getRecipe("ok", { invocation }) ?? "";
    expect(text).toContain("was not checked");
    expect(text).not.toContain("Your Taskless environment is up to date");
    expect(text).not.toContain("Your Taskless environment is out of date");
  });

  it("says up to date when there are no steps", () => {
    const text = getRecipe("ok", { invocation, environment: { steps: [] } });
    expect(text).toContain(
      "Your Taskless environment is up to date and you can proceed."
    );
  });

  it("numbers each step and fences its command", () => {
    const text =
      getRecipe("ok", {
        invocation,
        environment: {
          steps: [
            {
              part: "cli",
              text: "Newer CLI.",
              command: "npx @taskless/cli@2.0.0",
            },
            { part: "skill", text: "Refreshed by the step above." },
            {
              part: "rules",
              text: "Rules owe a reconcile.",
              command: `${invocation} update`,
            },
          ],
        },
      }) ?? "";
    expect(text).toContain(
      "Your Taskless environment is out of date, the following steps are needed in order for commands to work reliably:"
    );
    expect(text).toContain(
      "1. Newer CLI.\n   ```\n   npx @taskless/cli@2.0.0\n   ```"
    );
    expect(text).toContain("2. Refreshed by the step above.\n\n3.");
    expect(text).toContain(`run \`${invocation} agent ok\` again`);
    expect(text).toContain("Leave the rules step until then");
    expect(text).toContain("The user can decline the upgrade.");
    expect(text).toContain("so apply the rules step now");
  });

  it("gives the CLI step to the user and keeps the rules out of it", () => {
    const text =
      getRecipe("ok", {
        invocation,
        environment: {
          steps: [{ part: "cli", text: "Newer CLI.", command: "npx x@2.0.0" }],
        },
      }) ?? "";
    expect(text).toContain("user's to do");
    expect(text).not.toContain("Leave the rules step");
    expect(text).toContain("The user can decline the upgrade.");
    expect(text).not.toContain("so apply the rules step now");
    expect(text).not.toContain("Apply this step yourself");
  });

  it("offers the harness's prefix for the first command it can run", () => {
    const text =
      getRecipe("ok", {
        invocation,
        environment: {
          shell: { name: "Cursor", prefix: "/shell ", caveat: "it is limited" },
          steps: [{ part: "cli", text: "Newer CLI.", command: "npx x@2.0.0" }],
        },
      }) ?? "";
    expect(text).toContain("in Cursor by typing");
    expect(text).toContain("`/shell npx x@2.0.0`");
    expect(text).toContain("or in another terminal if it takes longer");
    expect(text).toContain("since it is limited");
  });

  it("offers only another terminal for an unknown harness", () => {
    const text =
      getRecipe("ok", {
        invocation,
        environment: {
          steps: [{ part: "cli", text: "Newer CLI.", command: "npx x@2.0.0" }],
        },
      }) ?? "";
    expect(text).toContain("to run themselves:\nin another terminal.");
    expect(text).not.toContain("prefix");
  });

  it("has the agent apply the rules step now when only the skill is the user's", () => {
    // No CLI step means no newer CLI, so nothing the user runs can change
    // what the rules owe. Holding the step back for one told the agent to
    // wait on a reason that did not apply (taskless/cli#645).
    const text =
      getRecipe("ok", {
        invocation,
        environment: {
          steps: [
            { part: "skill", text: "Skill.", command: "npx x skill" },
            {
              part: "rules",
              text: "Rules owe a reconcile.",
              command: `${invocation} update`,
            },
          ],
        },
      }) ?? "";
    expect(text).toContain("user's to do");
    expect(text).not.toContain("newer CLI");
    expect(text).not.toContain("Leave the rules step");
    expect(text).toContain("so apply the rules step now");
    expect(text).toContain("to its last step");
    expect(text).not.toContain("The user can decline the upgrade.");
  });

  it("has the agent apply a rules step when nothing else is owed", () => {
    const text =
      getRecipe("ok", {
        invocation,
        environment: {
          steps: [
            {
              part: "rules",
              text: "Rules owe a reconcile.",
              command: `${invocation} update`,
            },
          ],
        },
      }) ?? "";
    expect(text).toContain("Apply this step yourself");
    expect(text).toContain("to its last step");
    expect(text).not.toContain("user's to do");
  });
});
