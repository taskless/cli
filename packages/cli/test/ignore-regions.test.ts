import { describe, expect, it } from "vitest";

import { readByLine } from "../src/rules/ignore-comments";
import { pairRegions } from "../src/rules/ignore-regions";

/** Each region as `<id> <first line>-<last line>`, then each half pair. */
function pair(...lines: string[]): string[] {
  const { regions, unpaired } = pairRegions(
    readByLine("a.ts", lines.join("\n"))
  );
  return [
    ...[...regions.values()].flatMap((byId) =>
      [...byId].map(
        ([id, { from, to }]) => `${id} ${String(from + 1)}-${String(to + 1)}`
      )
    ),
    ...[...unpaired].flatMap(([comment, byId]) =>
      [...byId].map(
        ([id, { kind }]) => `${id} ${kind} ${String(comment.start.line + 1)}`
      )
    ),
  ];
}

const start = (ids: string) => `// taskless-ignore-start: ${ids}`;
const end = (ids: string) => `// taskless-ignore-end: ${ids}`;

describe("pairRegions", () => {
  it("runs from the start comment to the end comment", () => {
    expect(pair("x", start("a"), "x", "", "x", end("a"), "x")).toEqual([
      "a 2-6",
    ]);
  });

  it("leaves out the line a comment shares with other text", () => {
    expect(pair(`x ${start("a")}`, "x", `x ${end("a")}`)).toEqual(["a 2-2"]);
    // Nothing is left between them.
    expect(
      pair("/* taskless-ignore-start: a */ x /* taskless-ignore-end: a */")
    ).toEqual(["a 2-0"]);
  });

  it("tracks each rule id apart, so regions may overlap", () => {
    expect(
      pair(start("a, b"), "x", start("c"), end("a"), "x", end("c,b"))
    ).toEqual(["a 1-4", "b 1-6", "c 3-6"]);
  });

  it("leaves a start with no end, and an end with no start, unpaired", () => {
    expect(pair(end("a"), "x", start("a"), "x", end("b"))).toEqual([
      "a no-start 1",
      "b no-start 5",
      "a no-end 3",
    ]);
  });

  it("closes the nearest start, so a forgotten end hides nothing", () => {
    expect(
      pair(start("a"), "x", start("a"), "x", end("a"), "x", end("a"))
    ).toEqual(["a 3-5", "a no-end 1", "a no-start 7"]);
  });

  it("does not pair across files", () => {
    const comments = [
      ...readByLine("a.ts", start("a")),
      ...readByLine("b.ts", end("a")),
    ];
    const { regions, unpaired } = pairRegions(comments);
    expect(regions.size).toBe(0);
    expect(unpaired.size).toBe(2);
  });
});
