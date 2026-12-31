import { isRegionComment, type IgnoreComment } from "./ignore-comments";

/** Why half of a region has no other half. */
export type RegionProblem =
  | {
      kind: "no-end";
      /** The line of the next start for the same id, when that is why. */
      restartedAt?: number;
    }
  | { kind: "no-start" };

/** The lines a region covers, both included. Empty when `to` is below `from`. */
interface RegionLines {
  from: number;
  to: number;
}

export interface PairedRegions {
  /** By start comment, then rule id. */
  regions: ReadonlyMap<IgnoreComment, ReadonlyMap<string, RegionLines>>;
  /** The halves that do nothing, by comment, then rule id. */
  unpaired: ReadonlyMap<IgnoreComment, ReadonlyMap<string, RegionProblem>>;
}

/**
 * Pair the `taskless-ignore-start` and `taskless-ignore-end` comments of each
 * file, one rule id at a time (taskless/cli#796).
 *
 * An end closes the nearest start above it. A second start while one is open
 * therefore leaves the first without an end, and covering nothing: a forgotten
 * end must not hide the lines up to the next region's.
 */
export function pairRegions(comments: readonly IgnoreComment[]): PairedRegions {
  const regions = new Map<IgnoreComment, Map<string, RegionLines>>();
  const unpaired = new Map<IgnoreComment, Map<string, RegionProblem>>();
  const open = new Map<string, { id: string; start: IgnoreComment }>();
  const inOrder = comments
    .filter((comment) => isRegionComment(comment))
    .toSorted(
      (a, b) => a.start.line - b.start.line || a.start.column - b.start.column
    );

  for (const comment of inOrder) {
    for (const id of new Set(comment.ids)) {
      const key = `${id}:${comment.file}`;
      const opened = open.get(key)?.start;
      if (comment.form === "start") {
        if (opened !== undefined) {
          record(unpaired, opened, id, {
            kind: "no-end",
            restartedAt: comment.start.line,
          });
        }
        open.set(key, { id, start: comment });
      } else if (opened === undefined) {
        record(unpaired, comment, id, { kind: "no-start" });
      } else {
        record(regions, opened, id, linesBetween(opened, comment));
        open.delete(key);
      }
    }
  }
  for (const { id, start } of open.values()) {
    record(unpaired, start, id, { kind: "no-end" });
  }
  return { regions, unpaired };
}

/**
 * The lines from one comment to the other. A comment's own lines count only
 * when nothing else is on them, so code before a start or after an end stays
 * reported.
 */
function linesBetween(start: IgnoreComment, end: IgnoreComment): RegionLines {
  return {
    from: start.alone ? start.start.line : start.end.line + 1,
    to: end.alone ? end.end.line : end.start.line - 1,
  };
}

function record<Value>(
  into: Map<IgnoreComment, Map<string, Value>>,
  comment: IgnoreComment,
  id: string,
  value: Value
): void {
  const known = into.get(comment) ?? new Map<string, Value>();
  into.set(comment, known.set(id, value));
}
