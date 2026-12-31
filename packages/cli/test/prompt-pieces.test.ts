import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { sprintf } from "sprintf-js";
import { describe, expect, it } from "vitest";

import {
  TOPICS,
  getPiece,
  getPrompt,
  listPieces,
  values,
  type PieceMap,
  type Pieces,
  type PromptTopic,
} from "../src/prompts/index";
import {
  applyPieces,
  checkPieces,
  expandIncludes,
  parsePieces,
  pieceMap,
  pieceText,
} from "../src/prompts/pieces";
import {
  canonicalRecipeTopics,
  getPieceText,
  getServedRecipeText,
  sharedFileNames,
} from "../src/prompts/recipes";
import {
  sectionLinks,
  sectionSlug,
  splitSections,
} from "../src/prompts/sections";
import { builtDirectory } from "./support/built-cli";

/**
 * The pieces each file promises a host. Pinned, because a host addresses a
 * piece by its place: renaming, moving or removing one is a breaking change
 * for it, and must be a deliberate edit here, not a side effect of rewording a
 * recipe.
 */
const PIECES: Record<string, PieceMap> = {
  "create-sg-rule": {
    header: {},
    commandRule: {},
    youAreHere: {},
    goal: {},
    preconditions: {},
    oneRuleOneDirectory: {},
    steps: {
      learnFormat: {},
      gatherCases: {},
      existingRules: {},
      writeRule: {},
      writeTests: {},
      runChecks: {},
      report: {},
      escalate: {},
    },
    fixtures: { fixtureLayout: {}, caseSources: { caseLinters: {} } },
    feedbackLoop: { checkManyRules: {} },
    suppressingAFinding: { ignoreComment: {} },
    readingKinds: {},
    languages: { languageMistakes: {} },
    quirks: {
      detectLanguageRow: {},
      acknowledgedNotices: {},
      regexNeedsKind: {},
      findKind: {},
      detectLanguageQuirk: {},
      tsxParser: {},
      markdownBlocks: {},
    },
    patternQuirks: {
      markdownHeadingPattern: {},
      separatorTrap: {},
      keywordKind: { keywordKindWorkaround: {} },
      awaitedGeneric: {},
    },
    relationalQuirks: {
      siblingStopBy: {},
      descentStopBy: {},
      bareMetavariableNot: {},
    },
    importantNotes: {},
    seeAlso: {},
  },
  "create-vale-rule": {
    header: {},
    commandRule: {},
    youAreHere: {},
    goal: {},
    preconditions: {},
    oneRuleOneDirectory: {},
    steps: {
      writeStyle: {},
      writeConfig: {},
      writeTests: {},
      runChecks: {},
      report: {},
    },
    importantNotes: {},
    extensionPoints: { upstreamStyles: {} },
    styleFields: { styleFile: {} },
    scopes: {},
    scopeQuirks: {},
    exceptionZones: {},
    messages: {},
    patterns: {},
    patternQuirks: {},
    valeConfig: {},
    configSchema: {},
    fileReach: { missingConverter: {} },
    fixtures: {
      fixturePaths: {},
      fixtureLayout: {},
      fixtureScope: {},
      caseSources: { caseLinters: {} },
    },
    nearMisses: { checkRealFile: {} },
    voiceRules: { corpusPass: {} },
    validateAndVerify: { checkCommands: {}, checkManyRules: {} },
    emptyResults: {},
    troubleshooting: { configChecks: {} },
    workedRules: {
      bannedPhrase: {},
      preferredTerm: {},
      productSpelling: {},
      headingCase: {},
      linkText: {},
    },
    moreWorkedRules: {
      occurrenceCap: {},
      doubledWord: {},
      consistentSpelling: {},
      requiredDefinition: {},
    },
    seeAlso: {},
  },
  "create-runtime-rule": {
    header: {},
    commandRule: {},
    youAreHere: {},
    goal: {},
    preconditions: {},
    whatARuntimeRuleIs: {},
    whyThisTierIsGated: {},
    whatHappensTodayLoggedOut: {},
    testingARuleYouWroteYourselfNeedsTheFlag: {
      fixtureLayout: {},
      caseSources: { caseLinters: {} },
    },
    captureQuirks: {},
    steps: {},
    importantNotes: {},
    seeAlso: {},
  },
  route: {
    header: {},
    commandRule: {},
    goal: {},
    preconditions: {},
    steps: {
      readRepository: {},
      readLogin: {},
      stateEvidence: {},
      engineReach: {},
      legacyLadder: {},
      destinationTable: {},
      legacyFallback: {},
      splitRuntime: {},
      unknownOwner: {},
      offerService: {},
      nameDestination: {},
    },
    loginState: {},
    detectOutput: {},
    legacyLinters: {
      linterEslint: {},
      linterBiome: {},
      linterOxlint: {},
      linterRuff: {},
      linterPylint: {},
      linterFlake8: {},
      linterGolangciLint: {},
    },
    astGrepReach: {},
    valeReach: {},
    engineBoundaries: { trustTier: {} },
    workedExamples: {},
    whenTwoDestinationsBothFit: { legacyTie: {}, unclearTie: {} },
    failureFallbackTryVerifyEscalate: {},
    importantNotes: {
      engineAvailability: {},
      ambiguousEngine: {},
      stayLocal: {},
    },
    seeAlso: {},
    limitsOnAsking: {},
  },
  caseSources: { caseLinters: {} },
  commandRule: {},
  fixtureLayout: {},
  ignoreComment: {},
};

const MARKER = /<!--\s*(?:\/?slot|include)\b/;

/** Every path in a map, parents before children, as `getPiece` takes them. */
function paths(map: PieceMap, prefix = ""): string[] {
  return Object.entries(map).flatMap(([name, children]) => [
    prefix + name,
    ...paths(children, `${prefix}${name}/`),
  ]);
}

/** `{ a: { b: value } }` for the path `a/b`. */
function at(path: string, value: Pieces[string]): Pieces {
  let nested = value;
  for (const name of path.split("/").toReversed()) nested = { [name]: nested };
  return nested as Pieces;
}

describe("prompt pieces", () => {
  it("pins the pieces each exported file carries", () => {
    expect(Object.keys(PIECES).toSorted()).toEqual(
      [...TOPICS, ...sharedFileNames()].toSorted()
    );
    for (const [file, pieces] of Object.entries(PIECES)) {
      expect(listPieces(file), file).toEqual(pieces);
    }
  });

  it("names every piece so that JavaScript needs no quotes", () => {
    for (const file of [...canonicalRecipeTopics(), ...sharedFileNames()]) {
      const text = getPieceText(file, undefined, true) ?? "";
      expect(text, file).not.toMatch(MARKER);
    }
    for (const file of Object.keys(PIECES)) {
      for (const path of paths(listPieces(file))) {
        expect(path, file).toMatch(/^[a-z][A-Za-z\d]*(?:\/[a-z][A-Za-z\d]*)*$/);
      }
    }
  });

  it("never prints a marker", () => {
    for (const topic of canonicalRecipeTopics()) {
      expect(getServedRecipeText(topic), topic).not.toMatch(MARKER);
    }
    for (const topic of TOPICS) {
      expect(getPrompt(topic), topic).not.toMatch(MARKER);
      for (const path of paths(listPieces(topic))) {
        expect(getPiece(topic, path, true), path).not.toMatch(MARKER);
      }
    }
  });

  it("gives every piece some text", () => {
    for (const file of Object.keys(PIECES)) {
      for (const path of paths(listPieces(file))) {
        expect(getPiece(file, path).trim(), `${file} ${path}`).not.toBe("");
      }
    }
  });

  it("round-trips every piece through the function form unchanged", () => {
    // The function receives the passage without its heading, step number or
    // indentation; handing it straight back must reproduce the recipe byte
    // for byte, or a host extending a step would also be reformatting it.
    for (const topic of TOPICS) {
      const whole = getPrompt(topic);
      expect(getPrompt(topic, { pieces: {} }), topic).toBe(whole);
      for (const path of paths(listPieces(topic))) {
        const pieces = at(path, (original) => original);
        expect(getPrompt(topic, { pieces }), `${topic} ${path}`).toBe(whole);
      }
    }
  });

  it("removes any piece cleanly, and nothing around it", () => {
    for (const topic of TOPICS) {
      const size = getPrompt(topic).split("\n").length;
      for (const path of paths(listPieces(topic))) {
        const label = `${topic} ${path}`;
        const text = getPrompt(topic, { pieces: at(path, "") });
        expect(text, label).not.toMatch(/\n\n\n/);
        expect(text.startsWith("\n"), label).toBe(false);
        const own = getPiece(topic, path).split("\n").length;
        // The piece's lines, its heading, and the blanks that set it apart.
        const gone = size - text.split("\n").length;
        expect(gone, label).toBeGreaterThanOrEqual(own);
        expect(gone, label).toBeLessThanOrEqual(own + 3);
      }
    }
  });

  it("gives the same text alone, raw and rendered with `values`", () => {
    for (const file of Object.keys(PIECES)) {
      for (const path of [undefined, ...paths(listPieces(file))]) {
        expect(
          sprintf(getPiece(file, path, true), values),
          `${file} ${path ?? ""}`
        ).toBe(getPiece(file, path));
      }
    }
  });

  it("prints a shared passage alike alone and inside a recipe", () => {
    expect(getPiece("create-sg-rule", "fixtures/caseSources")).toBe(
      getPiece("caseSources").trimEnd()
    );
    expect(getPiece("caseSources", "caseLinters")).toBe(
      getPiece("create-vale-rule", "fixtures/caseSources/caseLinters")
    );
  });

  it("replaces pieces at any depth in one call", () => {
    const text = getPrompt("create-sg-rule", {
      pieces: {
        header: "",
        commandRule: "",
        steps: {
          learnFormat:
            "**Learn the rule format** from the tool schema.\nIt is the one the service checks.",
          gatherCases: (original) =>
            `${original}\n\nThe request carries the cases.`,
          escalate: "",
        },
        fixtures: { caseSources: { caseLinters: "- **Follow the request.**" } },
        readingKinds: "",
      },
    });
    expect(text.startsWith("## You are here\n")).toBe(true);
    expect(text).toContain(
      "1. **Learn the rule format** from the tool schema.\n   It is the one the service checks.\n\n2. **Gather and confirm the pattern**"
    );
    expect(text).toMatch(/\n\n {3}The request carries the cases\.\n\n3\. /);
    expect(text).not.toContain("**On failure, escalate");
    expect(text).toContain(
      "in your report.\n   - **Follow the request.**\n   - **Vary only"
    );
    expect(text).not.toContain("## Reading kinds");
  });

  it("replaces a whole piece with the ones inside it", () => {
    const text = getPrompt("create-vale-rule", {
      pieces: {
        fixtures: { caseSources: "Take every case from the request." },
      },
    });
    expect(text).toContain("\n   Take every case from the request.\n");
    expect(text).not.toContain("**Vary only");
  });

  it("keeps a section's heading when its body is replaced", () => {
    const text = getPrompt("route", {
      pieces: { preconditions: "- The request carries the evidence." },
    });
    expect(text).toContain(
      "## Preconditions\n- The request carries the evidence.\n\n## Steps"
    );
  });

  it("drops a section's heading when its pieces leave nothing", () => {
    const steps = Object.fromEntries(
      Object.keys(listPieces("create-sg-rule").quirks ?? {}).map((name) => [
        name,
        "",
      ])
    );
    // Quirks has prose of its own around its pieces, so its heading stays.
    expect(
      getPrompt("create-sg-rule", { pieces: { quirks: steps } })
    ).toContain("## Quirks");
    const text = "## A\n<!-- slot: x -->\none\n<!-- /slot -->\n\n## B\ntwo";
    expect(
      applyPieces(text, parsePieces(text, "t", sectionSlug), { a: { x: "" } })
    ).toBe("## B\ntwo");
  });

  it("unlinks references to a removed section and keeps the others", () => {
    const text = getPrompt("create-sg-rule", { pieces: { readingKinds: "" } });
    expect(text).not.toContain("(#reading-kinds)");
    expect(text).toContain("See\n   Reading kinds.");
    expect(text).toContain("[Quirks](#quirks)");
  });

  it("refuses a name that is not at that place, naming those that are", () => {
    expect(() => getPrompt("route", { pieces: { learnFormat: "x" } })).toThrow(
      /route has no piece "learnFormat"\. It has: header, commandRule,/
    );
    expect(() =>
      getPrompt("route", { pieces: { steps: { "read-login": "x" } } })
    ).toThrow(/route, inside steps, has no piece "read-login".*readLogin/);
    expect(() => getPiece("caseSources", "caseLinters/x")).toThrow(
      /inside caseLinters, has no piece "x"\. It has: \(none\)/
    );
    expect(() => getPiece("check")).toThrow(
      /no prompt file "check"\. There are: create-sg-rule,.*caseSources/
    );
    expect(() => listPieces("case-sources")).toThrow(/no prompt file/);
  });

  it("prints a host's text verbatim, never as a template", () => {
    const text = getPrompt("route", {
      pieces: { steps: { readLogin: "**Read it.** 100%(X)s given." } },
    });
    expect(text).toContain("2. **Read it.** 100%(X)s given.");
  });

  it("keeps the numbers of the steps around removed ones", () => {
    const text = getPrompt("route", {
      pieces: { steps: { splitRuntime: "", unknownOwner: "" } },
    });
    expect(text).not.toMatch(/^[56]\. /m);
    expect(text).toMatch(/^7\. \*\*Offer the service/m);
  });
});

/**
 * What a passage written for an agent on a developer's machine mentions. A host
 * that renders these recipes in a service has no CLI, no project on disk, no
 * login and no user, so each of these must sit in a piece listed in
 * {@link LOCAL}, which that host replaces or removes.
 */
const LOCAL_ONLY: Record<string, RegExp> = {
  "a CLI command": /<taskless-cli>/,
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
 * The pieces that are about the local machine, each removed here. Pinned as
 * the smallest pieces that hold every local-only mention, so a new mention in
 * any other passage fails, and the fix is a slot around it, not a longer list
 * of sections a service has to do without.
 */
const LOCAL = {
  "create-sg-rule": {
    commandRule: "",
    youAreHere: "",
    preconditions: "",
    oneRuleOneDirectory: "",
    steps: {
      gatherCases: "",
      existingRules: "",
      writeRule: "",
      writeTests: "",
      runChecks: "",
      report: "",
      escalate: "",
    },
    fixtures: { caseSources: { caseLinters: "" } },
    feedbackLoop: { checkManyRules: "" },
    readingKinds: "",
    languages: { languageMistakes: "" },
    quirks: { detectLanguageRow: "", findKind: "", detectLanguageQuirk: "" },
    patternQuirks: { keywordKind: { keywordKindWorkaround: "" } },
    importantNotes: "",
    seeAlso: "",
  },
  "create-vale-rule": {
    commandRule: "",
    youAreHere: "",
    preconditions: "",
    oneRuleOneDirectory: "",
    steps: {
      writeStyle: "",
      writeConfig: "",
      writeTests: "",
      runChecks: "",
      report: "",
    },
    styleFields: { styleFile: "" },
    valeConfig: "",
    configSchema: "",
    fileReach: { missingConverter: "" },
    fixtures: {
      fixturePaths: "",
      fixtureScope: "",
      caseSources: { caseLinters: "" },
    },
    nearMisses: { checkRealFile: "" },
    voiceRules: { corpusPass: "" },
    validateAndVerify: { checkCommands: "", checkManyRules: "" },
    emptyResults: "",
    troubleshooting: { configChecks: "" },
    seeAlso: "",
  },
  route: {
    commandRule: "",
    preconditions: "",
    steps: {
      readRepository: "",
      readLogin: "",
      stateEvidence: "",
      engineReach: "",
      legacyLadder: "",
      destinationTable: "",
      legacyFallback: "",
      splitRuntime: "",
      unknownOwner: "",
      offerService: "",
      nameDestination: "",
    },
    loginState: "",
    detectOutput: "",
    legacyLinters: "",
    engineBoundaries: { trustTier: "" },
    whenTwoDestinationsBothFit: { unclearTie: "" },
    failureFallbackTryVerifyEscalate: "",
    seeAlso: "",
    limitsOnAsking: "",
  },
} satisfies Partial<Record<PromptTopic, Pieces>>;

const HOST_TOPICS = ["create-sg-rule", "create-vale-rule", "route"] as const;

/** Each local-only mention in a text, with the words around it. */
function localMentions(topic: string, text: string): string[] {
  // Joined onto one line, so a phrase is found wherever its lines break.
  let prose = text.replaceAll(/\s+/g, " ");
  for (const phrase of NOT_LOCAL[topic] ?? []) {
    prose = prose.replaceAll(phrase, "");
  }
  return Object.entries(LOCAL_ONLY).flatMap(([label, marker]) => {
    const index = prose.search(marker);
    return index === -1
      ? []
      : [`${label}: …${prose.slice(Math.max(0, index - 60), index + 60)}…`];
  });
}

/** The paths {@link LOCAL} removes. */
function removedPaths(pieces: Pieces, prefix = ""): string[] {
  return Object.entries(pieces).flatMap(([name, value]) =>
    typeof value === "object"
      ? removedPaths(value, `${prefix}${name}/`)
      : [prefix + name]
  );
}

describe("a host can reach every local-only passage", () => {
  it.each(HOST_TOPICS)("%s keeps none outside the pinned pieces", (topic) => {
    const text = getPrompt(topic, { pieces: LOCAL[topic] });
    expect(localMentions(topic, text)).toEqual([]);
    expect(text).not.toMatch(/\n\n\n/);
    for (const section of splitSections(text).sections) {
      const body = section.text.split("\n").slice(1).join("\n").trim();
      expect(body, section.name).not.toBe("");
    }
  });

  it.each(HOST_TOPICS)("%s pins only pieces that need it", (topic) => {
    for (const path of removedPaths(LOCAL[topic])) {
      expect(localMentions(topic, getPiece(topic, path)), path).not.toEqual([]);
    }
  });

  it.each(HOST_TOPICS)("%s refers to no section it removes", (topic) => {
    // Only the pieces inside sections are removed, so the links to a section
    // the host leaves out are still links and not bare labels.
    const inner = Object.fromEntries(
      Object.entries<Pieces[string]>(LOCAL[topic]).filter(
        ([, value]) => typeof value === "object"
      )
    );
    const whole = splitSections(getPrompt(topic, { pieces: inner })).sections;
    const kept = new Set(
      splitSections(getPrompt(topic, { pieces: LOCAL[topic] })).sections.map(
        ({ name }) => name
      )
    );
    const links = whole
      .filter(({ name }) => kept.has(name))
      .flatMap(({ text }) => sectionLinks(text));
    expect(links.filter((name) => !kept.has(name))).toEqual([]);
  });

  it("looks for markers and exempts phrases the recipes really contain", () => {
    // A pattern that matches nothing would pass every test above.
    const all = HOST_TOPICS.map((topic) => getPrompt(topic)).join("\n");
    for (const [label, marker] of Object.entries(LOCAL_ONLY)) {
      expect(all, label).toMatch(marker);
    }
    for (const [topic, phrases] of Object.entries(NOT_LOCAL)) {
      const prose = getPiece(topic).replaceAll(/\s+/g, " ");
      for (const phrase of phrases) expect(prose).toContain(phrase);
    }
  });
});

describe("piece markers", () => {
  const where = "test.md";
  const parse = (text: string) => parsePieces(text, where, sectionSlug);
  const nested =
    "x\n\n<!-- slot: a -->\none\n<!-- slot: b -->\ntwo\n<!-- /slot -->\nthree\n<!-- /slot -->\n\ny";

  it("fills inside a piece or replaces it whole", () => {
    const nodes = parse(nested);
    const apply = (pieces: Pieces) => applyPieces(nested, nodes, pieces);
    expect(pieceMap(nodes)).toEqual({ a: { b: {} } });
    expect(pieceText(nested, nodes, "a", where)).toBe("one\ntwo\nthree");
    expect(pieceText(nested, nodes, "a/b", where)).toBe("two");
    expect(apply({})).toBe("x\n\none\ntwo\nthree\n\ny");
    expect(apply({ a: { b: "" } })).toBe("x\n\none\nthree\n\ny");
    expect(apply({ a: (text) => `[${text}]` })).toBe(
      "x\n\n[one\ntwo\nthree]\n\ny"
    );
    expect(apply({ a: "" })).toBe("x\n\ny");
    expect(() => {
      checkPieces({ b: "" }, nodes, where);
    }).toThrow(/test\.md has no piece "b"\. It has: a\./);
  });

  it("takes one name in two places, but not twice in one", () => {
    const slot = "<!-- slot: a -->\nt\n<!-- /slot -->";
    expect(pieceMap(parse(`## One\n${slot}\n\n## Two\n${slot}`))).toEqual({
      one: { a: {} },
      two: { a: {} },
    });
    expect(() => parse(`${slot}\n${slot}`)).toThrow(
      /test\.md:4: two pieces here are named "a"/
    );
  });

  it("refuses a malformed, unclosed, stray or straddling marker", () => {
    expect(() => parse("<!-- slot: a -->\ntext")).toThrow(
      /slot "a" is never closed/
    );
    expect(() => parse("text\n<!-- /slot -->")).toThrow(
      /test\.md:2: closing slot marker/
    );
    expect(() => parse("<!-- slot: a -->\n## B\n<!-- /slot -->")).toThrow(
      /test\.md:2: slot "a" is still open/
    );
    expect(() => parse("text <!-- slot: a -->")).toThrow(/malformed marker/);
    expect(() => parse("<!-- slot: a-b -->")).toThrow(/malformed marker/);
  });

  it("ignores markers inside a fenced block", () => {
    const text = "```\n<!-- slot: a -->\n<!-- include: b -->\n```";
    expect(parse(text)).toEqual([]);
    expect(expandIncludes(text, new Map(), where)).toBe(text);
  });

  it("puts a shared file where it is included, at the marker's depth", () => {
    const shared = new Map([["passage", "one\n\ntwo\n"]]);
    expect(
      expandIncludes("1. x\n\n   <!-- include: passage -->", shared, where)
    ).toBe(
      "1. x\n\n   <!-- slot: passage -->\n   one\n\n   two\n   <!-- /slot -->"
    );
    expect(() =>
      expandIncludes("a\n<!-- include: nope -->", shared, where)
    ).toThrow(/test\.md:2: no shared file "nope"\. There are: passage\./);
  });
});

describe("the built prompts entry", () => {
  it("exports the piece API", async () => {
    const url = pathToFileURL(resolve(builtDirectory(), "prompts.js")).href;
    const built = (await import(/* @vite-ignore */ url)) as {
      getPiece: typeof getPiece;
      listPieces: typeof listPieces;
      values: typeof values;
    };
    expect(built.listPieces("route")).toEqual(PIECES.route);
    expect(built.getPiece("caseSources")).toBe(getPiece("caseSources"));
    expect(Object.keys(built.values)).toEqual(Object.keys(values));
  });
});
