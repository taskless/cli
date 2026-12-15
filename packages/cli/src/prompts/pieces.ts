/**
 * Pieces: the named parts of an agent recipe.
 *
 * A recipe is a markdown document, and everything the CLI says is written out
 * in it. Four things in it carry a name, and each named thing is a piece:
 *
 * - `header`, the `# Topic: …` block it opens with;
 * - every `## ` section, named for its heading (`## Reading kinds` is
 *   `readingKinds`);
 * - a slot, any passage an author wrapped in two marker lines:
 *
 *   ```
 *   <!-- slot: learnFormat -->
 *   1. **Learn the ast-grep rule format** from the upstream reference, …
 *   <!-- /slot -->
 *   ```
 *
 * - an include, `<!-- include: caseSources -->`, which prints
 *   `src/agent/shared/caseSources.md` where it stands and is a slot by that
 *   name ({@link expandIncludes}).
 *
 * Pieces nest the way the document does: a slot belongs to the section or the
 * slot around it. A host addresses one by its place, with an object that has
 * the same shape (`{ fixtures: { caseSources: { caseLinters: "" } } }`), so a
 * name only has to be unique among its siblings.
 *
 * Every rendering removes the markers. A host gives a piece a string to
 * replace it, a function to transform the recipe's own text, or an object to
 * leave it and go inside. An empty result removes it.
 *
 * **A slot over a numbered step keeps its number.** The host's text replaces
 * what follows the number and is indented under it, so a host writes the step
 * and the recipe's "go to step 8" stays true. **A section keeps its heading**
 * the same way, and loses it only when nothing is left beneath.
 *
 * Markers are whole lines outside fenced blocks, indented as deep as the
 * passage they wrap. A malformed one throws when the recipe is loaded, which
 * every test that renders one does, so it cannot ship.
 *
 * Pure string work: this module is part of the graph `@taskless/cli/prompts`
 * publishes, so it may not read the filesystem, the environment or `process`.
 */

/** What replaces one piece: text, or a function from the recipe's own text. */
export type PieceContent = string | ((original: string) => string);

/**
 * The pieces a host supplies, in the shape of the recipe. An object value
 * leaves that piece in place and addresses the pieces inside it.
 */
export interface Pieces {
  readonly [name: string]: PieceContent | Pieces;
}

/** The names of a recipe's pieces, nested as the recipe nests them. */
export interface PieceMap {
  [name: string]: PieceMap;
}

const NAME = String.raw`([a-z][A-Za-z\d]*)`;
/** The opening marker: `<!-- slot: <name> -->`. */
const OPEN = new RegExp(String.raw`^(\s*)<!--\s*slot:\s*${NAME}\s*-->\s*$`);
/** The closing marker. */
const CLOSE = /^\s*<!--\s*\/slot\s*-->\s*$/;
/** An include, alone on its line. */
const INCLUDE = new RegExp(
  String.raw`^(\s*)<!--\s*include:\s*${NAME}\s*-->\s*$`
);
/** Anything that looks like one of the markers, to refuse a malformed one. */
const ANY_MARKER = /<!--\s*(?:\/?slot|include)\b/;
/** A fence opener or closer, indented or not, as the recipes write them. */
const FENCE = /^\s*(?:```|~~~)/;
/** The first line of every recipe. Shared files have none. */
const HEADER = "# Topic:";
/** The opening of a section heading. Deeper headings stay inside a section. */
const SECTION = "## ";
/**
 * A numbered step's marker, after the item's indentation. Only a numbered
 * item keeps its marker: a slot over a bullet is the whole bullet, and the
 * host writes its own.
 */
const LIST_ITEM = /^\d+\.[ ]+/;

/**
 * The name a section is addressed by as a piece, from the slug its links and
 * `agent --section` use: `reading-kinds` is `readingKinds`.
 */
export function pieceName(slug: string): string {
  return slug.replaceAll(/-([a-z\d])/g, (_match, letter: string) =>
    letter.toUpperCase()
  );
}

/**
 * Put each shared file where a recipe includes it, as a slot by its name and
 * indented as deep as the marker. Done when a recipe is loaded, so everything
 * past this point sees slots alone. A shared file may carry slots of its own
 * but may not include another.
 */
export function expandIncludes(
  source: string,
  shared: ReadonlyMap<string, string>,
  where: string
): string {
  let inFence = false;
  return source
    .split("\n")
    .flatMap((line, index) => {
      if (FENCE.test(line)) inFence = !inFence;
      const include = inFence ? null : INCLUDE.exec(line);
      if (include === null) return [line];
      const indent = include[1] ?? "";
      const name = include[2] ?? "";
      const content = shared.get(name);
      if (content === undefined) {
        throw new Error(
          `${where}:${String(index + 1)}: no shared file "${name}". There are: ${[...shared.keys()].join(", ")}.`
        );
      }
      return [
        `${indent}<!-- slot: ${name} -->`,
        ...content
          .trimEnd()
          .split("\n")
          .map((text) => (text === "" ? "" : indent + text)),
        `${indent}<!-- /slot -->`,
      ];
    })
    .join("\n");
}

/** One piece found in a text, by line index. `end` indexes are exclusive. */
interface PieceNode {
  name: string;
  kind: "header" | "section" | "slot";
  /** Everything the piece occupies: markers or heading, and for a section the blank lines up to the next. */
  start: number;
  end: number;
  /** What the host replaces. */
  bodyStart: number;
  bodyEnd: number;
  /** A slot's opening indentation. */
  indent: string;
  children: PieceNode[];
}

const isBlank = (line: string | undefined): boolean =>
  line === undefined || line.trim() === "";

/**
 * Every piece in a text, nested. Throws on a marker that is malformed,
 * unclosed or crosses a section boundary, and on two siblings with one name.
 * `where` prefixes the error with the file.
 */
export function parsePieces(
  text: string,
  where: string,
  slugOf: (heading: string) => string
): PieceNode[] {
  const lines = text.split("\n");
  const root: PieceNode[] = [];
  const open: PieceNode[] = [];
  let section: PieceNode | undefined;
  let inFence = false;
  const fail = (index: number, message: string): never => {
    throw new Error(`${where}:${String(index + 1)}: ${message}`);
  };
  const add = (node: PieceNode): void => {
    const siblings =
      node.kind === "slot"
        ? ((open.at(-1) ?? section)?.children ?? root)
        : root;
    if (siblings.some(({ name }) => name === node.name)) {
      fail(node.start, `two pieces here are named "${node.name}"`);
    }
    siblings.push(node);
  };
  const closeSection = (end: number): void => {
    if (section === undefined) return;
    section.end = end;
    section.bodyEnd = end;
    while (section.bodyEnd > section.start + 1) {
      if (!isBlank(lines[section.bodyEnd - 1])) break;
      section.bodyEnd -= 1;
    }
    section.bodyStart = section.start + 1;
    while (section.bodyStart < section.bodyEnd) {
      if (!isBlank(lines[section.bodyStart])) break;
      section.bodyStart += 1;
    }
  };

  if (lines[0]?.startsWith(HEADER) === true) {
    const blank = lines.indexOf("");
    const end = blank === -1 ? lines.length : blank;
    add({
      name: "header",
      kind: "header",
      start: 0,
      end,
      bodyStart: 0,
      bodyEnd: end,
      indent: "",
      children: [],
    });
  }
  for (const [index, line] of lines.entries()) {
    if (FENCE.test(line)) inFence = !inFence;
    if (inFence) continue;
    if (line.startsWith(SECTION)) {
      const unclosed = open.at(-1);
      if (unclosed !== undefined) {
        fail(
          index,
          `slot "${unclosed.name}" is still open at a section heading`
        );
      }
      closeSection(index);
      section = {
        name: pieceName(slugOf(line.slice(SECTION.length).trim())),
        kind: "section",
        start: index,
        end: index,
        bodyStart: index,
        bodyEnd: index,
        indent: "",
        children: [],
      };
      add(section);
      continue;
    }
    const opening = OPEN.exec(line);
    if (opening !== null) {
      const slot: PieceNode = {
        name: opening[2] ?? "",
        kind: "slot",
        start: index,
        end: index,
        bodyStart: index + 1,
        bodyEnd: index,
        indent: opening[1] ?? "",
        children: [],
      };
      add(slot);
      open.push(slot);
      continue;
    }
    if (CLOSE.test(line)) {
      const slot = open.pop();
      if (slot === undefined) {
        fail(index, "closing slot marker with no open slot");
      } else {
        slot.bodyEnd = index;
        slot.end = index + 1;
      }
      continue;
    }
    if (ANY_MARKER.test(line)) {
      fail(
        index,
        'malformed marker; write "<!-- slot: <name> -->", "<!-- /slot -->" or "<!-- include: <name> -->" on a line of its own'
      );
    }
  }
  const unclosed = open.at(-1);
  if (unclosed !== undefined) {
    fail(unclosed.start, `slot "${unclosed.name}" is never closed`);
  }
  closeSection(lines.length);
  return root;
}

/** The names of some pieces and of those inside them. */
export function pieceMap(nodes: readonly PieceNode[]): PieceMap {
  return Object.fromEntries(
    nodes.map(({ name, children }) => [name, pieceMap(children)])
  );
}

/** The error for a name that is not there, listing the ones that are. */
function unknownPiece(
  where: string,
  path: readonly string[],
  name: string,
  nodes: readonly PieceNode[]
): Error {
  const place =
    path.length === 0 ? where : `${where}, inside ${path.join("/")},`;
  const known = nodes.map((node) => node.name).join(", ") || "(none)";
  return new Error(`${place} has no piece "${name}". It has: ${known}.`);
}

/**
 * Throw on a name the recipe does not carry at that place. A host that
 * addresses a piece the recipe has moved or renamed must hear about it, not
 * have its text ignored.
 */
export function checkPieces(
  pieces: Pieces,
  nodes: readonly PieceNode[],
  where: string,
  path: readonly string[] = []
): void {
  for (const [name, value] of Object.entries(pieces)) {
    const node = nodes.find((candidate) => candidate.name === name);
    if (node === undefined) throw unknownPiece(where, path, name, nodes);
    if (typeof value === "object") {
      checkPieces(value, node.children, where, [...path, name]);
    }
  }
}

/** How a piece's lines sit in the recipe: the prefix of its first line, and of the rest. */
interface Shape {
  first: string;
  rest: string;
}

function shapeOf(node: PieceNode, body: readonly string[]): Shape {
  const { indent } = node;
  const firstLine = body.find((line) => !isBlank(line)) ?? "";
  const item =
    node.kind === "slot" && firstLine.startsWith(indent)
      ? LIST_ITEM.exec(firstLine.slice(indent.length))
      : null;
  if (item === null) return { first: indent, rest: indent };
  return {
    first: indent + item[0],
    rest: indent + " ".repeat(item[0].length),
  };
}

/** The piece's text as a host sees it: no list marker, no indentation. */
function unshape(body: readonly string[], shape: Shape): string {
  let seenFirst = false;
  return body
    .map((line) => {
      if (isBlank(line)) return "";
      const prefix = seenFirst ? shape.rest : shape.first;
      seenFirst = true;
      return line.startsWith(prefix)
        ? line.slice(prefix.length)
        : line.trimStart();
    })
    .join("\n");
}

/** A host's text, placed where the piece's lines were. */
function reshape(text: string, shape: Shape): string[] {
  let seenFirst = false;
  return text.split("\n").map((line) => {
    if (isBlank(line)) return "";
    const prefix = seenFirst ? shape.rest : shape.first;
    seenFirst = true;
    return prefix + line;
  });
}

/** The pieces to fill inside one, from a value that may address it whole. */
function inside(value: PieceContent | Pieces | undefined): Pieces {
  return typeof value === "object" ? value : {};
}

/**
 * `lines[from, to)` with its markers removed and each supplied piece in place.
 *
 * `base` is what the package itself supplies (the linter pieces a scan ruled
 * out); a host's value for the same piece wins.
 */
function fill(
  lines: readonly string[],
  from: number,
  to: number,
  nodes: readonly PieceNode[],
  pieces: Pieces,
  base: Pieces
): string[] {
  const output: string[] = [];
  let cursor = from;
  for (const node of nodes) {
    output.push(...lines.slice(cursor, node.start));
    cursor = node.end;
    const value = pieces[node.name] ?? base[node.name];
    let body = fill(
      lines,
      node.bodyStart,
      node.bodyEnd,
      node.children,
      inside(pieces[node.name]),
      inside(base[node.name])
    );
    if (typeof value === "string" || typeof value === "function") {
      const shape = shapeOf(node, body);
      body = reshape(
        typeof value === "function" ? value(unshape(body, shape)) : value,
        shape
      );
    }
    const removed = body.every((line) => isBlank(line));
    if (node.kind === "section") {
      // A heading with nothing under it is not a section, so it goes too.
      if (removed && node.bodyEnd > node.bodyStart) continue;
      output.push(
        ...lines.slice(node.start, node.bodyStart),
        ...body,
        ...lines.slice(node.bodyEnd, node.end)
      );
      continue;
    }
    if (!removed) {
      output.push(...body);
      continue;
    }
    // The blank lines either side of a removed passage would both stay, and
    // one at the edge of the text around it separates nothing.
    const blankBefore = output.length === 0 || output.at(-1) === "";
    if (blankBefore && cursor < to && lines[cursor] === "") cursor += 1;
    else if (cursor === to && output.at(-1) === "") output.pop();
  }
  output.push(...lines.slice(cursor, to));
  return output;
}

/** A text with its markers removed and the supplied pieces in place. */
export function applyPieces(
  text: string,
  nodes: readonly PieceNode[],
  pieces: Pieces = {},
  base: Pieces = {}
): string {
  const lines = text.split("\n");
  return fill(lines, 0, lines.length, nodes, pieces, base).join("\n");
}

/**
 * One piece's text, by its path (`fixtures/caseSources`): what a function for
 * it would receive, without its step number, heading or indentation.
 */
export function pieceText(
  text: string,
  nodes: readonly PieceNode[],
  path: string,
  where: string
): string {
  const names = path.split("/");
  let siblings = nodes;
  let found: PieceNode | undefined;
  for (const [depth, name] of names.entries()) {
    found = siblings.find((node) => node.name === name);
    if (found === undefined) {
      throw unknownPiece(where, names.slice(0, depth), name, siblings);
    }
    siblings = found.children;
  }
  if (found === undefined) return "";
  const body = fill(
    text.split("\n"),
    found.bodyStart,
    found.bodyEnd,
    found.children,
    {},
    {}
  );
  return unshape(body, shapeOf(found, body));
}
