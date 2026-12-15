/**
 * The structural schema for a Vale style file, pinned to {@link VALE_VERSION}.
 *
 * Vale publishes no JSON Schema. Its repository has no `schemas/` directory,
 * and the machine-readable field knowledge exists only behind the hosted MCP
 * server at `api.vale.sh/mcp`, which is a paid product and unavailable to
 * `validate`. So unlike `ast-grep-rule.ts` — which runs `z.fromJSONSchema()` over
 * an upstream artifact fetched per tag — there is nothing here to fetch.
 *
 * There is, however, a binary that answers questions. Every vocabulary this
 * module enumerates is **derived** from it by `scripts/generate-vale-schema.ts`
 * and lives in `../generated/vale-vocabulary.ts`: check types and levels read
 * out of the error Vale raises when it enumerates its own accepted set, field
 * tables probed key by key, scope operands measured firing on a fixture. This
 * file is the validation layer over that vocabulary, not a second copy of it.
 *
 * The distinction matters because it changes what a Vale bump costs. A
 * transcription drifts silently and is re-authored by hand; a derivation is
 * re-run, and where the answer moved, the artifact's diff says so. What holds
 * both to the binary is unchanged: `test/vale-corpus.ts` is a table of minimal
 * rules, each with a document it must flag, run through the vendored binary and
 * through this module, asserting the two agree.
 *
 * Two directions of error, and they are not symmetric:
 *
 * - **Too lax** — a rule the binary will not honor validates clean. That is the
 *   gap this module exists to close.
 * - **Too strict** — a rule the binary accepts is rejected. That is worse: it
 *   blocks work that would have functioned. Where a measurement is ambiguous,
 *   accept.
 *
 * That asymmetry is also the honest limit of the generator. Field tables and
 * scope operands are established by *membership*: Vale's `E201` names the key
 * you got wrong and never the ones you could have used, and an unknown scope
 * raises nothing at all. So both are verified rather than discovered, and a
 * real field nobody proposed is absent — the too-strict direction. The
 * generator's candidate list is seeded accordingly, and its provenance is
 * documented there.
 *
 * ## Shape
 *
 * Three stages, in the order the binary itself works:
 *
 * 1. **The header.** Vale reads `extends`, `message` and `level` literally,
 *    before it decodes anything else, and gives up if they are wrong. `scope`
 *    rides along because it is common to all twelve checks and is a grammar
 *    rather than a value. It is also, measured, read literally itself, which is
 *    why the set of literally-read keys is derived rather than assumed to be
 *    the header three.
 * 2. **The fields the check cannot load without**, looked up literally as well.
 * 3. **The check's own fields**, as a `z.discriminatedUnion` on `extends`.
 *    That is Vale's `E201` class expressed as schema shape: a strict object per
 *    check type, so a field belonging to another one is rejected by the union
 *    rather than by hand-written branching.
 *
 * Each stage runs only if the one before it passed, which reproduces the binary: an
 * `extends` it does not recognize is reported on its own, because with no check
 * type there is no field table to check anything against.
 */

import { z } from "zod";

import {
  VALE_CHECK_FIELDS,
  VALE_CHECK_TYPES,
  VALE_COMMON_FIELDS,
  VALE_HEADER_FIELDS,
  VALE_LEVELS,
  VALE_LITERAL_KEYS,
  VALE_PERMISSIVE_CHECKS,
  VALE_RAW_SCOPE_OPERANDS,
  VALE_REQUIRED_FIELDS,
  VALE_SCOPE_OPERANDS as DERIVED_SCOPE_OPERANDS,
  VALE_SCOPE_PREFIXES,
  VALE_VOCABULARY_VERSION,
} from "../generated/vale-vocabulary";
import { VALE_VERSION } from "../rules/capabilities";
import { schemaLayer, type SchemaLayerResult } from "./layer";

export {
  VALE_CHECK_TYPES,
  VALE_LEVELS,
  VALE_PERMISSIVE_CHECKS,
} from "../generated/vale-vocabulary";

/**
 * The Vale release both the vocabulary and the vendored binary refer to.
 *
 * Regenerating the artifact and bumping {@link VALE_VERSION} are two separate
 * edits and nothing sequences them. If they ever disagree, every enum in this
 * module is a measurement of some *other* Vale — which is precisely the drift
 * deriving the vocabulary was meant to end.
 *
 * The conditional type is what settles it. Both sides are string literal types,
 * so the compiler can decide the question: on a mismatch the alias resolves to
 * `never`, the assignment below is rejected, and the build fails naming this
 * line. A runtime `if` would have thrown instead — later, on whichever command
 * happened to load the schema first, in front of a user rather than an author.
 *
 * Every message in this module interpolates this rather than
 * {@link VALE_VERSION}, so the assertion cannot be quietly orphaned.
 */
type PinnedValeVersion =
  typeof VALE_VOCABULARY_VERSION extends typeof VALE_VERSION
    ? typeof VALE_VERSION
    : never;

const PINNED_VALE_VERSION: PinnedValeVersion = VALE_VERSION;

/**
 * The name of one of Vale's twelve check types.
 *
 * The set itself is derived: an unknown `extends` is not silently ignored, so
 * the binary fails the file and enumerates its own accepted values, and the
 * generator reads them back out. That is what settles the eleven-versus-twelve
 * question the docs and Vale's own MCP guide disagree on — the docs' eleven
 * folds `readability` into `metric`, and the binary treats them as separate
 * checks whose fields are disjoint.
 */
export type ValeCheckType = (typeof VALE_CHECK_TYPES)[number];

/**
 * The keys Vale reads literally, before the case-insensitive field decode.
 *
 * Measured, and wider than it looks. `ignoreCase:` is read exactly as its
 * lowercase spelling, but `EXTENDS:` fails with "Missing the
 * required 'extends' key" and `Message:` with the same for `message`.
 * `LEVEL: warning` is stranger still: it reaches the field decode as `level`,
 * which the header reader has already removed, so it comes back as
 * `E201 has invalid keys: 'level'`. `Scope:` and `Name:` behave the same way.
 *
 * That last pair is why this is a derived set rather than the three header
 * keys typed out here. `scope` and `name` are ordinary members of every
 * check's field table, so they look like body fields, and lowercasing them
 * would have made `Scope: fenced` validate clean against a rule Vale refuses
 * to load. For `scope` it is worse than an equality of outcomes: the grammar
 * in {@link scopeMessages} is the only thing that ever inspects that value, and
 * a canonicalised `Scope` reaches the last stage as a plain `z.unknown()` field.
 *
 * {@link canonicalKeys} reproduces the split, which is why these are named as
 * a set.
 */
const LITERAL_KEYS = new Set<string>(VALE_LITERAL_KEYS);

/**
 * The three keys stage 1 gives real types to.
 *
 * A subset of {@link LITERAL_KEYS}, and a different statement: these are the
 * keys Vale needs before it can decode a check at all, so the schema types them
 * rather than leaving them `unknown`. Generated alongside the rest of the
 * vocabulary so this file and the generator read one copy of the fact.
 */
const TYPED_HEADER_KEYS = new Set<string>(VALE_HEADER_FIELDS);

// --- The scope grammar -------------------------------------------------------

/**
 * The `scope` operands the binary was measured honoring.
 *
 * Each was derived by authoring a rule with that scope over a fixture carrying
 * its construct and confirming the finding appeared, with an independent reach
 * probe proving the fixture was linted at all. An operand that never fired is
 * not here, whatever the documentation says about it.
 *
 * This is the highest-value list in the module, because `scope` is the one
 * field nothing downstream ever validates. An unrecognized `extends` fails the
 * run loudly; an unrecognized field raises `E201`. An unrecognized **scope**
 * loads, runs, and matches nothing — no error, anywhere, ever. It is also the
 * list with no oracle: `extends` and `level` enumerate themselves, and this
 * one has to be proposed and then measured, which is why the generator emits
 * `vale-vocabulary-report.md` alongside it. One entry there is worth knowing:
 * `frontmatter` / `frontmatter.<key>` fire while being documented nowhere.
 */
const SCOPE_OPERANDS = new Set<string>(DERIVED_SCOPE_OPERANDS);

/**
 * Scope families whose tail is author-supplied and cannot be enumerated.
 *
 * `frontmatter.title` names a key in the document's own front matter;
 * `text.class.callout` names an HTML class. Both were measured firing, and
 * neither has a closed set — rejecting an unfamiliar tail would be the
 * "too strict" failure against a value the binary honors.
 */
const SCOPE_PREFIXES: readonly string[] = VALE_SCOPE_PREFIXES;

/**
 * The one family whose tail is bracketed rather than dotted.
 *
 * `doc(<selector>)` (Vale 3.21.0) names document elements by CSS selector.
 * The generator records it as a prefix like the dotted families, because
 * that is the shape its measurement takes, but the grammar around it differs
 * in two ways this module has to know about: the term ends in `)`, and the
 * selector between may itself contain `&`, `.` and `~`, which are the
 * selector's own and not this grammar's. Both are Vale's rules, from
 * `internal/check/scope.go` — `docSelection` and `splitOutside`.
 *
 * What is between the parens is NOT checked here. Vale compiles every
 * selector at load and reports a bad one as `E201 invalid selector in
 * 'doc(...)'`, so an author hears about it from `verify`, the same way a
 * malformed regex in `tokens` is reported. Parsing CSS here would buy a
 * dependency to duplicate a check the binary already makes loudly.
 */
const DOC_PREFIX = "doc(";

/**
 * What a block as written holds, readable only as `raw & <operand>`.
 *
 * New in Vale 3.30.0. Without `raw` in the same chain each of these matches
 * nothing, silently, which is why they are not in {@link SCOPE_OPERANDS}.
 */
const RAW_SCOPE_OPERANDS = new Set<string>(VALE_RAW_SCOPE_OPERANDS);

const scopeBase = (operand: string): string => operand.split(".", 1)[0] ?? "";

/**
 * Raw-side families Vale reads but cannot leave out.
 *
 * Measured on 3.31.0: `raw & ~url` is the block without its addresses, while
 * `raw & ~delimiter`, `raw & ~footnote` and `raw & ~frontmatter` match nothing
 * at all. Upstream's `narrowsRaw` (`internal/check/scope.go`) is why: negated,
 * only an inline element or one of its `rawInlineScopes` narrows `raw`.
 */
const NOT_EXCLUDABLE_FROM_RAW: ReadonlySet<string> = new Set([
  "delimiter",
  "footnote",
  "frontmatter",
]);

/** The families that narrow `raw` to a page's blocks, or to what they hold. */
const RAW_NARROWING_BASES: ReadonlySet<string> = new Set([
  ...VALE_RAW_SCOPE_OPERANDS.map((operand) => scopeBase(operand)),
  "code",
  "comment",
  "frontmatter",
]);

/**
 * Operands, for the message `validate` shows an author.
 *
 * The open families are spelled with a placeholder tail rather than omitted:
 * an author told only that `frontmatter.title` is wrong, with no mention of
 * `frontmatter.<name>` in the accepted set, learns the wrong lesson.
 */
export const VALE_SCOPE_OPERANDS: readonly string[] = [
  ...SCOPE_OPERANDS,
  ...SCOPE_PREFIXES.map((prefix) =>
    prefix === DOC_PREFIX ? `${prefix}<selector>)` : `${prefix}<name>`
  ),
].toSorted();

function isScopeOperand(operand: string): boolean {
  if (SCOPE_OPERANDS.has(operand)) return true;
  return SCOPE_PREFIXES.some((prefix) => {
    if (!operand.startsWith(prefix)) return false;
    if (prefix === DOC_PREFIX) {
      // `doc()` is rejected by Vale at load ("expected selector, found EOF")
      // and `doc(h1` is read as a dotted operand Vale does not have. Neither
      // is a scope, so neither is accepted.
      return (
        operand.endsWith(")") && operand.slice(prefix.length, -1).trim() !== ""
      );
    }
    return operand.length > prefix.length;
  });
}

/**
 * Split a scope on `&`, leaving alone any `&` inside parentheses or quotes.
 *
 * A port of Vale's `splitOutside`, because a `doc(...)` selector may contain
 * the separator — `doc(a:has(> b)) & text` must split into two terms, and
 * `doc(a[title="x & y"])` into one. A plain `split("&")` cut the second in
 * half and reported a selector fragment as an unknown operand.
 */
function splitOutside(scope: string): string[] {
  const parts: string[] = [];
  let quote: string | undefined;
  let depth = 0;
  let start = 0;
  for (let index = 0; index < scope.length; index++) {
    const char = scope[index];
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
      continue;
    }
    switch (char) {
      case '"':
      case "'": {
        quote = char;
        break;
      }
      case "(": {
        depth++;
        break;
      }
      case ")": {
        if (depth > 0) depth--;
        break;
      }
      case "&": {
        if (depth === 0) {
          parts.push(scope.slice(start, index));
          start = index + 1;
        }
        break;
      }
      default: {
        break;
      }
    }
  }
  parts.push(scope.slice(start));
  return parts;
}

const scopeVocabulary =
  `Accepted: ${VALE_SCOPE_OPERANDS.join(", ")} (each optionally prefixed ` +
  `with "~", chained with "&", or given as a list). Only beside raw, as ` +
  `"raw & url": ${VALE_RAW_SCOPE_OPERANDS.join(", ")}.`;

interface ScopeTerm {
  operand: string;
  negated: boolean;
}

/** One `scope` string as its `&`-chained terms. */
function scopeTerms(scope: string): ScopeTerm[] {
  return splitOutside(scope).map((part) => {
    const term = part.trim();
    return {
      operand: term.replace(/^~/, "").trim(),
      negated: term.startsWith("~"),
    };
  });
}

const namesRaw = (terms: readonly ScopeTerm[]): boolean =>
  terms.some(({ operand, negated }) => operand === "raw" && !negated);

/**
 * Whether a scope selects part of a page as written, in Vale's sense.
 *
 * A port of `narrowsRaw`. It matters to one rule: an `existence` check whose
 * every scope does this needs no `tokens`, since what the scope selects is what
 * it reports.
 */
function narrowsRaw(scope: string): boolean {
  const terms = scopeTerms(scope);
  return (
    namesRaw(terms) &&
    terms.some(({ operand, negated }) => {
      if (operand.startsWith(DOC_PREFIX)) return true;
      const base = scopeBase(operand);
      return (
        RAW_NARROWING_BASES.has(base) &&
        !(negated && NOT_EXCLUDABLE_FROM_RAW.has(base))
      );
    })
  );
}

/**
 * Check one `scope` string, which is a small grammar rather than a value.
 *
 * Measured, the binary accepts a bare operand, a `~` negation, and operands
 * chained with `&` — `~code`, `[~code]`, and `text & ~code` all parse and
 * behave. An enum would reject every one of those, which is worse than the gap
 * it closes, so the enum applies to the *operands* and this walks the operators
 * around them.
 *
 * **A negation over an unrecognized operand is rejected as strictly as a bare
 * one, and that is a deliberate business rule rather than a transcription.**
 * `~fenced` does not fail: it fires on everything, because there is no `fenced`
 * to subtract. The binary "accepts" it in the only sense an exit code can
 * express, and what the author gets is a rule with its exclusion silently
 * deleted — the exact class of failure this module exists to catch.
 * `test/vale-corpus.ts` carries it as a recorded divergence rather than as a
 * row the differential quietly skips.
 */
function scopeMessages(scope: string): string[] {
  const messages: string[] = [];
  const terms = scopeTerms(scope);
  for (const { operand, negated } of terms) {
    if (operand === "") {
      messages.push(`scope: empty operand in "${scope}".`);
      continue;
    }
    if (
      negated &&
      namesRaw(terms) &&
      NOT_EXCLUDABLE_FROM_RAW.has(scopeBase(operand))
    ) {
      messages.push(
        `scope: "raw & ~${operand}" matches nothing. Vale ` +
          `${PINNED_VALE_VERSION} can read ${operand} beside raw but cannot ` +
          `leave it out, so the rule would load, run, and never fire.`
      );
      continue;
    }
    if (isScopeOperand(operand)) continue;
    if (RAW_SCOPE_OPERANDS.has(operand)) {
      if (!namesRaw(terms)) {
        messages.push(
          `scope: "${operand}" is part of a page as written, so Vale ` +
            `${PINNED_VALE_VERSION} reads it only beside raw. Write ` +
            `"raw & ${negated ? "~" : ""}${operand}". Without raw it selects ` +
            `nothing, and Vale does not report that.`
        );
      }
      continue;
    }
    messages.push(
      negated
        ? `scope: "~${operand}" negates a scope Vale ${PINNED_VALE_VERSION} does ` +
            `not have, so it subtracts nothing and the rule fires everywhere — ` +
            `the exclusion you wrote it for is silently gone. Vale does not ` +
            `report this, so verify does. ${scopeVocabulary}`
        : `scope: "${operand}" is not a Vale ${PINNED_VALE_VERSION} scope. Vale ` +
            `does not reject an unknown scope — the rule loads, runs, and ` +
            `matches nothing. ${scopeVocabulary}`
    );
  }
  return messages;
}

// --- Stage 1: the header -----------------------------------------------------

/**
 * A YAML mapping whose header keys Vale would accept.
 *
 * Everything here is checked against the **raw** keys, before
 * {@link canonicalKeys} lowercases anything, because these are the three keys
 * Vale reads literally.
 */
const valeHeaderSchema = z
  .record(z.string(), z.unknown(), {
    error: "the style file is not a YAML mapping.",
  })
  .check((context) => {
    const rule = context.value;
    const fail = (path: PropertyKey[], message: string): void => {
      context.issues.push({ code: "custom", input: rule, path, message });
    };

    const extendsValue = rule.extends;
    if (typeof extendsValue !== "string") {
      fail(["extends"], "missing the required 'extends' key.");
    } else if (
      !(VALE_CHECK_TYPES as readonly string[]).includes(extendsValue)
    ) {
      fail(
        ["extends"],
        `extends "${extendsValue}" is not a Vale ${PINNED_VALE_VERSION} check type. ` +
          `Vale fails the whole run over this, taking every other Vale rule's ` +
          `findings with it. Accepted: ${VALE_CHECK_TYPES.join(", ")}.`
      );
    }

    if (typeof rule.message !== "string") {
      fail(["message"], "missing the required 'message' key.");
    }

    if (
      rule.level !== undefined &&
      (typeof rule.level !== "string" ||
        !(VALE_LEVELS as readonly string[]).includes(rule.level))
    ) {
      fail(
        ["level"],
        `level ${JSON.stringify(rule.level)} is not one of ` +
          `${VALE_LEVELS.join(", ")}.`
      );
    }

    // `scope` is common to all twelve checks, so it is stated once here rather
    // than repeated across every member of the union below.
    //
    // Read case-sensitively, which is the measured behaviour rather than an
    // oversight. `scope` is one of the keys Vale reads literally, so `Scope:`
    // is not a synonym for it: the binary fails the run with
    // `E201 has invalid keys: 'scope'`. {@link LITERAL_KEYS} keeps that
    // spelling out of canonicalisation, so the last stage's strict object rejects it
    // exactly as Vale does, and the grammar here never has to guess which
    // spelling it is looking at. Lowercasing it instead would be the worst of
    // both: a rule Vale refuses to load would validate clean, having reached
    // the last stage as a plain `z.unknown()` field with the grammar below skipped.
    const { scope } = rule;
    if (scope === undefined) return;
    if (typeof scope !== "string" && !Array.isArray(scope)) {
      fail(["scope"], "scope must be a string or a list of strings.");
      return;
    }
    const operands = typeof scope === "string" ? [scope] : scope;
    for (const [index, entry] of operands.entries()) {
      if (typeof entry !== "string") {
        fail(
          ["scope", index],
          `scope[${String(index)}] must be a string, not ${typeof entry}.`
        );
        continue;
      }
      for (const message of scopeMessages(entry)) {
        fail(["scope", index], message);
      }
    }
  });

/**
 * Whether a value counts as set for a required field. A port of Vale's `isSet`:
 * nothing, and an empty string, list or map, do not. Zero and false do.
 */
function isSet(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return typeof value !== "object" || Object.keys(value).length > 0;
}

/**
 * The fields a check cannot load without, since Vale 3.31.0.
 *
 * Earlier releases loaded such a rule and either matched every character (an
 * `existence` with no `tokens`) or never fired (a `substitution` with no
 * `swap`). 3.31.0 fails the run with an `E201` instead, so one unfinished rule
 * now suppresses every other Vale rule's findings.
 *
 * **Read off the raw keys, like the header.** Vale looks these up before its
 * case-insensitive decode, so a rule whose only pattern is under `Tokens:`,
 * which worked through 3.29.0, is a rule without `tokens`. Vale says only that
 * the field is missing; the message here names the spelling, because the author
 * is looking straight at the field they were told is absent.
 *
 * Its own stage because the binary works in this order too: a rule that fails
 * here never reaches the field decode.
 */
const requiredFieldsSchema = z
  .record(z.string(), z.unknown())
  .check((context) => {
    const rule = context.value;
    const name = rule.extends as ValeCheckType;
    const scopes = (
      Array.isArray(rule.scope) ? rule.scope : [rule.scope]
    ) as unknown[];
    if (
      name === "existence" &&
      scopes.every((scope) => typeof scope === "string" && narrowsRaw(scope)) &&
      scopes.length > 0
    ) {
      return;
    }
    for (const group of VALE_REQUIRED_FIELDS[name] ?? []) {
      if (group.some((field) => isSet(rule[field]))) continue;
      const wanted = group.map((field) => `'${field}'`).join(" or ");
      const misspelled = Object.keys(rule).find(
        (key) => !group.includes(key) && group.includes(key.toLowerCase())
      );
      context.issues.push({
        code: "custom",
        input: rule,
        path: [misspelled ?? group[0] ?? name],
        message:
          (misspelled === undefined
            ? `the ${name} check needs ${wanted}, with a value. `
            : `the ${name} check needs ${wanted}, and '${misspelled}' does ` +
              `not count: Vale ${PINNED_VALE_VERSION} reads a required field ` +
              `in lower case only. Rename it to '${misspelled.toLowerCase()}'. `) +
          `Vale reports this as E201 and reads one config for the whole run, ` +
          `so it suppresses every other Vale rule's findings.`,
      });
    }
  });

/**
 * Lowercase every field name Vale would lowercase, and no others.
 *
 * Vale decodes a check's own fields through a case-insensitive map, so
 * `ignoreCase:` is read exactly as its lowercase spelling and must not be
 * reported as unrecognized. A field the check REQUIRES is narrower than that,
 * and {@link requiredFieldsSchema} has already settled it by this point. The three header keys are the
 * exception: they are read literally and removed before the field decode, so a
 * differently-cased spelling is left alone here and falls through to the strict
 * object below — which is what Vale does with `LEVEL: warning`, reporting
 * `E201 has invalid keys: 'level'`.
 */
function canonicalKeys(rule: Record<string, unknown>): Record<string, unknown> {
  const canonical: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rule)) {
    const lower = key.toLowerCase();
    canonical[LITERAL_KEYS.has(lower) && key !== lower ? key : lower] = value;
  }
  return canonical;
}

// --- Stage 3: the per-check field tables -------------------------------------

/**
 * Fields every strict check accepts, whatever it extends.
 *
 * Derived as the *intersection* of the twelve measured field tables rather
 * than declared, which is a stronger statement than a hand-written list: no
 * one had to remember that `vocab` does not belong here because five checks
 * reject it — the intersection simply does not contain it.
 *
 * Values are `unknown` throughout. The binary decides what a field's type
 * means, and guessing here would be the "too strict" failure against types
 * nothing measured.
 */
const commonFields: Record<string, z.ZodType> = {
  // The header keys are filtered out rather than left to be overwritten. They
  // are part of the measured intersection, so an unfiltered spread creates all
  // three as `z.unknown()` and the typed entries below survive only because a
  // later key in an object literal wins. That is a real dependency on line
  // order for the typing of `extends`, `message` and `level`, and nothing in
  // the shape of the code says so; filtering makes the override the structure
  // instead of a side effect of it.
  ...Object.fromEntries(
    VALE_COMMON_FIELDS.filter((field) => !TYPED_HEADER_KEYS.has(field)).map(
      (field) => [field, z.unknown()]
    )
  ),
  extends: z.string(),
  message: z.string(),
  level: z.string().optional(),
};

/** The field names above, for the message a rejected field gets. */
const COMMON_FIELD_NAMES = Object.keys(commonFields);

/**
 * One member of the union: the check's own fields, and nothing else.
 *
 * `z.strictObject` is what makes this worth doing — the `E201` class becomes a
 * property of the schema's shape rather than a hand-written key walk. The
 * custom `error` turns zod's "Unrecognized key" into the sentence an author can
 * act on, because the blast radius is the reason the check exists at all.
 */
function check(name: ValeCheckType, fields: readonly string[]) {
  const accepted = [...COMMON_FIELD_NAMES, ...fields].toSorted();
  return z.strictObject(
    {
      ...commonFields,
      extends: z.literal(name),
      ...Object.fromEntries(fields.map((field) => [field, z.unknown()])),
    },
    {
      error: (issue) =>
        issue.code === "unrecognized_keys"
          ? `${issue.keys.map((key) => `'${key}'`).join(", ")} ` +
            `${issue.keys.length === 1 ? "is not a field" : "are not fields"} ` +
            `of the ${name} check. Vale reports this as E201 and reads one ` +
            `config for the whole run, so it suppresses every other Vale ` +
            `rule's findings. ${name} accepts: ${accepted.join(", ")}.`
          : undefined,
    }
  );
}

/**
 * The two checks that validate nothing.
 *
 * Derived by offering every check a sentinel key no check has: `consistency`
 * and `spelling` load without complaint and ignore it. They do not use the
 * strict decode the other ten do, so the binary raises no `E201` for a foreign
 * field there.
 *
 * `z.looseObject` follows the binary rather than the docs. Being strict here
 * would reject rules that work — the "too strict" direction — to catch a typo
 * that costs nothing but a rule quietly missing one of its own fields. The
 * recipe says so in prose, which is the only place it can be said.
 */
function permissiveCheck(name: ValeCheckType) {
  return z.looseObject({ ...commonFields, extends: z.literal(name) });
}

/**
 * The per-check field tables, derived rather than transcribed.
 *
 * Each name here was proposed by the generator's candidate list, added to a
 * minimal working rule of that check, and confirmed by the binary. Three
 * entries contradict Vale's published docs and the binary wins:
 * `capitalization` takes `prefix` **singular** and rejects `prefixes` and
 * `suffixes`; `capitalization` rejects `ignorecase`; `occurrence` rejects
 * `exceptions` and `vocab`. All three names stay in the generator's candidate
 * list precisely so that those stay recorded findings rather than omissions.
 *
 * `consistency` and `spelling` are absent on purpose — see
 * {@link permissiveCheck}.
 */
const CHECK_FIELDS = VALE_CHECK_FIELDS;

/**
 * The `E201` class, as schema shape.
 *
 * Ten strict objects and two loose ones, discriminated on `extends`, so a field
 * belonging to another check type is rejected by the union rather than by a
 * hand-written key walk. The members are spelled out rather than mapped over
 * {@link CHECK_FIELDS} so that each `z.literal` survives into {@link ValeRule}.
 */
/** A comparison in a `metric` formula: upstream's `reTest`. */
const FORMULA_TEST = /[<>]|[=!]=/;

/**
 * Field shapes that end the run.
 *
 * These are not field-table facts, which is why they sit apart from the union:
 * every key involved is a legal field of its check. It is the *shape* that is
 * fatal.
 *
 * - A `sequence` whose `tokens` is not a list ends the process with a Go stack
 *   trace: `panic: interface conversion: interface {} is string, not
 *   []interface {}`. That is a wider blast radius than `E201`, which at least
 *   names a file and a line: a panic names no rule and reports no findings.
 *   (Leaving `tokens` out panicked too, until 3.31.0 made it a required field.)
 * - A `metric` whose formula is compared with nothing is an `E201` since
 *   3.30.0, and was a panic before it. What it can be compared with grew in the
 *   same release: a `condition`, a `max`, a `min`, or the formula itself when
 *   it is a test.
 *
 * The panic is also the reason a probe must never be trusted to a grep. It
 * contains no `has invalid keys` string, so a probe looking for that phrase
 * scores a panicking rule as *accepted* — which is exactly how `sequence` came
 * to look like a check that validates nothing.
 */
function fatalShapeMessages(
  rule: Record<string, unknown>
): { path: PropertyKey[]; message: string }[] {
  const fatal: { path: PropertyKey[]; message: string }[] = [];

  if (rule.extends === "sequence" && !Array.isArray(rule.tokens)) {
    fatal.push({
      path: ["tokens"],
      message:
        `a sequence check's 'tokens' must be a list, not ` +
        `${typeof rule.tokens}. Vale panics on any other shape, ending the ` +
        `run with a Go stack trace and no findings for any rule in the ` +
        `project.`,
    });
  }

  if (rule.extends === "metric") {
    // Structural, because "was the key supplied" is the wrong question:
    // `condition:` with no value is null in YAML, and to Vale that and an empty
    // string are the same as leaving the key out. A condition of nothing but
    // spaces is different, and worse. Measured, it is never read as absent: the
    // rule loads and never fires, or fails the run when a `max` is beside it.
    const { condition, formula, max, min } = rule;
    const absent = condition === undefined || condition === null;
    const blank = typeof condition === "string" && condition.trim() === "";
    const bounded =
      (max !== undefined && max !== null) ||
      (min !== undefined && min !== null) ||
      (typeof formula === "string" && FORMULA_TEST.test(formula));
    if ((absent || condition === "") && !bounded) {
      fatal.push({
        path: ["condition"],
        message:
          "a metric check needs something to hold its 'formula' to: a " +
          "'condition' such as '> 1', a 'max' or a 'min', or a 'formula' " +
          "that is itself a test, such as 'words > 10'. Vale reports this as " +
          "E201 and reads one config for the whole run, so it suppresses " +
          "every other Vale rule's findings.",
      });
    } else if (blank && condition !== "") {
      fatal.push({
        path: ["condition"],
        message:
          "a metric check's 'condition' is blank. Vale does not treat that as " +
          "absent: the rule loads and never fires, or fails the run when a " +
          "'max' or 'min' is beside it. Write a comparison, such as '> 1', or " +
          "delete the key.",
      });
    }
  }

  return fatal;
}

/**
 * A backreference in a `swap` key, which can never match.
 *
 * The first hard error in this layer for a pattern-quality problem the binary
 * itself accepts. Every other rejection here is justified by whole-run blast
 * radius — an `E201` suppresses every rule's findings, a panic ends the run —
 * and their messages say so. This one cannot borrow that argument: Vale loads
 * the rule, runs it, writes nothing to stderr, and reports nothing. The rule is
 * silently dead, and a dead rule is indistinguishable from a clean project, so
 * the author learns nothing at the only moment they are looking.
 *
 * ## Why no capture group survives a swap key
 *
 * Measured against Vale {@link PINNED_VALE_VERSION} and read off
 * `internal/check/substitution.go` (`NewSubstitution`). Vale compiles all of a
 * rule's swap keys into **one** alternation, wrapping each key in a capture
 * group of its own so that the index of the group that matched says which key
 * it was, and therefore which replacement to offer:
 *
 * ```go
 * tokens += `(` + regexstr + `)|`
 * ```
 *
 * Those wrapper groups have to be numbered 1..n for that lookup to work, so
 * any group the author wrote would shift the numbering. Vale removes them:
 *
 * ```go
 * convertCaptureGroups(regexstr)   // `(?<!\\)\((?!\?)` -> `(?:`
 * ```
 *
 * The two halves together mean a `\1` in a swap key never refers to anything
 * the author wrote, in either branch of Vale's own guard:
 *
 * - The key **has** a capturing group — `(\w+) \1` — so the rewrite runs and
 *   the group becomes `(?:\w+)`. `\1` is now Vale's wrapper.
 * - The key has **no** capturing group — `the \1`, `(?:\w+) \1` — so the
 *   rewrite is skipped (the guard counts `(` against `(?` and `\(`) and `\1`
 *   is Vale's wrapper directly.
 *
 * Either way `\1` is a self-reference to the group still being matched, which
 * is empty at that point and can never hold the text the author meant. Both
 * forms were measured silent; the same patterns under `tokens` and under `raw`
 * fire, which is what makes this a `swap`-only defect rather than a claim about
 * Vale's regex engine. Vale compiles every pattern with `regexp2` in RE2 mode
 * unconditionally (`internal/regex/regex.go:63`), so backreferences are
 * available everywhere else.
 *
 * ## Why detection can be this literal
 *
 * The rewrite only ever replaces `(`, so it can neither create nor destroy a
 * `\<digit>`. "Apply `convertCaptureGroups`, then look for a surviving
 * backreference" therefore collapses to a single left-to-right scan for an
 * unescaped `\<1-9>`, with no rewrite to perform.
 *
 * The scan tracks character classes because that is a measured difference, not
 * defensive programming. Inside `[…]` a `\1` is an **octal** escape, not a
 * backreference: `[\1a]bc` matches `abc` and was measured firing. A detector
 * that skipped the class bookkeeping would reject a working rule, and there is
 * no suppression mechanism anywhere in the CLI for the author to reach for.
 *
 * Also measured as accepted, and each covered by a test: `a\\1b` (an escaped
 * backslash, then a literal `1`), `q\(1\)z` (escaped parentheses), and
 * `(?:bull|ox)-like` (a non-capturing group and no backreference at all).
 */
function hasLiveBackreference(pattern: string): boolean {
  let inClass = false;
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === "\\") {
      const next = pattern[index + 1];
      if (!inClass && next !== undefined && next >= "1" && next <= "9") {
        return true;
      }
      // Skip the escaped character, so `\\1` reads as a backslash then a `1`.
      index += 1;
      continue;
    }
    if (inClass) {
      if (character === "]") {
        inClass = false;
      }
      continue;
    }
    if (character === "[") {
      inClass = true;
    }
  }
  return false;
}

function swapBackreferenceMessages(
  rule: Record<string, unknown>
): { path: PropertyKey[]; message: string }[] {
  const { swap } = rule;
  // Scoped to `substitution` deliberately, and the guard is not redundant with
  // the field tables. `swap` is `substitution`'s field alone, so the strict
  // union already rejects it on the other ten checks with an `E201` message —
  // but `consistency` and `spelling` decode loosely (see `permissiveCheck`),
  // so a `swap` map on either reaches here. Only `NewSubstitution` builds the
  // alternation described above, so only there is the diagnosis below the true
  // one, and claiming it elsewhere would be the too-strict direction on a
  // guess.
  if (
    rule.extends !== "substitution" ||
    typeof swap !== "object" ||
    swap === null ||
    Array.isArray(swap)
  ) {
    return [];
  }
  return Object.keys(swap)
    .filter((key) => hasLiveBackreference(key))
    .map((key) => ({
      path: ["swap", key],
      message:
        `swap key ${JSON.stringify(key)} uses a backreference, and it can ` +
        `never match. Vale compiles a rule's swap keys into one alternation, ` +
        `wrapping each key in a capture group of its own and rewriting every ` +
        `group you wrote to a non-capturing one, so ` +
        String.raw`'\1'` +
        ` refers to Vale's ` +
        `wrapper rather than to anything in your pattern. Nothing is ` +
        `reported: Vale ${PINNED_VALE_VERSION} loads the rule, writes nothing ` +
        `to stderr, and the rule never fires on any document — so a silently ` +
        `dead rule reads exactly like a clean project. Write it as an ` +
        `'existence' rule instead, where a backreference works under both ` +
        `'tokens' and 'raw'. ('$1' in the swap VALUE is a different thing and ` +
        `does work; only the key is affected.)`,
    }));
}

/**
 * The action names Vale 3.21.0 accepts at load.
 *
 * Transcribed, not derived, and the provenance is `checkAction` in upstream
 * `internal/check/definition.go` (commit e0a2250d, "validate actions at
 * load"). There is no oracle to derive it from: an unknown name draws
 * `E201 unknown action '<name>'`, which names the bad one and never the
 * accepted set, the same limit the field tables have. `test/vale-corpus.ts`
 * holds each name to the binary, so a name that stops loading fails there.
 *
 * Worth a check at all because of what changed. Measured on 3.20.0, a rule
 * with an unknown action LOADED, and the run died only when that rule fired,
 * as an `E100` with no file and no line. 3.21.0 validates the action when the
 * rule loads, as an `E201` naming the file: one config for the whole run, so
 * a typo in one rule's `action` now suppresses every other Vale rule's
 * findings on every check, not only on the ones where the rule matched. That
 * is the blast radius this module exists to catch before the assembled
 * config is ever handed over.
 *
 * Compared case-sensitively, which is the binary's behaviour and not an
 * oversight: the action map's KEY is decoded case-insensitively (`Name:` is
 * `name:`), but the VALUE is matched verbatim — measured, `Replace` draws
 * `E201 unknown action 'Replace'`. `test/vale-corpus.ts` pins both halves
 * (`action/mixed-case-name-key`, `action/mixed-case-name-value`).
 *
 * Only the name is checked. `suggest`, `convert` and `edit` also constrain
 * their `params`, and Vale reports those at load too, but each is a shape of
 * its own and none is something the recipe teaches; the name is the part an
 * author can typo.
 */
const ACTION_NAMES: readonly string[] = [
  "replace",
  "remove",
  "suggest",
  "convert",
  "edit",
];

function actionMessages(
  rule: Record<string, unknown>
): { path: PropertyKey[]; message: string }[] {
  const { action } = rule;
  if (typeof action !== "object" || action === null || Array.isArray(action)) {
    // Not a map: Vale reports `expected a map` itself, as an E201 the field
    // tables already let through as a value error rather than a key error.
    return [];
  }
  // The action map is decoded case-insensitively, like a check's own fields.
  const nameKey = Object.keys(action).find(
    (key) => key.toLowerCase() === "name"
  );
  const name =
    nameKey === undefined
      ? undefined
      : (action as Record<string, unknown>)[nameKey];
  if (typeof name !== "string" || name === "" || ACTION_NAMES.includes(name)) {
    return [];
  }
  return [
    {
      path: ["action", "name"],
      message:
        `action name ${JSON.stringify(name)} is not one Vale ` +
        `${PINNED_VALE_VERSION} has. Since 3.21.0 Vale checks the action when ` +
        `the rule loads rather than when it fires, and reports this as E201 — ` +
        `one config for the whole run, so every other Vale rule's findings ` +
        `are suppressed with it. Accepted: ${ACTION_NAMES.join(", ")}.`,
    },
  ];
}

/**
 * A rule's own `tests:` cases, refused as policy rather than as vocabulary.
 *
 * Vale reads the key: it is a common field of every check, measured accepted
 * since 3.22.0 and announced with `vale test` in 3.24.0, and the generated
 * vocabulary records it as one. Taskless refuses it anyway. `verify` judges a
 * Vale rule by the case directories under `tests/pass` and `tests/fail`, which
 * hold whole files in any format the rule reaches, and it never runs `vale test`. A
 * rule carrying cases there would read as tested while nothing ran them, and
 * a second place to write a rule's cases is a second place for them to drift.
 *
 * `test/vale-corpus.ts` carries this as a counted divergence, so the
 * disagreement with the binary stays visible.
 */
function testsMessages(
  rule: Record<string, unknown>
): { path: PropertyKey[]; message: string }[] {
  if (!("tests" in rule)) return [];
  return [
    {
      path: ["tests"],
      message:
        "'tests' holds cases for `vale test`, which Taskless never runs. " +
        "A Vale rule is verified by its fixtures: write each case as a " +
        "directory under tests/pass (the rule must stay quiet) or " +
        "tests/fail (the rule must fire), holding the document at a path " +
        "the rule's .vale.ini matchers admit, then delete the key.",
    },
  ];
}

/**
 * The union's members, spelled out, and the guard that keeps them honest.
 *
 * They are spelled out rather than mapped over {@link CHECK_FIELDS} because
 * that is what carries each `z.literal` into {@link ValeRule}; a mapped union
 * infers `extends: string` and the type stops saying anything. The cost is
 * that this list is hand-maintained while the vocabulary it draws from is
 * derived, so a Vale release that adds or renames a check type would leave a
 * member missing here, and the schema would reject a rule the binary runs.
 *
 * This block closes that gap at import, and it reads the discriminants off
 * *these members* rather than off a second list of names. A name list would
 * only prove that the list agrees with the vocabulary: a maintainer could
 * satisfy the guard by adding the name and never adding the `check(...)` call,
 * leaving the union a member short while the error that prompted the edit went
 * away. Asking the members themselves means the only way to satisfy the guard
 * is to build the member. Every derived check type must appear here exactly
 * once, and must be classified as either strict or permissive. The failure is
 * then a sentence naming the check, rather than a rule that mysteriously stops
 * verifying six months later.
 */
const UNION_MEMBERS = [
  check("existence", CHECK_FIELDS.existence),
  check("substitution", CHECK_FIELDS.substitution),
  check("capitalization", CHECK_FIELDS.capitalization),
  check("occurrence", CHECK_FIELDS.occurrence),
  check("repetition", CHECK_FIELDS.repetition),
  check("conditional", CHECK_FIELDS.conditional),
  check("metric", CHECK_FIELDS.metric),
  check("readability", CHECK_FIELDS.readability),
  check("sequence", CHECK_FIELDS.sequence),
  check("script", CHECK_FIELDS.script),
  permissiveCheck("consistency"),
  permissiveCheck("spelling"),
] as const;

{
  const discriminants = UNION_MEMBERS.map(
    (member) => member.shape.extends.value
  );
  const spelled = new Set<string>(discriminants);
  const derived = new Set<string>(VALE_CHECK_TYPES);
  const missing = [...derived].filter((name) => !spelled.has(name));
  const extra = [...spelled].filter((name) => !derived.has(name));
  const permissive = new Set<string>(VALE_PERMISSIVE_CHECKS);
  const unclassified = [...derived].filter(
    (name) => !permissive.has(name) && !(name in CHECK_FIELDS)
  );

  if (missing.length > 0) {
    throw new Error(
      `Vale ${PINNED_VALE_VERSION} has a ${missing.join(", ")} check and the schema's ` +
        `union does not, so every rule extending it would be rejected. Add ` +
        `the member in src/schemas/vale-rule.ts.`
    );
  }
  if (extra.length > 0) {
    throw new Error(
      `the schema's union has a ${extra.join(", ")} member and Vale ` +
        `${PINNED_VALE_VERSION} has no such check, so those rules would verify clean ` +
        `and then fail the whole run. Remove the member in ` +
        `src/schemas/vale-rule.ts.`
    );
  }
  if (unclassified.length > 0) {
    throw new Error(
      `${unclassified.join(", ")} is in neither the derived field tables nor ` +
        `the permissive set, so there is nothing to build a union member from. ` +
        `Re-run the generator: pnpm generate:vale-schema.`
    );
  }
  if (spelled.size !== discriminants.length) {
    // "Exactly once" is a real requirement rather than tidiness: zod matches a
    // discriminated union by discriminant, so a second member for a check that
    // already has one is dead code that no rule ever reaches.
    const repeated = [...spelled].filter(
      (name) => discriminants.filter((other) => other === name).length > 1
    );
    throw new Error(
      `the schema's union has more than one ${repeated.join(", ")} ` +
        `member, and only the first is reachable. Remove the duplicate in ` +
        `src/schemas/vale-rule.ts.`
    );
  }
}

const valeBodySchema = z
  .discriminatedUnion(
    "extends",
    UNION_MEMBERS,
    {
      // Unreachable in practice — the header rejects an unknown `extends` first,
      // with a message naming all twelve. Supplied so that if the two ever drift
      // apart the fallback is still a sentence rather than "Invalid input".
      error: () => `extends must be one of: ${VALE_CHECK_TYPES.join(", ")}.`,
    }
    // Runs only once the field tables have passed, which is the right order: a
    // shape can only be fatal if every key in it was legal to begin with.
  )
  .check((context) => {
    const rule = context.value as Record<string, unknown>;
    for (const { path, message } of [
      ...fatalShapeMessages(rule),
      ...swapBackreferenceMessages(rule),
      ...actionMessages(rule),
      ...testsMessages(rule),
    ]) {
      context.issues.push({ code: "custom", input: rule, path, message });
    }
  });

/** A Vale style file, as the schema understands one. */
export type ValeRule = z.infer<typeof valeBodySchema>;

/**
 * The whole rule: header, required fields, then the check's own fields.
 *
 * `.pipe` is doing the sequencing — zod runs a stage only if the one before it
 * produced no issues, which is exactly the binary's behavior. An `extends` Vale
 * does not know, a missing `message`, or a bad `level` is reported on its own,
 * because none of them leaves a field table to check against.
 */
export const valeRuleSchema = valeHeaderSchema
  .pipe(requiredFieldsSchema)
  .transform(canonicalKeys)
  .pipe(valeBodySchema);

/**
 * What is true about a rule that does not make it invalid.
 *
 * The counterpart of `adviseValeRuleConfig` in `vale-config.ts`, and held to
 * the same line: each entry has a legitimate reading, so none is a rejection.
 * Said rather than refused, on `notice`.
 *
 * Read off the canonical keys, because `Raw:` is decoded case-insensitively
 * like every non-literal field; and off the mapping whether or not the schema
 * passed it, since an advisory about one field is as true beside a rejection
 * of another as it is alone.
 */
function adviseValeRule(ruleId: string, data: unknown): string[] {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return [];
  }
  const rule = canonicalKeys(data as Record<string, unknown>);
  const advisories: string[] = [];

  // Vale joins an `existence` rule's `raw` list with no separator
  // (`strings.Join(rule.Raw, "")`), so two entries are one regex, not two
  // alternatives, and a line matching only the second entry is silent. That
  // is a real authoring trap (taskless/cli#360: the second entry's fail
  // fixture never fired, with no error anywhere) and also a real way to write
  // a long pattern across lines, which is why it is a notice. Pinned on the
  // binary in `vale-vendor-contract.test.ts`, "existence `raw` entries join
  // into one pattern".
  if (
    rule.extends === "existence" &&
    Array.isArray(rule.raw) &&
    rule.raw.length > 1
  ) {
    advisories.push(
      `${ruleId}: raw has ${String(rule.raw.length)} entries; Vale joins them into one pattern with no separator, so the second never matches on its own. Write one entry with (a|b) unless the join is intended.`
    );
  }
  return advisories;
}

/**
 * What the schema layer concluded, plus what it noticed.
 *
 * `valid` and `errors` are the shape shared with the ast-grep path;
 * `advisories` is the Vale layer's own, since its checks are hand-authored
 * against a measured binary and some of what they know is worth saying without
 * being worth failing.
 */
export interface ValeSchemaResult extends SchemaLayerResult {
  /** True things about the rule that do not make it invalid. */
  advisories: string[];
}

/**
 * Validate a parsed Vale style file structurally, before Vale is invoked.
 *
 * Every message is already a full sentence naming its own field, so the
 * formatter only has to say which file it is about — unlike the ast-grep path,
 * where the upstream schema's generic messages need their path prepended.
 */
export function validateValeRule(
  ruleId: string,
  data: unknown
): ValeSchemaResult {
  return {
    ...schemaLayer(
      valeRuleSchema.safeParse(data),
      (issue) => `${ruleId}.yml: ${issue.message}`
    ),
    advisories: adviseValeRule(ruleId, data),
  };
}
