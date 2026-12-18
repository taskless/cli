import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";
import { parse as yamlParse } from "yaml";

import { findValeBinary } from "../src/rules/vale/binary";
import { findValeGrammars } from "../src/rules/vale/grammars";
import { valeEnvironment } from "../src/rules/vale/run";
import { VALE_VERSION } from "../src/rules/capabilities";
import {
  VALE_CHECK_TYPES,
  VALE_PERMISSIVE_CHECKS,
  validateValeRule,
} from "../src/schemas/vale-rule";
import {
  REACH_PROBE,
  VALE_CORPUS,
  type ValeCorpusEntry,
  type ValeVerdict,
} from "./vale-corpus";

/**
 * The differential that makes `src/schemas/vale-rule.ts` true.
 *
 * The schema is a hand transcription of a vendored binary's accepted values,
 * because Vale publishes no JSON Schema and its machine-readable field
 * knowledge is behind a paid hosted MCP. A transcription is worth exactly what
 * holds it to the thing transcribed, and that is this file: for every row of
 * `vale-corpus.ts`, run the rule through the binary and through the schema and
 * assert the two agree.
 *
 * Both directions of disagreement fail, and they are reported separately
 * because they mean different things:
 *
 * - **Schema too lax** — a rule the binary will not honor validates clean. That
 *   is the gap this change exists to close.
 * - **Schema too strict** — a rule the binary accepts is rejected. Worse: it
 *   blocks work that would have functioned.
 *
 * Like `vale-vendor-contract.test.ts`, this invokes the vendored binary
 * directly rather than through `runVale`. A test that went through the wrapper
 * would be asserting our interpretation of Vale, which is the thing under test
 * everywhere else.
 */

const binary = findValeBinary().path;
const withVale = binary === undefined ? describe.skip : describe;
const grammars = findValeGrammars();

/** Where the corpus rule id lands, and therefore what `validate` would call it. */
const RULE_ID = "corpus";

/**
 * Run one corpus rule over its control, in a config isolated from everything
 * else, and read back a three-way verdict.
 *
 * **This is the third copy of the isolating-config recipe**, alongside
 * `probe()` in `scripts/generate-vale-schema.ts` and `buildIsolatingConfig` in
 * `src/rules/vale/verify.ts`, whose docstrings cross-reference each other. All
 * three agree on `MinAlertLevel = suggestion`, no `BasedOnStyles` line, and
 * exactly one assignment of the enabled key in exactly one matcher. This copy
 * differs from `buildIsolatingConfig` the same way `probe()` does: it owns its
 * whole temp directory, so it has no absolute `StylesPath` to hand over, and
 * differs from `probe()` only in naming the style after {@link RULE_ID}, so
 * that a failure prints the id `validate` would use.
 *
 * It stays separate because it answers a different question: `probe()` returns
 * a probe outcome the generator interprets as evidence about a *key*,
 * while this returns the accepted/ignored/rejected verdict the differential
 * compares against the schema. A future requirement discovered against any of
 * the three recipes (another key Vale needs to isolate a rule) belongs in all
 * three.
 */
function runOne(rule: string, control: string, extension: string): ValeVerdict {
  const cwd = mkdtempSync(join(tmpdir(), "vale-corpus-"));
  try {
    mkdirSync(join(cwd, "styles", RULE_ID), { recursive: true });
    writeFileSync(join(cwd, "styles", RULE_ID, `${RULE_ID}.yml`), rule);
    writeFileSync(
      join(cwd, ".vale.ini"),
      // No `BasedOnStyles` line. Measured on 3.21.0 and 3.22.0: no bundled
      // style fires without one, so a control cannot be read as the rule
      // under test firing. `probe()` in the generator has the measurement.
      `StylesPath = styles\nMinAlertLevel = suggestion\n\n[*]\n${RULE_ID}.${RULE_ID} = YES\n`
    );
    writeFileSync(join(cwd, `doc.${extension}`), control);

    const result = spawnSync(
      binary as string,
      [
        "--config",
        ".vale.ini",
        "--output=JSON",
        "--no-exit",
        "--",
        `doc.${extension}`,
      ],
      // The pinned grammars, as `check` names them. Without them Vale reads
      // source comments by their delimiters, and `comment.doc` never fires.
      { cwd, encoding: "utf8", env: valeEnvironment(grammars.path) }
    );

    // `--no-exit` suppresses the exit code Vale returns merely for *finding*
    // something. A non-zero status therefore means the config itself failed —
    // `E201`, an unknown `extends`, a bad `level`. That is `rejected`.
    if (result.status !== 0) return "rejected";

    const payload: unknown = JSON.parse(result.stdout || "{}");
    // The error shape is an array; the finding shape is a map of file to
    // findings. A parsed array here means Vale reported a problem while still
    // exiting zero, which is still a rejection.
    if (Array.isArray(payload)) return "rejected";

    const findings = Object.values(payload as Record<string, unknown[]>).flat();
    return findings.length > 0 ? "accepted" : "ignored";
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

interface Measured {
  entry: ValeCorpusEntry;
  /** What the binary did with the rule under test. */
  binary: ValeVerdict;
  /** Whether the reach probe fired on the control at all. */
  reach: ValeVerdict;
  /** Whether the known-valid variant fired, for `ignored` rows. */
  proof?: ValeVerdict;
}

const measured: Measured[] = [];

withVale("Vale schema contract", () => {
  beforeAll(() => {
    // Without the grammars every source row measures the delimiter fallback,
    // and `comment.doc` would read as a Vale regression rather than as a
    // missing dependency. Say which it is.
    if (grammars.path === undefined) {
      throw new Error(
        `no pinned Vale grammars (tried ${grammars.tried.join(", ")}), so ` +
          "source scopes would be measured on a path `check` never takes. " +
          "Run `pnpm install` in packages/cli and retry."
      );
    }
    for (const entry of VALE_CORPUS) {
      const extension = entry.ext ?? "md";
      measured.push({
        entry,
        binary: runOne(entry.rule, entry.control, extension),
        reach: runOne(REACH_PROBE, entry.control, extension),
        ...(entry.proof === undefined
          ? {}
          : { proof: runOne(entry.proof, entry.control, extension) }),
      });
    }
  }, 120_000);

  describe("the corpus is not vacuous", () => {
    it("has a row for every check type the schema enumerates", () => {
      // A check type with no row is a value the schema asserts and nothing
      // measured. This is also the version-bump tripwire: a Vale release that
      // renames or drops a check type fails here, naming it.
      const covered = new Set(
        VALE_CORPUS.flatMap((entry) => {
          const match = /^extends: (\w+)$/.exec(entry.construct);
          return match === null ? [] : [match[1]];
        })
      );
      for (const check of VALE_CHECK_TYPES) {
        expect(covered, `no corpus row extends ${check}`).toContain(check);
      }
    });

    it("reaches every control document", () => {
      // The guard against a row that passes because Vale never linted the
      // fixture at all — wrong extension, unparseable format, unmatched glob.
      // Without it, `ignored` cannot be told apart from "not linted", and an
      // entry asserts nothing while looking green.
      for (const { entry, reach } of measured) {
        expect(
          reach,
          `${entry.name}: the reach probe did not fire on this control, so ` +
            `its verdict says nothing about ${entry.construct}`
        ).toBe("accepted");
      }
    });

    it("attributes every `ignored` verdict to its construct", () => {
      // A control with no table would make `scope: table.cell` read `ignored`
      // for a perfectly valid scope. The proof is the same rule with the
      // construct replaced by a known-valid one: if it fires and the entry does
      // not, the difference is the construct.
      for (const { entry, proof } of measured) {
        if (entry.expected !== "ignored") continue;
        expect(
          entry.proof,
          `${entry.name}: an \`ignored\` row needs a proof rule`
        ).toBeDefined();
        expect(
          entry.proof,
          `${entry.name}: the proof must differ from the rule under test`
        ).not.toBe(entry.rule);
        expect(
          proof,
          `${entry.name}: the known-valid variant did not fire either, so ` +
            `"did not fire" is not attributable to ${entry.construct}`
        ).toBe("accepted");
      }
    });

    it("has a unique name per row", () => {
      const names = VALE_CORPUS.map((entry) => entry.name);
      expect(new Set(names).size, "duplicate corpus row name").toBe(
        names.length
      );
    });
  });

  describe("the binary still does what the corpus recorded", () => {
    it("agrees with every recorded verdict", () => {
      // Vale 3.18.0 is pinned. When VALE_VERSION is raised and a construct's
      // treatment changed, this is where it surfaces — naming the construct
      // rather than leaving the schema quietly wrong.
      const drift = measured
        .filter(({ entry, binary: verdict }) => verdict !== entry.expected)
        .map(
          ({ entry, binary: verdict }) =>
            `${entry.name} (${entry.construct}): recorded ${entry.expected}, ` +
            `Vale ${VALE_VERSION} says ${verdict}`
        );
      expect(drift, drift.join("\n")).toEqual([]);
    });
  });

  describe("the schema agrees with the binary", () => {
    it("is not too lax: every rule the binary will not honor is rejected", () => {
      const tooLax = measured
        .filter(({ entry, binary: verdict }) => {
          if (entry.divergence !== undefined) return false;
          return (
            verdict !== "accepted" &&
            validateValeRule(RULE_ID, parse(entry)).valid
          );
        })
        .map(
          ({ entry, binary: verdict }) =>
            `${entry.name}: Vale ${verdict} ${entry.construct}, schema accepted it`
        );
      expect(tooLax, tooLax.join("\n")).toEqual([]);
    });

    it("is not too strict: every rule the binary honors is accepted", () => {
      // The worse direction. A schema that rejects a working rule blocks work
      // that would have functioned, which is a bigger cost than the gap it was
      // added to close.
      const tooStrict = measured
        .filter(({ entry, binary: verdict }) => {
          if (entry.divergence !== undefined) return false;
          return (
            verdict === "accepted" &&
            !validateValeRule(RULE_ID, parse(entry)).valid
          );
        })
        .map(({ entry }) => {
          const { errors } = validateValeRule(RULE_ID, parse(entry));
          return `${entry.name}: Vale honors ${entry.construct}, schema said: ${errors.join("; ")}`;
        });
      expect(tooStrict, tooStrict.join("\n")).toEqual([]);
    });

    it("diverges only where a row says so, and says why", () => {
      // The carve-outs are countable rather than silent. A row claiming a
      // divergence that no longer exists fails here too.
      for (const { entry, binary: verdict } of measured) {
        if (entry.divergence === undefined) continue;
        const schemaAccepts = validateValeRule(RULE_ID, parse(entry)).valid;
        expect(
          schemaAccepts,
          `${entry.name} claims a divergence but agrees with Vale`
        ).not.toBe(verdict === "accepted");
        expect(entry.divergence.length).toBeGreaterThan(40);
      }
    });
  });

  describe("errors an author can act on", () => {
    it("points a rule's tests: cases at the tests/ fixture cases", () => {
      // Every check takes the key, so the refusal cannot live in one field
      // table: a permissive check would let it through.
      for (const check of ["existence", "spelling"]) {
        const { valid, errors } = validateValeRule(
          "demo",
          parseYaml(
            `extends: ${check}\nmessage: "x"\nlevel: warning\ntokens: [a]\ntests:\n  - name: a\n    input: x\n    want: ""\n`
          )
        );
        expect(valid, check).toBe(false);
        expect(errors.join("\n")).toContain("tests/fail");
      }
    });

    it("names the field and the accepted values for an unknown extends", () => {
      const { errors } = validateValeRule(
        "demo",
        parseYaml('extends: nonsense\nmessage: "x"\n')
      );
      expect(errors.join("\n")).toContain("extends");
      for (const check of VALE_CHECK_TYPES) {
        expect(errors.join("\n")).toContain(check);
      }
    });

    it("names the field and the accepted operands for an unknown scope", () => {
      const { errors } = validateValeRule(
        "demo",
        parseYaml(
          'extends: existence\nmessage: "x"\nscope: fenced\ntokens: [a]\n'
        )
      );
      expect(errors.join("\n")).toContain("scope");
      expect(errors.join("\n")).toContain("fenced");
      expect(errors.join("\n")).toContain("heading.h1");
    });

    it("names the check when a field belongs to another one", () => {
      const { errors } = validateValeRule(
        "demo",
        parseYaml(
          'extends: occurrence\nmessage: "x"\ntoken: a\nmax: 1\ntokens: [a]\n'
        )
      );
      expect(errors.join("\n")).toContain("tokens");
      expect(errors.join("\n")).toContain("occurrence");
      expect(errors.join("\n")).toContain("E201");
    });
  });
});

describe("a missing required field says what to write", () => {
  it("names the field, and the spelling when only the case is wrong", () => {
    const missing = validateValeRule(
      "demo",
      parseYaml('extends: existence\nmessage: "x"\n')
    );
    expect(missing.errors.join("\n")).toContain("needs 'tokens' or 'raw'");

    const capitalised = validateValeRule(
      "demo",
      parseYaml('extends: substitution\nmessage: "x"\nSwap:\n  a: b\n')
    );
    expect(capitalised.errors.join("\n")).toContain("Rename it to 'swap'");
  });

  it("points a raw-side scope at the chain it needs", () => {
    const { errors } = validateValeRule(
      "demo",
      parseYaml('extends: existence\nmessage: "x"\nscope: ~url\ntokens: [a]\n')
    );
    expect(errors.join("\n")).toContain('Write "raw & ~url"');
  });
});

/**
 * The exemption, stated as a test rather than only as a comment.
 *
 * `consistency` and `spelling` are the two checks Vale loads without a strict
 * field decode, so a foreign key on either is ignored instead of raising
 * `E201`. The schema follows the binary and leaves those two loose. That is a
 * deliberate hole in the `E201` net, and a hole is worth a test: without one,
 * a later pass could add a field table for either check, tighten it to match
 * the docs, and turn "Vale ignores this" into a rule the schema rejects and
 * Vale runs. This needs no binary; it asks what the schema does.
 */
describe("the permissive checks stay permissive", () => {
  it("accepts a foreign field on every permissive check", () => {
    for (const check of VALE_PERMISSIVE_CHECKS) {
      const { valid, errors } = validateValeRule(
        "demo",
        parseYaml(unknownField(check))
      );
      expect(
        valid,
        `${check} rejected a foreign field: ${errors.join("; ")}`
      ).toBe(true);
    }
  });

  it("rejects a foreign field on every other check", () => {
    const permissive = new Set<string>(VALE_PERMISSIVE_CHECKS);
    for (const check of VALE_CHECK_TYPES) {
      if (permissive.has(check)) continue;
      const { errors } = validateValeRule(
        "demo",
        parseYaml(unknownField(check))
      );
      expect(errors.join("\n"), `${check} accepted a foreign field`).toContain(
        "'bananafield' is not a field"
      );
    }
  });
});

/**
 * What the schema says without failing the rule.
 *
 * The corpus has three verdicts and none of them is "accepted, with a note",
 * so an advisory cannot be a row there; it is pinned here instead, beside the
 * other tests that ask the schema rather than the binary. The behaviour the
 * advisory describes is measured in `vale-vendor-contract.test.ts`
 * ("existence `raw` entries join into one pattern"); this asks only that the
 * schema says so, and only when it applies.
 */
describe("advisories are said, not refused", () => {
  const RAW_TWO =
    'extends: existence\nmessage: "x"\nlevel: warning\nraw:\n  - "\\\\bstops being\\\\b"\n  - "\\\\band becomes\\\\b"\n';

  it("warns on a raw list with more than one entry, and still accepts the rule", () => {
    const { valid, errors, advisories } = validateValeRule(
      "no-twist",
      parseYaml(RAW_TWO)
    );
    expect(valid).toBe(true);
    expect(errors).toEqual([]);
    expect(advisories).toEqual([
      "no-twist: raw has 2 entries; Vale joins them into one pattern with no separator, so the second never matches on its own. Write one entry with (a|b) unless the join is intended.",
    ]);
  });

  it("counts the entries it saw", () => {
    const { advisories } = validateValeRule(
      "demo",
      parseYaml('extends: existence\nmessage: "x"\nraw:\n  - a\n  - b\n  - c\n')
    );
    expect(advisories[0]).toContain("raw has 3 entries");
  });

  it("is silent on a one-entry raw list", () => {
    const { advisories } = validateValeRule(
      "demo",
      parseYaml(
        'extends: existence\nmessage: "x"\nraw:\n  - "(\\\\bstops being\\\\b|\\\\band becomes\\\\b)"\n'
      )
    );
    expect(advisories).toEqual([]);
  });

  it("is silent on a tokens list, which Vale does alternate", () => {
    const { advisories } = validateValeRule(
      "demo",
      parseYaml('extends: existence\nmessage: "x"\ntokens:\n  - a\n  - b\n')
    );
    expect(advisories).toEqual([]);
  });

  it("reads the key case-insensitively, as Vale decodes it", () => {
    const { advisories } = validateValeRule(
      "demo",
      parseYaml(
        'extends: existence\nmessage: "x"\ntokens: [c]\nRaw:\n  - a\n  - b\n'
      )
    );
    expect(advisories).toHaveLength(1);
  });

  it("still speaks beside a rejection of another field", () => {
    // An advisory about `raw` is no less true because `scope` is wrong, and an
    // author fixing the one should hear about the other in the same pass.
    const { valid, advisories } = validateValeRule(
      "demo",
      parseYaml(
        'extends: existence\nmessage: "x"\nscope: fenced\nraw:\n  - a\n  - b\n'
      )
    );
    expect(valid).toBe(false);
    expect(advisories).toHaveLength(1);
  });

  it("carries an empty list, never an absent one, when there is nothing to say", () => {
    const { advisories } = validateValeRule(
      "demo",
      parseYaml('extends: existence\nmessage: "x"\ntokens: [a]\n')
    );
    expect(advisories).toEqual([]);
  });
});

/**
 * The `swap` backreference rejection, both directions.
 *
 * The first hard error this layer raises for a pattern-quality problem Vale
 * itself accepts, which makes the detector's precision load-bearing: there is
 * no suppression mechanism anywhere in the CLI, so a false positive leaves an
 * author with nothing to reach for. Every accepted case below was measured
 * firing against the vendored binary, and the behaviour the rejection describes
 * is pinned in `vale-vendor-contract.test.ts` ("a backreference is silently
 * inert in a `swap` key"); this asks only that the schema says so, and only
 * where it applies.
 */
const swapRule = (key: string): string =>
  `extends: substitution\nmessage: "x %s"\nlevel: error\nswap:\n  '${key}': X\n`;

const swapVerdict = (key: string) =>
  validateValeRule("demo", parseYaml(swapRule(key)));

describe("a backreference in a swap key is rejected", () => {
  // Every one of these was measured silent against Vale: the rule loads, Vale
  // writes nothing to stderr, and no document ever produces a finding.
  const inert = [
    // The capturing form. `convertCaptureGroups` rewrites `(\w+)` to
    // `(?:\w+)`, so `\1` lands on Vale's own wrapper group.
    String.raw`(\w+) \1`,
    String.raw`(the) \1`,
    // The two forms with no capture group at all, where Vale's rewrite is
    // skipped and `\1` is the wrapper directly. Variant B of the detector --
    // "flag a backreference only when the key has a group to convert" -- would
    // have missed both, which is why the detector does not look for the group.
    String.raw`the \1`,
    String.raw`(?:\w+) \1`,
  ];

  for (const key of inert) {
    it(`rejects ${key}`, () => {
      const { valid, errors } = swapVerdict(key);
      expect(valid).toBe(false);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(JSON.stringify(key));
      // The message has to carry its own justification, because unlike every
      // other rejection in this layer it cannot point at a broken run.
      expect(errors[0]).toContain("never match");
      expect(errors[0]).toContain("existence");
    });
  }

  // Each of these was measured FIRING against the binary, so rejecting one
  // would block a rule that works.
  const accepted = [
    // Inside a character class `\1` is an octal escape, not a backreference.
    // `[\1a]bc` was measured matching `abc`.
    String.raw`[\1a]bc`,
    // An escaped backslash, then a literal `1`. Measured matching `a\1b`.
    String.raw`a\\1b`,
    // Escaped parentheses: literal text, no group and no reference. Measured
    // matching `q(1)z`.
    String.raw`q\(1\)z`,
    // A non-capturing group and no backreference at all. Measured matching
    // `ox-like`.
    String.raw`(?:bull|ox)-like`,
    // The plain case, for contrast.
    "utilize",
  ];

  for (const key of accepted) {
    it(`accepts ${key}`, () => {
      const { valid, errors } = swapVerdict(key);
      expect(errors).toEqual([]);
      expect(valid).toBe(true);
    });
  }

  it("names every offending key when a rule has more than one", () => {
    const { valid, errors } = validateValeRule(
      "demo",
      parseYaml(
        'extends: substitution\nmessage: "x %s"\nlevel: error\nswap:\n' +
          "  '(\\w+) \\1': X\n  'the \\2': Y\n  utilize: use\n"
      )
    );
    expect(valid).toBe(false);
    expect(errors).toHaveLength(2);
  });

  it("leaves a swap on another check to the field table", () => {
    // `swap` is `substitution`'s field alone, so the union rejects it on
    // `existence` first and this check never adds a second sentence about a
    // key that was never going to be read.
    const { valid, errors } = validateValeRule(
      "demo",
      parseYaml(
        'extends: existence\nmessage: "x"\nlevel: error\ntokens: [a]\nswap:\n' +
          "  '(\\w+) \\1': X\n"
      )
    );
    expect(valid).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("not a field of the existence check");
  });

  it("is silent on a swap map under a permissive check", () => {
    // `consistency` decodes loosely, so a `swap` map on it reaches this check
    // rather than being stopped by the field table. Vale ignores the field
    // there, and the alternation this rejection describes is not built, so
    // there is nothing true to say -- and saying it anyway would reject a
    // rule the binary runs.
    const { valid, errors } = validateValeRule(
      "demo",
      parseYaml(
        'extends: consistency\nmessage: "x"\nlevel: error\neither: {a: b}\nswap:\n' +
          "  '(\\w+) \\1': X\n"
      )
    );
    expect(errors).toEqual([]);
    expect(valid).toBe(true);
  });

  it("reads the key case-insensitively, as Vale decodes it", () => {
    const { valid, errors } = validateValeRule(
      "demo",
      parseYaml(
        'extends: substitution\nmessage: "x %s"\nlevel: error\nSwap:\n' +
          "  '(\\w+) \\1': X\n"
      )
    );
    expect(valid).toBe(false);
    expect(errors).toHaveLength(1);
  });

  it("says that `$1` in the swap VALUE is a different thing and works", () => {
    // Measured: `colour(s?)` -> `color$1` offers `colors` on `colours`. Vale
    // re-applies the ORIGINAL, unconverted key to the observed text to expand
    // `$1` (`subMsg` in `internal/check/substitution.go`), which is why the
    // value is untouched by the rewrite that breaks the key.
    const { valid, errors } = validateValeRule(
      "demo",
      parseYaml(
        'extends: substitution\nmessage: "x %s"\nlevel: error\nswap:\n' +
          "  'colour(s?)': 'color$1'\n"
      )
    );
    expect(errors).toEqual([]);
    expect(valid).toBe(true);
  });
});

// --- Helpers -----------------------------------------------------------------

/**
 * The corpus stores rules as YAML text, because that is what Vale reads and
 * what an author writes. The schema takes the parsed value, exactly as
 * `validateOneRule` hands it over.
 */
function parseYaml(source: string): unknown {
  return yamlParse(source) as unknown;
}

function parse(entry: ValeCorpusEntry): unknown {
  return parseYaml(entry.rule);
}

/** A minimal rule of `check` carrying one field that belongs to no check. */
/** What each check cannot load without, so that only the probed key is wrong. */
const REQUIRED: Readonly<Record<string, string>> = {
  capitalization: "match: $title\n",
  conditional: "first: a\nsecond: b\n",
  consistency: "either:\n  a: b\n",
  existence: "tokens: [a]\n",
  metric: 'formula: words\ncondition: "> 1"\n',
  occurrence: "token: a\nmax: 1\n",
  readability: "metrics: [Gunning Fog]\ngrade: 1\n",
  repetition: "tokens: [a]\n",
  script: "script: 'matches := []'\n",
  sequence: "tokens:\n  - pattern: a\n",
  substitution: "swap:\n  a: b\n",
};

function unknownField(check: string): string {
  return `extends: ${check}\nmessage: "x"\n${REQUIRED[check] ?? ""}bananafield: true\n`;
}
