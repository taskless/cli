import type { CheckResult } from "../../types/check";

/**
 * One finding as Vale emits it under `--output=JSON`.
 *
 * Field names are Vale's, capitalized, and are kept verbatim rather than
 * normalized on the way in — a renamed field then fails to parse here instead
 * of silently arriving as `undefined` three layers down.
 */
export interface ValeFinding {
  Check: string;
  Severity: string;
  Message: string;
  Description?: string;
  Link?: string;
  Line: number;
  /** `[start, end]` columns, 1-based. */
  Span: [number, number];
  Match: string;
  Action?: { Name?: string; Params?: string[] | null };
  /**
   * Replacement text Vale computed for the match (3.21.0+). Measured equal
   * to a `replace` action's `Params` and `[]` otherwise; `toFix` reads
   * `Action`, the stricter of the two, and the vendor contract pins that they
   * agree.
   */
  Suggestions?: string[];
}

/** Vale's whole payload: findings keyed by the path they were found in. */
export type ValeOutput = Record<string, ValeFinding[]>;

/**
 * Vale's *other* JSON payload: a configuration error.
 *
 * When a rule file is malformed, Vale emits one flat object like
 * `{Line, Path, Text: "'level' must be one of [...]", Code: "E201", Span}`
 * rather than findings-keyed-by-file.
 *
 * Measured against the real binary (a rule with an out-of-vocabulary `level`):
 * it goes to **stderr** with **exit 2** and an empty stdout, so `runVale`'s
 * non-zero-exit branch already reports it as a failure and this shape never
 * reaches the mapper today.
 *
 * This guard is therefore defensive, not a fix for a live bug. It is cheap and
 * worth keeping because the failure mode if Vale ever reports a config error on
 * stdout is not a wrong answer but a crash: mapping it walks `Object.entries`
 * over `Line`/`Path`/`Code` and calls `.map` on a number, and an uncaught throw
 * out of `runVale` would take the other engines down with it (D6b).
 */
export interface ValeConfigError {
  Code: string;
  Text: string;
  Path?: string;
  Line?: number;
}

/**
 * Recognize the config-error payload, so the caller can report it as a failure
 * rather than crashing while mapping it.
 *
 * Keyed on `Code` + `Text` because those are what distinguish it: a findings
 * payload's values are arrays, and its keys are file paths, so a top-level
 * string `Code` cannot occur in one.
 */
export function asValeConfigError(
  parsed: unknown
): ValeConfigError | undefined {
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const candidate = parsed as Partial<ValeConfigError>;
  return typeof candidate.Code === "string" &&
    typeof candidate.Text === "string"
    ? (candidate as ValeConfigError)
    : undefined;
}

/**
 * Vale's severities, normalized to the scanner-agnostic set.
 *
 * `suggestion → hint` is the only one that renames. Vale's three levels do not
 * include `info`, so nothing maps to it; a level we do not recognize becomes
 * `warning` rather than being dropped, because a finding whose severity we
 * cannot read is still a finding.
 */
export function normalizeSeverity(severity: string): CheckResult["severity"] {
  switch (severity.toLowerCase()) {
    case "error": {
      return "error";
    }
    case "warning": {
      return "warning";
    }
    case "suggestion": {
      return "hint";
    }
    default: {
      return "warning";
    }
  }
}

/**
 * Reduce Vale's `<style>.<check>` identifier to the rule id Taskless uses.
 *
 * Vale names a check after the style directory that holds it. Each rule is its
 * own style directory, so a rule filed as `no-simply` is reported as
 * `no-simply.no-simply`. The doubled name is an artifact of Vale's config
 * layout, not part of the rule's identity, and stripping it keeps `ruleId` the
 * same string the user wrote, filed under, and sees from ast-grep.
 *
 * Only a check whose two halves match is collapsed. A `<style>.<check>` where
 * they differ came from a style this CLI did not lay out — a user pointing at
 * their own Vale styles — and rewriting that to half its name would report a
 * finding under an id that identifies nothing.
 */
export function stripRulesPrefix(check: string): string {
  const separator = check.indexOf(".");
  if (separator === -1) return check;
  const style = check.slice(0, separator);
  const rule = check.slice(separator + 1);
  return style === rule ? rule : check;
}

/**
 * `Description` and `Link` both carry supporting detail, and either may be
 * empty. Joined rather than picked so a rule that sets only one still surfaces
 * it, and `undefined` when neither is set so the field stays absent rather than
 * empty-stringed.
 */
function toNote(finding: ValeFinding): string | undefined {
  const parts = [finding.Description, finding.Link].filter(
    (part): part is string => typeof part === "string" && part.trim() !== ""
  );
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * A fix, but only from an action that actually carries a replacement.
 *
 * Vale's actions are a small vocabulary (`replace`, `remove`, `edit`, …) and
 * only `replace` names the text to substitute. The others describe an edit
 * whose result is not in the payload, so there is nothing honest to put in
 * `fix`; emitting the action's name there would offer the user a "fix" that
 * replaces their match with the word "remove".
 */
function toFix(finding: ValeFinding): string | undefined {
  const action = finding.Action;
  if (action?.Name !== "replace") return undefined;
  const replacement = action.Params?.[0];
  return typeof replacement === "string" ? replacement : undefined;
}

/**
 * Vale's `raw`-scope patterns are conventionally anchored with a leading
 * `\n` (matching against the unparsed document lets a pattern require "start
 * of line" this way, since `raw` has no notion of line boundaries otherwise).
 * That leading `\n` is *part of the match*, so `Match` starts with it, and
 * Vale attributes `Line` to where the match itself starts — the newline that
 * *ends* the previous line — rather than to the line the flagged text is
 * actually on.
 *
 * Measured against the real binary: a `raw` rule matching
 * `\n**The base is a promise...` on a line whose true (1-based) number is 13
 * is reported by Vale as `Line: 12`, one line early, while a `default`-scope
 * rule matching the same document reports the correct 1-based line with no
 * such offset. Counting the match's leading newlines and adding them back
 * corrects this for any number of leading newlines, not just one, and is a
 * no-op for every scope that does not open a match on `\n`.
 */
function leadingNewlines(text: string): number {
  let count = 0;
  while (text[count] === "\n") count++;
  return count;
}

/**
 * `Span` for a leading-newline `raw` match is measured in the *attributed*
 * (wrong) line's coordinate space, not the corrected one, so it cannot be
 * reused verbatim once {@link leadingNewlines} moves the line forward.
 *
 * Measured against the real binary: for a match opening with one `\n`
 * preceded by a 70-character line, Vale reports `Span: [71, 129]` — 71 is
 * that preceding line's length plus one, and 129 is 71 plus the *whole*
 * match length (59) minus one. Vale is not tracking per-line columns here at
 * all; it is counting characters from the start of the line it (wrongly)
 * attributed the match to, straight through the leading `\n` and into the
 * flagged text, however many characters that takes. A blank preceding line
 * (length 0) makes `Span` start at 1, which happens to equal the true
 * column — that coincidence is what made the original fixture look correct.
 *
 * The character immediately after a `\n` is always column 1 of the next
 * line, independent of how long the previous line was or how many leading
 * newlines the match opened with (each one just steps down one more line).
 * So once a match has any leading newlines, the true start column is always
 * the first column, and the true end column is however long the match is
 * *after* stripping those newlines — confirmed against the real binary for
 * both one and two leading newlines. `Span` is only trustworthy as-is when
 * there is no leading newline to correct for.
 */
function rawScopeColumns(
  span: [number, number],
  match: string,
  newlines: number
): [number, number] {
  if (newlines === 0) {
    const [spanStart, spanEnd] = span;
    return [Math.max(0, spanStart - 1), Math.max(0, spanEnd - 1)];
  }
  const strippedLength = match.length - newlines;
  return [0, Math.max(0, strippedLength - 1)];
}

/**
 * Map one Vale finding to the scanner-agnostic {@link CheckResult}.
 *
 * `range` collapses to a single line: Vale reports `Line` plus a `Span` of
 * columns within it, and has no concept of a finding that crosses lines, so
 * start and end share the line number.
 *
 * The line is corrected for a `raw`-scope match's leading newlines (see
 * {@link leadingNewlines}) and then converted down by one; the columns get
 * their own correction (see {@link rawScopeColumns}) because `Span` is
 * measured against the line Vale attributed the match to, which is no longer
 * the line this range reports once the line correction moves it. Both
 * corrections are no-ops when the match has no leading newline.
 * `CheckResult.range` is 0-indexed — ast-grep's native range is passed
 * straight through by `toCheckResult`, the runtime harness converts its
 * 1-based `Finding` down the same way, and `format.ts` adds 1 back for every
 * source when it displays. Vale's `Line` and `Span` are both 1-based, so
 * emitting them verbatim would report every finding one line and one column
 * further into the file than it is. Clamped at 0 because a 0 from Vale
 * (unset, rather than a real position) must not become -1.
 */
export function toValeCheckResult(
  file: string,
  finding: ValeFinding
): CheckResult {
  const newlines = leadingNewlines(finding.Match);
  const line = Math.max(0, finding.Line + newlines - 1);
  const [startColumn, endColumn] = rawScopeColumns(
    finding.Span,
    finding.Match,
    newlines
  );
  return {
    source: "vale",
    ruleId: stripRulesPrefix(finding.Check),
    severity: normalizeSeverity(finding.Severity),
    message: finding.Message,
    note: toNote(finding),
    file,
    range: {
      start: { line, column: startColumn },
      end: { line, column: endColumn },
    },
    matchedText: finding.Match,
    fix: toFix(finding),
    // `metric` and `readability` measure the document: Vale reports them at
    // line 1 with no match.
    ...(finding.Match === "" && finding.Line <= 1
      ? { about: "whole-file" }
      : {}),
  };
}

/**
 * Flatten Vale's whole payload into `CheckResult`s.
 *
 * Vale keys findings by path, so the file name lives on the outside and has to
 * be pushed down onto each finding.
 */
export function toValeCheckResults(output: ValeOutput): CheckResult[] {
  return Object.entries(output).flatMap(([file, findings]) =>
    // Defence in depth against the shape confusion {@link asValeConfigError}
    // guards: callers should reject a config-error payload before reaching
    // here, but a non-array value must never become a `.map` on a number.
    Array.isArray(findings)
      ? findings.map((finding) => toValeCheckResult(file, finding))
      : []
  );
}
