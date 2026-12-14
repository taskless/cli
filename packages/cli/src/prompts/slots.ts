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
 * marker's indentation. They are found outside fenced blocks only, may not
 * nest, and each name appears once per recipe. A malformed marker throws when
 * the recipe is loaded, which every test that renders one does, so it cannot
 * ship.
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
}

/**
 * Every slot in a text, in order. Throws on a marker that is malformed, nested,
 * unclosed, or a repeated name. `where` prefixes the error with the file.
 */
export function findSlots(text: string, where: string): Slot[] {
  const lines = text.split("\n");
  const slots: Slot[] = [];
  let current: Omit<Slot, "close"> | undefined;
  let inFence = false;
  const fail = (index: number, message: string): never => {
    throw new Error(`${where}:${String(index + 1)}: ${message}`);
  };
  for (const [index, line] of lines.entries()) {
    if (FENCE.test(line)) inFence = !inFence;
    if (inFence) continue;
    const open = OPEN.exec(line);
    if (open !== null) {
      if (current !== undefined) {
        fail(index, `slot "${current.name}" is still open; slots do not nest`);
      }
      const name = open[2] ?? "";
      if (slots.some((slot) => slot.name === name)) {
        fail(index, `slot "${name}" appears twice`);
      }
      current = { name, open: index, indent: open[1] ?? "" };
      continue;
    }
    if (CLOSE.test(line)) {
      if (current === undefined)
        fail(index, "closing slot marker with no open slot");
      else {
        slots.push({ ...current, close: index });
        current = undefined;
      }
      continue;
    }
    if (ANY_MARKER.test(line)) {
      fail(
        index,
        'malformed slot marker; write "<!-- slot: <name> -->" and "<!-- /slot -->" on lines of their own'
      );
    }
  }
  if (current !== undefined) {
    fail(current.open, `slot "${current.name}" is never closed`);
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

/** Each slot's name and its text as the function form would receive it. */
export function slotTexts(
  text: string,
  where: string
): Array<{ name: string; text: string }> {
  const lines = text.split("\n");
  return findSlots(text, where).map(({ name, open, close, indent }) => {
    const body = lines.slice(open + 1, close);
    return { name, text: unshape(body, shapeOf(body, indent)) };
  });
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
  const names = new Set(found.map(({ name }) => name));
  for (const name of Object.keys(slots ?? {})) {
    if (!names.has(name)) {
      const known = [...names].join(", ") || "(none)";
      throw new Error(`${where} has no slot "${name}". Its slots: ${known}.`);
    }
  }
  if (found.length === 0) return text;

  const lines = text.split("\n");
  const output: string[] = [];
  let cursor = 0;
  for (const { name, open, close, indent } of found) {
    output.push(...lines.slice(cursor, open));
    const body = lines.slice(open + 1, close);
    const content = slots?.[name];
    if (content === undefined) {
      output.push(...body);
    } else {
      const shape = shapeOf(body, indent);
      const replacement =
        typeof content === "function" ? content(unshape(body, shape)) : content;
      if (replacement.trim() === "") {
        let next = close + 1;
        while (next < lines.length && lines[next]?.trim() === "") next += 1;
        const nextLine = lines[next];
        if (
          output.at(-1)?.startsWith("## ") === true &&
          (nextLine === undefined || nextLine.startsWith("## "))
        ) {
          // The passage was a section's whole body. A heading with nothing
          // under it is not a section, so it goes too, along with the blank
          // lines that followed the passage; the blank line before the
          // heading now separates the sections either side.
          output.pop();
          cursor = next;
          continue;
        }
        if (output.at(-1) === "" && lines[close + 1] === "") {
          // A removed passage between two blank lines would leave both; keep one.
          output.pop();
        }
      } else {
        output.push(...reshape(replacement, shape));
      }
    }
    cursor = close + 1;
  }
  output.push(...lines.slice(cursor));
  return output.join("\n");
}
