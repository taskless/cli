import { isMap, isScalar, parseDocument, Scalar } from "yaml";

/**
 * A notice for each of `keys` whose unquoted value YAML cut short at a comment.
 *
 * ` #` starts a comment after an unquoted value, so `message: Do not add
 * #private fields` loads as `Do not add`, and every engine reports exactly
 * that. A notice and never an error: a trailing comment there is legal, and
 * nothing in the file says whether the author meant one.
 *
 * Read from the source text after the value rather than from the parsed
 * `comment`, because the parser also attaches a comment from a later line to
 * the value above it, and that one dropped nothing.
 *
 * @param source The rule file as written. The caller has already parsed it, so
 * malformed YAML is reported there, and yields nothing here.
 * @param keys The top-level fields whose text a finding shows.
 */
export function findDroppedText(
  source: string,
  keys: readonly string[]
): string[] {
  const { contents } = parseDocument(source);
  if (!isMap(contents)) return [];
  return keys.flatMap((key) => {
    const node: unknown = contents.get(key, true);
    if (!isScalar(node) || node.type !== Scalar.PLAIN || !node.range) return [];
    const [valueStart, valueEnd] = node.range;
    const dropped = /^[\t ]*(#.*)/.exec(source.slice(valueEnd))?.[1]?.trimEnd();
    if (dropped === undefined) return [];
    const text = source.slice(valueStart, valueEnd).replaceAll(/\s+/g, " ");
    const kept = text === "" ? "Nothing" : `Only "${text}"`;
    return [
      `${key}: is cut short at an unquoted \` #\`, which starts a YAML comment. ` +
        `${kept} is kept, and "${dropped}" is dropped. ` +
        `Quote the whole value to keep it.`,
    ];
  });
}
