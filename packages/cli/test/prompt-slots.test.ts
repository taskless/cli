import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import {
  TOPICS,
  getInstructions,
  getPrompt,
  getRawInstructions,
  listPromptSections,
  listPromptSlots,
  type PromptOptions,
  type PromptTopic,
} from "../src/prompts/index";
import {
  canonicalRecipeTopics,
  getServedRecipeText,
} from "../src/prompts/recipes";
import { sectionLinks, splitSections } from "../src/prompts/sections";
import { applySlots, findSlots, slotTexts } from "../src/prompts/slots";
import { builtDirectory } from "./support/built-cli";

/**
 * The slot names each exported topic promises a host. Pinned, because a host
 * addresses a slot by name: renaming or removing one is a breaking change for
 * it, and must be a deliberate edit here, not a side effect of rewording a
 * recipe.
 */
const SLOTS: Record<string, string[]> = {
  "create-sg-rule": [
    "command-rule",
    "you-are-here",
    "goal",
    "preconditions",
    "learn-format",
    "gather-cases",
    "existing-rules",
    "write-rule",
    "write-tests",
    "run-checks",
    "report",
    "escalate",
    "case-sources",
    "case-linters",
    "check-many-rules",
    "language-mistakes",
    "detect-language-row",
    "find-kind",
    "detect-language-quirk",
    "keyword-kind-workaround",
    "local-notes",
  ],
  "create-vale-rule": [
    "command-rule",
    "you-are-here",
    "preconditions",
    "write-style",
    "write-config",
    "write-tests",
    "run-checks",
    "report",
    "upstream-styles",
    "style-file",
    "missing-converter",
    "fixture-paths",
    "fixture-scope",
    "case-sources",
    "case-linters",
    "check-real-file",
    "corpus-pass",
    "check-commands",
    "check-many-rules",
    "config-checks",
  ],
  route: [
    "command-rule",
    "goal",
    "preconditions",
    "read-repository",
    "read-login",
    "state-evidence",
    "engine-reach",
    "legacy-ladder",
    "destination-table",
    "legacy-fallback",
    "split-runtime",
    "unknown-owner",
    "offer-service",
    "name-destination",
    "language-spelling",
    "workflow-language",
    "trust-tier",
    "legacy-tie",
    "unclear-tie",
    "engine-availability",
    "ambiguous-engine",
    "stay-local",
  ],
  "create-runtime-rule": [],
};

/** The option sets a host renders with, each checked for every property below. */
const OPTION_SETS: PromptOptions[] = [
  {},
  { header: false },
  { header: false, mechanics: false },
];

const MARKER = /<!--\s*\/?slot\b/;

describe("prompt slots", () => {
  it("pins the slots each exported topic carries", () => {
    for (const topic of TOPICS) {
      expect(
        listPromptSlots(topic).map(({ name }) => name),
        topic
      ).toEqual(SLOTS[topic]);
    }
  });

  it("never prints a slot marker", () => {
    for (const topic of canonicalRecipeTopics()) {
      expect(getServedRecipeText(topic), topic).not.toMatch(MARKER);
    }
    for (const topic of TOPICS) {
      for (const options of OPTION_SETS) {
        expect(getPrompt(topic, options), topic).not.toMatch(MARKER);
        expect(getRawInstructions(topic, options).text, topic).not.toMatch(
          MARKER
        );
      }
    }
  });

  it("renders the recipe's own text when no slot is filled", () => {
    for (const topic of TOPICS) {
      for (const options of OPTION_SETS) {
        expect(getPrompt(topic, { ...options, slots: {} }), topic).toBe(
          getPrompt(topic, options)
        );
      }
    }
  });

  it("round-trips every slot through the function form unchanged", () => {
    // The function receives the passage without its step number or
    // indentation; handing it straight back must reproduce the recipe byte for
    // byte, or a host extending a step would also be reformatting it.
    for (const topic of TOPICS) {
      for (const options of OPTION_SETS) {
        const slots = Object.fromEntries(
          listPromptSlots(topic, options).map(({ name }) => [
            name,
            (text: string) => text,
          ])
        );
        expect(getPrompt(topic, { ...options, slots }), topic).toBe(
          getPrompt(topic, options)
        );
      }
    }
  });

  it("hands the function the text listPromptSlots reports", () => {
    const options: PromptOptions = { header: false, mechanics: false };
    for (const topic of TOPICS) {
      for (const { name, text } of listPromptSlots(topic, options)) {
        let received: string | undefined;
        getPrompt(topic, {
          ...options,
          slots: {
            [name]: (original) => {
              received = original;
              return original;
            },
          },
        });
        expect(received, `${topic} ${name}`).toBe(text);
      }
    }
  });

  it("keeps a step's number and indents the host's text under it", () => {
    const text = getPrompt("create-sg-rule", {
      header: false,
      mechanics: false,
      slots: {
        "learn-format":
          "**Learn the rule format** from the tool schema.\nIt is the one the service checks.",
      },
    });
    expect(text).toContain(
      "1. **Learn the rule format** from the tool schema.\n   It is the one the service checks.\n\n2. **Gather and confirm the pattern**"
    );
    expect(text).not.toContain("ast-grep.github.io/guide/rule-config.html");
  });

  it("extends a passage through the function form", () => {
    const text = getPrompt("create-sg-rule", {
      header: false,
      slots: {
        "gather-cases": (original) =>
          `${original}\n\nThe request carries the cases.`,
      },
    });
    expect(text).toMatch(
      /confirm exclusions with the user\.\n\n {3}The request carries the cases\.\n\n3\. /
    );
  });

  it("removes a passage given empty text, leaving one blank line", () => {
    const text = getPrompt("create-sg-rule", {
      header: false,
      slots: { escalate: "", report: "" },
    });
    expect(text).not.toContain("**On failure, escalate");
    expect(text).not.toContain("**On success, report");
    expect(text).not.toMatch(/\n\n\n/);
    expect(text).toContain("go to step 8");
  });

  it("removes a section's heading with its whole body", () => {
    for (const topic of TOPICS) {
      if (!SLOTS[topic]?.includes("preconditions")) continue;
      const text = getPrompt(topic, {
        header: false,
        slots: { preconditions: "" },
      });
      expect(text, topic).not.toContain("## Preconditions");
      expect(text, topic).not.toMatch(/\n\n\n/);
      expect(text, topic).toMatch(/\n\n## Steps\n/);
    }
  });

  it("keeps a section's heading when its body is replaced", () => {
    const text = getPrompt("route", {
      header: false,
      slots: { preconditions: "- The request carries the evidence." },
    });
    expect(text).toContain(
      "## Preconditions\n- The request carries the evidence.\n\n## Steps"
    );
  });

  it("indents a slot inside an indented block to the block", () => {
    const text = getPrompt("create-vale-rule", {
      header: false,
      slots: { "case-sources": "Take every case from the request." },
    });
    expect(text).toContain("\n   Take every case from the request.\n");
    expect(text).not.toContain("**Where the cases come from.**");
  });

  it("refuses a slot the topic does not carry, naming those it does", () => {
    expect(() =>
      getPrompt("route", { slots: { "learn-format": "x" } })
    ).toThrow(/route has no slot "learn-format"\. Its slots: command-rule,/);
  });

  it("prints a host's text verbatim, never as a template", () => {
    const text = getPrompt("route", {
      slots: { "read-login": "**Read the login state.** 100%(X)s given." },
    });
    expect(text).toContain("2. **Read the login state.** 100%(X)s given.");
  });
});

describe("prompt sections", () => {
  it("lists each topic's sections by the names a filter takes", () => {
    const sections = listPromptSections("create-sg-rule");
    expect(sections.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["steps", "quirks", "languages", "fixtures"])
    );
    expect(sections.find(({ name }) => name === "quirks")).toEqual({
      name: "quirks",
      title: "Quirks",
      onDemand: true,
    });
    expect(sections.find(({ name }) => name === "steps")?.onDemand).toBe(false);
  });

  it("prints only the included sections, after the preamble", () => {
    const text = getPrompt("create-sg-rule", {
      header: false,
      mechanics: false,
      sections: { include: ["languages", "quirks"] },
    });
    const headings = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings).toEqual(["Languages", "Quirks"]);
    expect(text.startsWith("Run each Taskless command")).toBe(true);
  });

  it("leaves out excluded sections and unlinks references to them", () => {
    const text = getPrompt("create-sg-rule", {
      header: false,
      sections: { exclude: ["reading-kinds"] },
    });
    expect(text).not.toContain("## Reading kinds");
    expect(text).not.toContain("(#reading-kinds)");
    expect(text).toContain("See\n   Reading kinds.");
    // Links to sections still printed keep their anchors.
    expect(text).toContain("[Quirks](#quirks)");
  });

  it("changes nothing when every section is selected", () => {
    for (const topic of TOPICS) {
      const include = listPromptSections(topic).map(({ name }) => name);
      expect(getPrompt(topic, { header: false, sections: { include } })).toBe(
        getPrompt(topic, { header: false })
      );
    }
  });

  it("refuses a section the topic does not have", () => {
    expect(() =>
      getPrompt("route", { sections: { include: ["quirks"] } })
    ).toThrow(/route has no section "quirks"/);
  });

  it("composes with slots", () => {
    const text = getInstructions("create-sg-rule", {
      header: false,
      sections: { include: ["steps"] },
      slots: { escalate: "" },
    }).text;
    expect(text).toContain("## Steps");
    expect(text).not.toContain("**On failure, escalate");
  });
});

/**
 * What a passage written for an agent on a developer's machine mentions. A host
 * that renders these recipes in a service has no CLI, no project on disk, no
 * login and no user, so each of these must sit where that host can replace or
 * remove it: in a slot, or in a section listed in {@link LOCAL_SECTIONS}.
 */
const LOCAL_ONLY: Record<string, RegExp> = {
  "a CLI command": /<taskless-cli>|\bTaskless invocation\b/,
  "a .taskless/ path": /\.taskless\b/,
  "a .vale.ini file": /\.vale\.ini\b/,
  "the detect command": /\bdetect\b/,
  "the login state":
    /\b(?:loggedIn|authState|ghOwner)\b|\blog(?:ged)?[ -]?(?:in|out)\b|\binfo --json\b/i,
  "the user": /\busers?\b|\bclarifying question\b/i,
};

/**
 * Text that matches a marker and is right for every host. Removed before the
 * check, as exact phrases, so a new mention beside one is still caught.
 */
const NOT_LOCAL: Record<string, string[]> = {
  "create-vale-rule": [
    // Who reads a finding, not someone to ask.
    "shown to the user",
    // Example prose that a worked rule or a pattern is about.
    "`can login` and `login with`",
    "not 'login', when it's a verb",
    "'login (?:to|into)'",
    "'to login'",
    "`login to`",
  ],
};

/**
 * The sections that are about the local machine from end to end, which a host
 * excludes whole. Pinned, so adding one is a decision: a passage that is local
 * inside a section a host wants belongs in a slot instead.
 */
const LOCAL_SECTIONS: Record<string, string[]> = {
  "create-sg-rule": ["one-rule-one-directory", "reading-kinds", "see-also"],
  "create-vale-rule": [
    "one-rule-one-directory",
    "vale-config",
    "config-schema",
    "empty-results",
  ],
  route: [
    "login-state",
    "detect-output",
    "legacy-linters",
    "failure-fallback-try-verify-escalate",
    "see-also",
    "limits-on-asking",
  ],
};

const HOST_TOPICS = ["create-sg-rule", "create-vale-rule", "route"] as const;
const SERVICE: PromptOptions = { header: false, mechanics: false };

/** Every slot of a topic, filled with nothing. */
function emptySlots(topic: PromptTopic): Record<string, string> {
  return Object.fromEntries(
    listPromptSlots(topic, SERVICE).map(({ name }) => [name, ""])
  );
}

/** Each local-only mention in a text, with the words around it. */
function localMentions(topic: string, text: string): string[] {
  // Joined onto one line, so a phrase is found wherever its lines break.
  let prose = text.replaceAll(/\s+/g, " ");
  for (const phrase of NOT_LOCAL[topic] ?? []) {
    prose = prose.replaceAll(phrase, "");
  }
  return Object.entries(LOCAL_ONLY).flatMap(([label, marker]) => {
    const at = prose.search(marker);
    return at === -1
      ? []
      : [`${label}: …${prose.slice(Math.max(0, at - 60), at + 60)}…`];
  });
}

describe("a host can reach every local-only passage", () => {
  it.each(HOST_TOPICS)(
    "%s keeps none with its slots empty and its on-demand sections excluded",
    (topic) => {
      const text = getPrompt(topic, {
        ...SERVICE,
        slots: emptySlots(topic),
        sections: {
          exclude: listPromptSections(topic)
            .filter(({ onDemand }) => onDemand)
            .map(({ name }) => name),
        },
      });
      expect(localMentions(topic, text)).toEqual([]);
    }
  );

  // Stronger than the test above, which an on-demand section passes by being
  // left out whole. A host wants the quirks without the commands in them, so
  // every section outside the pinned list must come clean through its slots.
  it.each(HOST_TOPICS)(
    "%s keeps none in any section outside the pinned local ones",
    (topic) => {
      const text = getPrompt(topic, {
        ...SERVICE,
        slots: emptySlots(topic),
        sections: { exclude: LOCAL_SECTIONS[topic] ?? [] },
      });
      expect(localMentions(topic, text)).toEqual([]);
    }
  );

  it.each(HOST_TOPICS)(
    "%s pins only on-demand sections that need excluding",
    (topic) => {
      const slots = emptySlots(topic);
      for (const name of LOCAL_SECTIONS[topic] ?? []) {
        expect(
          listPromptSections(topic).find((section) => section.name === name)
            ?.onDemand,
          name
        ).toBe(true);
        const text = getPrompt(topic, {
          ...SERVICE,
          slots,
          sections: { include: [name] },
        });
        expect(localMentions(topic, text), name).not.toEqual([]);
      }
    }
  );

  it.each(HOST_TOPICS)(
    "%s refers to no pinned local section once its slots are empty",
    (topic) => {
      const local = LOCAL_SECTIONS[topic] ?? [];
      // Every section but the local ones, with links left in place, so a
      // reference to a section the host excludes is still visible as a link.
      const { preamble, sections } = splitSections(
        getPrompt(topic, { ...SERVICE, slots: emptySlots(topic) })
      );
      const kept = sections.filter(({ name }) => !local.includes(name));
      const links = sectionLinks(
        [preamble, ...kept.map(({ text }) => text)].join("\n")
      );
      expect(links.filter((name) => local.includes(name))).toEqual([]);
    }
  );

  it("looks for markers and exempts phrases the recipes really contain", () => {
    // A pattern that matches nothing would pass every test above.
    const all = HOST_TOPICS.map((topic) => getPrompt(topic, SERVICE)).join(
      "\n"
    );
    for (const [label, marker] of Object.entries(LOCAL_ONLY)) {
      expect(all, label).toMatch(marker);
    }
    for (const [topic, phrases] of Object.entries(NOT_LOCAL)) {
      const prose = getPrompt(topic as PromptTopic, SERVICE).replaceAll(
        /\s+/g,
        " "
      );
      for (const phrase of phrases) expect(prose).toContain(phrase);
    }
  });

  it.each(HOST_TOPICS)(
    "%s leaves no empty section or doubled blank line behind",
    (topic) => {
      const text = getPrompt(topic, { ...SERVICE, slots: emptySlots(topic) });
      expect(text).not.toMatch(/\n\n\n/);
      for (const section of splitSections(text).sections) {
        const body = section.text.split("\n").slice(1).join("\n").trim();
        expect(body, section.name).not.toBe("");
      }
    }
  );

  it("keeps the numbers of the steps around removed ones", () => {
    const text = getPrompt("route", {
      ...SERVICE,
      slots: { "split-runtime": "", "unknown-owner": "" },
    });
    expect(text).not.toMatch(/^[56]\. /m);
    expect(text).toMatch(/^7\. \*\*Offer the service/m);
  });

  it("claims no evidence the caller may not have supplied", () => {
    for (const topic of ["create-sg-rule", "create-vale-rule"] as const) {
      const linters = listPromptSlots(topic, SERVICE).find(
        ({ name }) => name === "case-linters"
      );
      expect(linters?.text).toContain("Where you were given neither");
      expect(linters?.text).not.toMatch(/caller supplies|detect/);
    }
  });

  it("replaces one bullet of a passage, or the whole passage around it", () => {
    const bullet = getPrompt("create-sg-rule", {
      ...SERVICE,
      slots: { "case-linters": "- **Follow the request's style.**" },
    });
    expect(bullet).toContain(
      "in your report.\n   - **Follow the request's style.**\n   - **Vary only"
    );
    const whole = getPrompt("create-sg-rule", {
      ...SERVICE,
      slots: {
        "case-linters": "- inner",
        "case-sources": "Take every case from the request.",
      },
    });
    expect(whole).toContain("\n   Take every case from the request.\n\n");
    expect(whole).not.toContain("- inner");
  });
});

describe("slot markers", () => {
  const where = "test.md";
  const nested =
    "x\n\n<!-- slot: a -->\none\n<!-- slot: b -->\ntwo\n<!-- /slot -->\nthree\n<!-- /slot -->\n\ny";

  it("fills a nested slot before the one around it", () => {
    expect(slotTexts(nested, where)).toEqual([
      { name: "a", text: "one\ntwo\nthree" },
      { name: "b", text: "two" },
    ]);
    expect(applySlots(nested, undefined, where)).toBe(
      "x\n\none\ntwo\nthree\n\ny"
    );
    expect(applySlots(nested, { b: "" }, where)).toBe("x\n\none\nthree\n\ny");
    expect(
      applySlots(nested, { a: (text) => `[${text}]`, b: "2" }, where)
    ).toBe("x\n\n[one\n2\nthree]\n\ny");
    expect(applySlots(nested, { a: "", b: "2" }, where)).toBe("x\n\ny");
  });

  it("refuses a repeated name at any depth", () => {
    expect(() =>
      findSlots(
        "<!-- slot: a -->\n<!-- slot: a -->\n<!-- /slot -->\n<!-- /slot -->",
        where
      )
    ).toThrow(/test\.md:2: slot "a" appears twice/);
  });

  it("refuses an unclosed slot and a stray close", () => {
    expect(() => findSlots("<!-- slot: a -->\ntext", where)).toThrow(
      /slot "a" is never closed/
    );
    expect(() => findSlots("text\n<!-- /slot -->", where)).toThrow(
      /test\.md:2: closing slot marker/
    );
  });

  it("refuses a repeated name and a malformed marker", () => {
    expect(() =>
      findSlots(
        "<!-- slot: a -->\n<!-- /slot -->\n<!-- slot: a -->\n<!-- /slot -->",
        where
      )
    ).toThrow(/slot "a" appears twice/);
    expect(() => findSlots("text <!-- slot: a -->", where)).toThrow(
      /malformed slot marker/
    );
  });

  it("ignores markers inside a fenced block", () => {
    const text = "```\n<!-- slot: a -->\n```";
    expect(findSlots(text, where)).toEqual([]);
    expect(applySlots(text, undefined, where)).toBe(text);
  });
});

describe("the built prompts entry", () => {
  it("exports the slot and section API", async () => {
    const url = pathToFileURL(resolve(builtDirectory(), "prompts.js")).href;
    const built = (await import(/* @vite-ignore */ url)) as {
      listPromptSlots: (topic: PromptTopic) => Array<{ name: string }>;
      listPromptSections: (topic: PromptTopic) => Array<{ name: string }>;
    };
    expect(built.listPromptSlots("route").map(({ name }) => name)).toEqual(
      SLOTS.route
    );
    expect(built.listPromptSections("route").length).toBeGreaterThan(0);
  });
});
