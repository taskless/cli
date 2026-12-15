/**
 * Named extension points ("slots") in agent recipes.
 *
 * A recipe marks a passage a host may want to supply itself, such as how the
 * rule format is learned, where the cases come from, or how the output is
 * written and checked, by wrapping it in two marker lines:
 *
 * ```
 * <!-- slot: learn-format -->
 * 1. **Learn the ast-grep rule format** from the upstream reference, …
 * <!-- /slot -->
 * ```
 *
 * Every rendering removes the markers, so a recipe rendered with no slots is
 * byte-identical to the same recipe without them. A host that passes
 * `slots: { "learn-format": … }` replaces the passage: with a string, or with
 * a function that receives the recipe's own text and returns what to print
 * (to extend it, or to edit one sentence of it). An empty result removes the
 * passage entirely.
 *
 * **A slot over a numbered step keeps its number.** When a slot's first line
 * is a list item (`1. …`), the host's text replaces what follows the number,
 * and its continuation lines are indented under the item. So a host writes
 * the step, not the list syntax, and the recipe's "go to step 8" stays true.
 * The function form receives the step in the same shape, without its number
 * and with the indentation removed, so returning the input unchanged renders
 * the recipe's own text.
 *
 * Markers are whole lines, indented as deep as the passage they wrap; a slot
 * inside an indented block gets the same treatment, measured from the opening
 * marker's indentation. They are found outside fenced blocks only, and each
 * name appears once per recipe. A malformed marker throws when the recipe is
 * loaded, which every test that renders one does, so it cannot ship.
 *
 * **Slots may nest**, so a host can replace one bullet of a passage or the
 * whole of it (`case-linters` inside `case-sources`). Inner slots are filled
 * first: an outer slot's function receives the passage with them filled, and
 * an outer string replaces the passage whatever they held.
 *
 * Pure string work, like the rest of `src/prompts/`: this module is part of
 * the graph `@taskless/cli/prompts` publishes.
 */

/** What a host supplies for one slot. */
export type SlotContent = string | ((original: string) => string);

/** The opening marker: `<!-- slot: <name> -->`. */
const OPEN = /^(\s*)<!--\s*slot:\s*([a-z][a-z\d-]*)\s*-->\s*$/;
/** The closing marker. */
const CLOSE = /^\s*<!--\s*\/slot\s*-->\s*$/;
/** Anything that looks like a slot marker, to refuse a malformed one. */
const ANY_MARKER = /<!--\s*\/?slot\b/;
/** A fence opener or closer, as `./sections.ts` reads them. */
const FENCE = /^\s*(?:```|~~~)/;
/**
 * A numbered step's marker, after the item's indentation. Only a numbered
 * item keeps its marker: a slot over a bulleted list is the whole list, and
 * the host writes its own bullets.
 */
const LIST_ITEM = /^\d+\.[ ]+/;

/** One slot found in a text. */
export interface Slot {
  name: string;
  /** Line index of the opening marker. */
  open: number;
  /** Line index of the closing marker. */
  close: number;
  /** The opening marker's indentation. */
  indent: string;
  /** The slots nested inside this one, in order. */
  children: Slot[];
}

/**
 * Every top-level slot in a text, in order, each carrying the slots nested in
 * it. Throws on a marker that is malformed or unclosed, or a repeated name. `where` prefixes the error with the file.
 */
export function findSlots(text: string, where: string): Slot[] {
  const lines = text.split("\n");
  const slots: Slot[] = [];
  const names = new Set<string>();
  const stack: Slot[] = [];
  let inFence = false;
  const fail = (index: number, message: string): never => {
    throw new Error(`${where}:${String(index + 1)}: ${message}`);
  };
  for (const [index, line] of lines.entries()) {
    if (FENCE.test(line)) inFence = !inFence;
    if (inFence) continue;
    const open = OPEN.exec(line);
    if (open !== null) {
      const name = open[2] ?? "";
      if (names.has(name)) fail(index, `slot "${name}" appears twice`);
      names.add(name);
      const slot: Slot = {
        name,
        open: index,
        close: -1,
        indent: open[1] ?? "",
        children: [],
      };
      (stack.at(-1)?.children ?? slots).push(slot);
      stack.push(slot);
      continue;
    }
    if (CLOSE.test(line)) {
      const slot = stack.pop();
      if (slot === undefined)
        fail(index, "closing slot marker with no open slot");
      else slot.close = index;
      continue;
    }
    if (ANY_MARKER.test(line)) {
      fail(
        index,
        'malformed slot marker; write "<!-- slot: <name> -->" and "<!-- /slot -->" on lines of their own'
      );
    }
  }
  const unclosed = stack.at(-1);
  if (unclosed !== undefined) {
    fail(unclosed.open, `slot "${unclosed.name}" is never closed`);
  }
  return slots;
}

/** How a slot's lines sit in the recipe: the prefix of its first line, and of the rest. */
interface Shape {
  first: string;
  rest: string;
}

function shapeOf(body: string[], indent: string): Shape {
  const firstLine = body.find((line) => line.trim() !== "") ?? "";
  const item = firstLine.startsWith(indent)
    ? LIST_ITEM.exec(firstLine.slice(indent.length))
    : null;
  if (item === null) return { first: indent, rest: indent };
  return {
    first: indent + item[0],
    rest: indent + " ".repeat(item[0].length),
  };
}

/** The slot's text as a host sees it: no list marker, no indentation. */
function unshape(body: string[], shape: Shape): string {
  let seenFirst = false;
  return body
    .map((line) => {
      if (line.trim() === "") return "";
      const prefix = seenFirst ? shape.rest : shape.first;
      seenFirst = true;
      return line.startsWith(prefix)
        ? line.slice(prefix.length)
        : line.trimStart();
    })
    .join("\n");
}

/** A host's text, placed where the slot's lines were. */
function reshape(text: string, shape: Shape): string[] {
  let seenFirst = false;
  return text.split("\n").map((line) => {
    if (line.trim() === "") return "";
    const prefix = seenFirst ? shape.rest : shape.first;
    seenFirst = true;
    return prefix + line;
  });
}

/** A slot and every slot nested in it, outermost first. */
function flatten(slots: Slot[]): Slot[] {
  return slots.flatMap((slot) => [slot, ...flatten(slot.children)]);
}

/** Each slot's name and its text as the function form would receive it. */
export function slotTexts(
  text: string,
  where: string
): Array<{ name: string; text: string }> {
  const lines = text.split("\n");
  return flatten(findSlots(text, where)).map((slot) => {
    const body = fill(lines, slot.open + 1, slot.close, slot.children, {});
    return { name: slot.name, text: unshape(body, shapeOf(body, slot.indent)) };
  });
}

/** The index of the last line that is not blank, or -1. */
function lastFilled(lines: string[]): number {
  return lines.findLastIndex((line) => line.trim() !== "");
}

/**
 * `lines[from, to)` with the markers of `slots` removed and each passage the
 * host supplied put in its place.
 */
function fill(
  lines: string[],
  from: number,
  to: number,
  slots: Slot[],
  contents: Readonly<Record<string, SlotContent>>
): string[] {
  const output: string[] = [];
  let cursor = from;
  for (const { name, open, close, indent, children } of slots) {
    output.push(...lines.slice(cursor, open));
    cursor = close + 1;
    const body = fill(lines, open + 1, close, children, contents);
    const content = contents[name];
    if (content === undefined) {
      output.push(...body);
      continue;
    }
    const shape = shapeOf(body, indent);
    const replacement =
      typeof content === "function" ? content(unshape(body, shape)) : content;
    if (replacement.trim() !== "") {
      output.push(...reshape(replacement, shape));
      continue;
    }
    let next = cursor;
    while (next < lines.length && lines[next]?.trim() === "") next += 1;
    const nextLine = lines[next];
    const heading = lastFilled(output);
    if (
      output[heading]?.startsWith("## ") === true &&
      (nextLine === undefined || nextLine.startsWith("## "))
    ) {
      // Nothing is left of the section's body. A heading with nothing under
      // it is not a section, so it goes too, along with the blank lines that
      // followed the passage; the blank line before the heading now separates
      // the sections either side.
      output.length = heading;
      cursor = next;
    } else if (output.at(-1) === "" && lines[cursor] === "") {
      // A removed passage between two blank lines would leave both; keep one.
      output.pop();
    }
  }
  output.push(...lines.slice(cursor, to));
  return output;
}

/**
 * Remove every slot marker, substituting the passages `slots` supplies.
 *
 * With no `slots` this only removes the markers, which is what makes the
 * default rendering byte-identical to a recipe without them. A name in
 * `slots` the text does not carry throws: a host that targets a slot the
 * recipe has renamed or dropped must hear about it, not have its text
 * silently ignored.
 */
export function applySlots(
  text: string,
  slots: Readonly<Record<string, SlotContent>> | undefined,
  where: string
): string {
  const found = findSlots(text, where);
  const names = new Set(flatten(found).map(({ name }) => name));
  for (const name of Object.keys(slots ?? {})) {
    if (!names.has(name)) {
      const known = [...names].join(", ") || "(none)";
      throw new Error(`${where} has no slot "${name}". Its slots: ${known}.`);
    }
  }
  const lines = text.split("\n");
  return fill(lines, 0, lines.length, found, slots ?? {}).join("\n");
}
