import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { stringify } from "yaml";

import type { CheckResult } from "../types/check";
import type { AstGrepLanguage } from "./capabilities";
import {
  commentSyntaxOf,
  LANGUAGE_COMMENTS,
  lineAfterComment,
  withoutQuoteMarkers,
  type CommentSyntax,
} from "./comment-syntax";
import { runAstGrepScan } from "./scan";

/**
 * Finding `taskless-ignore` comments (taskless/cli#772).
 *
 * ast-grep's parser says what is a comment, so the same text in a string
 * literal or a fenced example is not one. A file it does not parse is read line
 * by line instead, and only when the file has a finding.
 */

const DIRECTIVE = "taskless-ignore";

/** What one directive says. */
export interface Directive {
  /**
   * `line` covers one line, `file` the whole file. `start` and `end` are the
   * two halves of a region, paired in `ignore-regions.ts`.
   */
  form: "line" | "file" | "start" | "end";
  /** The rule ids it names. Empty means it suppresses nothing. */
  ids: string[];
  /** The text after `--`. */
  reason?: string;
}

interface Position {
  line: number;
  /** In code points, as ast-grep counts. */
  column: number;
}

/** A directive in a file. Lines are zero-based. */
export interface IgnoreComment extends Directive {
  /** Relative to the project. */
  file: string;
  text: string;
  start: Position;
  end: Position;
  /** The lines a `line` directive covers, its own included. */
  covers: { from: number; to: number };
  /** Whether nothing else is on the comment's lines. */
  alone: boolean;
  /** Whether a parser found it, so that it is certainly a comment. */
  parsed: boolean;
}

/** What may open a comment, and a block comment's leading `*`. */
const OPENING =
  /^(?:\{?\/\*+!?|\/\/[/!]?|#+!?|<!--|--\[=*\[|\{-|--|%+|;+|\(\*|\.\.)\s*(?:\*\s+)?(?:\|\s*)?/;
const CLOSING = /\s*(?:\*+\/\}?|-->|\]=*\]|-\}|\*\))\s*$/;
const RULE_ID_LIST = /^[a-z0-9-]+(?:\s*,\s*[a-z0-9-]+)*$/;

/**
 * Read a comment's text as a directive, or `undefined` when it is not one.
 *
 * The directive has to come first in the comment. Without a colon it counts
 * only when nothing but rule ids or a reason follows, so a sentence that opens
 * with the word stays a sentence.
 */
export function parseDirective(text: string): Directive | undefined {
  const opening = OPENING.exec(text)?.[0];
  if (opening === undefined) return undefined;
  const line = (text.slice(opening.length).split("\n")[0] ?? "")
    .replace(CLOSING, "")
    .trimEnd();
  const match =
    /^taskless-ignore(?:-(file|start|end))?(?![\w-])\s*(:?)(.*)$/.exec(line);
  if (match === null) return undefined;
  const [, form, colon, rest = ""] = match;

  const [list = "", ...reasons] = ` ${rest}`.split(/\s--(?=\s|$)/);
  const reason = reasons.join(" --").trim();
  const named = list.trim();
  if (colon === "" && named !== "" && !RULE_ID_LIST.test(named)) {
    return undefined;
  }
  return {
    form: (form as Directive["form"] | undefined) ?? "line",
    ids:
      colon === ""
        ? []
        : named
            .split(",")
            .map((id) => id.trim())
            .filter((id) => id !== ""),
    ...(reason === "" ? {} : { reason }),
  };
}

function codePointCount(text: string): number {
  return [...text].length;
}

/** `text`'s end, when it starts at `start`. */
function advance(start: Position, text: string): Position {
  const lines = text.split("\n");
  const last = codePointCount(lines.at(-1) ?? "");
  return lines.length === 1
    ? { line: start.line, column: start.column + last }
    : { line: start.line + lines.length - 1, column: last };
}

/**
 * The last line a comment alone on its lines covers, when `from` is the line
 * after it: any comments that follow, then the first line of code.
 *
 * Covering the comments in between lets it sit above another tool's directive,
 * and reach a finding in the prose of a code comment. A blank line ends it, so
 * a comment left behind does not reach far.
 */
function lastCoveredLine(
  lines: readonly string[],
  from: number,
  syntax: CommentSyntax
): number {
  const isBlank = (index: number) => (lines[index] ?? "").trim() === "";
  let line = syntax.blankAfter === true && isBlank(from) ? from + 1 : from;
  while (!isBlank(line)) {
    const next = lineAfterComment(lines, line, syntax);
    if (next === undefined) return line;
    line = next;
  }
  return line - 1;
}

/** Place a comment in its file, or `undefined` when it is not a directive. */
function placeComment(
  source: { file: string; lines: readonly string[]; syntax: CommentSyntax },
  start: Position,
  rawText: string,
  parsed: boolean
): IgnoreComment | undefined {
  const directive = parseDirective(rawText);
  if (directive === undefined) return undefined;
  const { file, lines, syntax } = source;
  const text = rawText.trimEnd();
  const end = advance(start, text);

  const codePoints = (line: number) => [...(lines[line] ?? "")];
  let before = withoutQuoteMarkers(
    codePoints(start.line).slice(0, start.column).join(""),
    syntax
  ).trim();
  let after = codePoints(end.line).slice(end.column).join("").trim();
  // The braces of a JSX expression that holds only the comment.
  if (before.endsWith("{") && after.startsWith("}")) {
    before = before.slice(0, -1).trim();
    after = after.slice(1).trim();
  }

  const alone = before === "" && after === "";
  // A rule can match the comment's own text, when its id holds the word it
  // looks for, so a comment alone on its lines covers those too.
  const covers = alone
    ? {
        from: start.line,
        to: lastCoveredLine(lines, end.line + 1, syntax),
      }
    : { from: start.line, to: before === "" ? end.line : start.line };
  return {
    ...directive,
    file,
    text,
    start,
    end,
    covers,
    alone,
    parsed,
  };
}

/** Comments inside a Markdown node, by their offset in its text. */
function markdownComments(
  text: string,
  inline: boolean
): Array<{ offset: number; text: string }> {
  // A comment shown in a code span is an example, not a comment.
  const readable = inline
    ? text.replaceAll(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, (span) =>
        span.replaceAll(/[^\n]/g, " ")
      )
    : text;
  return [...readable.matchAll(/<!--[\s\S]*?-->/g)].map((match) => ({
    offset: match.index,
    text: match[0],
  }));
}

const RULE_PREFIX = "taskless-comment-";
const MARKDOWN_INLINE = `${RULE_PREFIX}Markdown-inline`;

function commentRule(id: string, language: string, kinds: readonly string[]) {
  return {
    id,
    language,
    severity: "hint",
    message: "comment",
    rule: { regex: DIRECTIVE, any: kinds.map((kind) => ({ kind })) },
  };
}

/** The ast-grep rules that list every node a directive can be in. */
function commentRules(): string {
  return [
    ...Object.entries(LANGUAGE_COMMENTS)
      .filter(([, { kinds }]) => kinds.length > 0)
      .map(([language, { kinds }]) =>
        commentRule(`${RULE_PREFIX}${language}`, language, kinds)
      ),
    commentRule(`${RULE_PREFIX}Markdown`, "Markdown", ["html_block"]),
    commentRule(MARKDOWN_INLINE, "Markdown", ["inline", "pipe_table_cell"]),
  ]
    .map((entry) => stringify(entry))
    .join("---\n");
}

/**
 * Write the config that lists comments into `directory`, and return its path
 * relative to `cwd`.
 */
async function writeCommentConfig(
  cwd: string,
  directory: string
): Promise<string> {
  const rules = join(directory, "rules");
  await mkdir(rules, { recursive: true });
  await writeFile(join(rules, "comments.yml"), commentRules(), "utf8");
  const config = join(directory, "sgconfig.yml");
  await writeFile(config, stringify({ ruleDirs: ["rules"] }), "utf8");
  return relative(cwd, config);
}

/** Whether a directive is half of a region. */
export function isRegionComment({ form }: Directive): boolean {
  return form === "start" || form === "end";
}

/**
 * What makes a comment read by line the same as one the parser found. Not the
 * column: the parser starts a JSX comment at `/*` and the line reader at its
 * brace.
 */
function lineAndIds({ file, start, form, ids }: IgnoreComment): string {
  return [file, start.line, form, ...ids].join(":");
}

/** A path in the one spelling comments and findings are matched by. */
export function projectPath(cwd: string, file: string): string {
  return relative(cwd, resolve(cwd, file));
}

/** The comments of one run: found by one scan, then by file where needed. */
export interface IgnoreCommentFinder {
  /**
   * Every directive the scan found, plus those in the files `results` name
   * that it did not walk or could not read.
   */
  findFor(results: readonly CheckResult[]): Promise<IgnoreComment[]>;
}

/**
 * Start listing the directives under `paths` (empty is the whole project).
 *
 * The scan starts here, so it runs beside the engines, and is awaited in
 * `findFor`. `directory` is this run's own, for the scan's config.
 */
export function startIgnoreCommentScan(options: {
  cwd: string;
  paths: string[];
  directory: string;
  log?: (text: string) => void;
}): IgnoreCommentFinder {
  const { cwd, paths, directory, log } = options;
  const config = writeCommentConfig(cwd, directory);
  const sources = new Map<string, Promise<string>>();

  /** A project file's text, empty when there is none to read. */
  const read = (file: string): Promise<string> => {
    const known = sources.get(file);
    if (known !== undefined) return known;
    const isOutside = file.startsWith("..") || isAbsolute(file);
    const text = isOutside
      ? Promise.resolve("")
      : readFile(resolve(cwd, file), "utf8").catch(() => "");
    sources.set(file, text);
    return text;
  };

  const scan = async (targets: string[], inspect: boolean) => {
    const { results, reached } = await runAstGrepScan(cwd, targets, {
      configPath: await config,
      inspect,
      ...(log === undefined ? {} : { log }),
    });
    const comments: IgnoreComment[] = [];
    for (const match of results) {
      if (!match.ruleId.startsWith(RULE_PREFIX)) continue;
      const language = match.ruleId.slice(RULE_PREFIX.length).split("-")[0];
      const file = projectPath(cwd, match.file);
      const text = await read(file);
      const source = {
        file,
        lines: text.split(/\r?\n/),
        syntax: LANGUAGE_COMMENTS[language as AstGrepLanguage].syntax,
      };
      const found =
        language === "Markdown"
          ? markdownComments(
              match.matchedText,
              match.ruleId === MARKDOWN_INLINE
            )
          : [{ offset: 0, text: match.matchedText }];
      for (const { offset, text: commentText } of found) {
        const start = advance(
          match.range.start,
          match.matchedText.slice(0, offset)
        );
        const comment = placeComment(source, start, commentText, true);
        if (comment !== undefined) comments.push(comment);
      }
    }
    return { comments, reached: reached ?? [] };
  };

  const walked = scan(paths, false);
  // Awaited in `findFor`; an engine that throws first must not leave this one's
  // failure unhandled.
  walked.catch(() => {});

  return {
    async findFor(results) {
      const { comments } = await walked;
      const withComments = new Set(comments.map(({ file }) => file));

      // Files with a finding that hold the directive somewhere, which the walk
      // did not account for: ignored by git, outside the paths, or unparsed.
      const unaccounted: string[] = [];
      // One hidden half of a region would make the other look unpaired, so a
      // file holding a region is looked at whether or not it has a finding.
      const hidden: string[] = [];
      const withRegions = new Set(
        comments
          .filter((comment) => isRegionComment(comment))
          .map(({ file }) => file)
      );
      const named = new Set(
        results
          .filter(({ about }) => about !== "not-checked")
          .map(({ file }) => projectPath(cwd, file))
      );
      for (const file of new Set([...named, ...withRegions])) {
        const text = await read(file);
        if (!text.includes(DIRECTIVE)) continue;
        // A bare `ast-grep-ignore` hides our comment from the scan as it hides
        // any other match, so a file that has one is read by line too.
        if (text.includes("ast-grep-ignore")) hidden.push(file);
        if (!withComments.has(file)) unaccounted.push(file);
      }

      const again =
        unaccounted.length === 0
          ? { comments: [], reached: [] }
          : await scan(unaccounted, true);
      const reached = new Set(
        again.reached.map((file) => projectPath(cwd, file))
      );
      // Paths that overlap make the scan report a comment twice, and a region's
      // start seen twice reads as one with no end.
      const all = [
        ...new Map(
          [...comments, ...again.comments].map((comment) => [
            `${comment.file}:${String(comment.start.line)}:${String(comment.start.column)}`,
            comment,
          ])
        ).values(),
      ];
      const known = new Set(all.map((comment) => lineAndIds(comment)));
      const byLine = new Set([
        ...hidden,
        ...unaccounted.filter((file) => !reached.has(file)),
      ]);
      for (const file of byLine) {
        for (const comment of readByLine(file, await read(file))) {
          if (!known.has(lineAndIds(comment))) all.push(comment);
        }
      }
      return all;
    },
  };
}

/** The directives of a file no parser read, one line at a time. */
export function readByLine(file: string, text: string): IgnoreComment[] {
  const syntax = commentSyntaxOf(file);
  const lines = text.split(/\r?\n/);
  const openers = [
    ...syntax.block,
    ...syntax.line.map((open) => [open, undefined] as const),
  ];
  const comments: IgnoreComment[] = [];
  for (const [index, line] of lines.entries()) {
    // A line can hold several, such as the end of one region and the start of
    // the next.
    for (let from = 0; line.includes(DIRECTIVE, from); ) {
      let next: { at: number; end: number } | undefined;
      for (const [open, close] of openers) {
        const at = openingBefore(line, open, from);
        if (at === undefined || (next !== undefined && next.at <= at)) continue;
        const closing = close === undefined ? -1 : line.indexOf(close, at);
        next = {
          at,
          end:
            closing === -1 || close === undefined
              ? line.length
              : closing + close.length,
        };
      }
      if (next === undefined) break;
      const comment = placeComment(
        { file, lines, syntax },
        { line: index, column: codePointCount(line.slice(0, next.at)) },
        line.slice(next.at, next.end),
        false
      );
      if (comment !== undefined) comments.push(comment);
      from = next.end;
    }
  }
  return comments;
}

/** Where `open` starts the comment whose first text is the directive. */
function openingBefore(
  line: string,
  open: string,
  from: number
): number | undefined {
  for (
    let at = line.indexOf(open, from);
    at !== -1;
    at = line.indexOf(open, at + 1)
  ) {
    // Right after a quote it is the start of a string, not a comment.
    const isQuoted = /["'`]/.test(line[at - 1] ?? "");
    if (!isQuoted && parseDirective(line.slice(at)) !== undefined) return at;
  }
  return undefined;
}
