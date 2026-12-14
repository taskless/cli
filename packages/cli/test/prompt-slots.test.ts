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
import { applySlots, findSlots } from "../src/prompts/slots";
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
  ],
  "create-vale-rule": [
    "command-rule",
    "preconditions",
    "write-style",
    "write-config",
    "write-tests",
    "run-checks",
    "report",
    "case-sources",
  ],
  route: [
    "command-rule",
    "preconditions",
    "read-repository",
    "read-login",
    "offer-service",
    "name-destination",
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

describe("slot markers", () => {
  const where = "test.md";

  it("refuses a nested slot", () => {
    expect(() =>
      findSlots(
        "<!-- slot: a -->\n<!-- slot: b -->\n<!-- /slot -->\n<!-- /slot -->",
        where
      )
    ).toThrow(/test\.md:2: slot "a" is still open/);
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
