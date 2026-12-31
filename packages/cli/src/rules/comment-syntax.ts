import { basename, extname } from "node:path";

import type { AstGrepLanguage } from "./capabilities";

/** How comments are written in one kind of file. */
export interface CommentSyntax {
  /** Markers that open a comment running to the end of the line. */
  line: readonly string[];
  /** Pairs that open and close a comment. */
  block: ReadonlyArray<readonly [open: string, close: string]>;
  /** The format needs a blank line after a comment, so one is skipped. */
  blankAfter?: true;
}

const C_BLOCK = ["/*", "*/"] as const;
const JSX_BLOCK = ["{/*", "*/}"] as const;
const MARKUP_BLOCK = ["<!--", "-->"] as const;

const C_LIKE: CommentSyntax = { line: ["//"], block: [C_BLOCK] };
const JSX: CommentSyntax = { line: ["//"], block: [JSX_BLOCK, C_BLOCK] };
const HASH: CommentSyntax = { line: ["#"], block: [] };
const MARKUP: CommentSyntax = { line: [], block: [MARKUP_BLOCK] };
const COMPONENT: CommentSyntax = {
  line: ["//"],
  block: [MARKUP_BLOCK, JSX_BLOCK, C_BLOCK],
};
const NONE: CommentSyntax = { line: [], block: [] };

/** One language ast-grep parses: its comment nodes, and how they are written. */
interface LanguageComments {
  /**
   * The node kinds that are comments. Empty for Markdown, whose grammar has
   * none: its comments are read out of the text of other nodes.
   */
  kinds: readonly string[];
  syntax: CommentSyntax;
}

const comment = (syntax: CommentSyntax): LanguageComments => ({
  kinds: ["comment"],
  syntax,
});

/**
 * Comments in every language ast-grep parses. The kinds are measured against
 * the pinned binary and pinned by `ignore-comments.test.ts`: a kind a grammar
 * does not have fails the whole scan, and a renamed one would silently stop
 * finding that language's comments.
 */
export const LANGUAGE_COMMENTS: Record<AstGrepLanguage, LanguageComments> = {
  Bash: comment(HASH),
  C: comment(C_LIKE),
  Cpp: comment(C_LIKE),
  CSharp: comment(C_LIKE),
  // `//` is a comment in SCSS, which ast-grep parses as CSS.
  Css: { kinds: ["comment", "js_comment"], syntax: C_LIKE },
  Dart: {
    kinds: [
      "comment",
      "block_comment",
      "documentation_comment",
      "documentation_block_comment",
    ],
    syntax: C_LIKE,
  },
  Elixir: comment(HASH),
  Go: comment(C_LIKE),
  Haskell: {
    kinds: ["comment", "haddock"],
    syntax: { line: ["--"], block: [["{-", "-}"]] },
  },
  Hcl: comment({ line: ["#", "//"], block: [C_BLOCK] }),
  Html: comment(MARKUP),
  Java: { kinds: ["line_comment", "block_comment"], syntax: C_LIKE },
  JavaScript: comment(JSX),
  Json: comment(C_LIKE),
  Kotlin: { kinds: ["line_comment", "multiline_comment"], syntax: C_LIKE },
  Lua: comment({ line: ["--"], block: [["--[[", "]]"]] }),
  Markdown: { kinds: [], syntax: MARKUP },
  Nix: comment({ line: ["#"], block: [C_BLOCK] }),
  Php: comment({ line: ["//", "#"], block: [C_BLOCK] }),
  Python: comment(HASH),
  Ruby: comment(HASH),
  Rust: { kinds: ["line_comment", "block_comment"], syntax: C_LIKE },
  Scala: { kinds: ["comment", "block_comment"], syntax: C_LIKE },
  Solidity: comment(C_LIKE),
  Swift: { kinds: ["comment", "multiline_comment"], syntax: C_LIKE },
  Tsx: comment(JSX),
  TypeScript: comment(JSX),
  Yaml: comment(HASH),
  Zig: comment({ line: ["//"], block: [] }),
};

/** An extension nothing below lists: the two most common line comments. */
const UNKNOWN: CommentSyntax = { line: ["#", "//"], block: [] };

const EXTENSION_GROUPS: ReadonlyArray<readonly [CommentSyntax, string]> = [
  [NONE, "txt text csv tsv log lock json"],
  [HASH, "toml env conf cfg properties org r pl pm ps1 graphql gql"],
  [{ line: ["#", ";"], block: [] }, "ini"],
  [C_LIKE, "scss less sass proto prisma groovy gradle jsonc json5 fs typ"],
  [{ line: ["//"], block: [] }, "adoc asc asciidoc"],
  [{ line: [".."], block: [], blankAfter: true }, "rst rest"],
  [{ line: ["%"], block: [] }, "tex latex erl hrl"],
  [{ line: [";"], block: [] }, "clj cljs cljc edn el lisp scm"],
  [{ line: ["--"], block: [C_BLOCK] }, "sql"],
  [{ line: [], block: [["(*", "*)"]] }, "ml mli"],
  [{ line: [], block: [JSX_BLOCK, MARKUP_BLOCK] }, "mdx"],
  [COMPONENT, "vue svelte astro"],
  [MARKUP, "xml svg xsl xslt xsd dita plist md markdown html htm"],
  // Parsed by ast-grep, and read line by line only where its scan cannot see
  // them (see `ignore-comments.ts`).
  [JSX, "js jsx mjs cjs ts tsx mts cts"],
  [C_LIKE, "c h cc cpp hpp cs css dart go java kt kts rs scala sol swift zig"],
  [HASH, "py rb sh bash zsh yml yaml ex exs"],
  [LANGUAGE_COMMENTS.Lua.syntax, "lua"],
  [LANGUAGE_COMMENTS.Haskell.syntax, "hs"],
  [LANGUAGE_COMMENTS.Hcl.syntax, "hcl tf tfvars"],
  [LANGUAGE_COMMENTS.Nix.syntax, "nix"],
  [LANGUAGE_COMMENTS.Php.syntax, "php"],
];

const BY_EXTENSION = new Map(
  EXTENSION_GROUPS.flatMap(([syntax, extensions]) =>
    extensions.split(" ").map((extension) => [extension, syntax] as const)
  )
);

/** The comment syntax of a file read line by line, from its name alone. */
export function commentSyntaxOf(file: string): CommentSyntax {
  const extension = extname(basename(file)).slice(1).toLowerCase();
  return BY_EXTENSION.get(extension) ?? UNKNOWN;
}

/**
 * The line after the comment that starts on `index`, or `undefined` when that
 * line holds anything besides a comment.
 */
export function lineAfterComment(
  lines: readonly string[],
  index: number,
  syntax: CommentSyntax
): number | undefined {
  const text = withoutQuoteMarkers(lines[index] ?? "", syntax).trim();
  for (const [open, close] of syntax.block) {
    if (!text.startsWith(open)) continue;
    let rest = text.slice(open.length);
    for (let line = index; line < lines.length; ) {
      const end = rest.indexOf(close);
      if (end !== -1) {
        return rest.slice(end + close.length).trim() === ""
          ? line + 1
          : undefined;
      }
      line++;
      rest = lines[line] ?? "";
    }
    return undefined;
  }
  // `#[...]` is an attribute in PHP, the one language here that has both.
  const isAttribute = syntax.line.length > 1 && text.startsWith("#[");
  return !isAttribute && syntax.line.some((open) => text.startsWith(open))
    ? index + 1
    : undefined;
}

/** A line of markup without the `>` markers of the block quote it is in. */
export function withoutQuoteMarkers(
  line: string,
  syntax: CommentSyntax
): string {
  return syntax === MARKUP ? line.replace(/^[\s>]*(?=<!--|$)/, "") : line;
}
