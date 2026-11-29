import { resolveAstGrepLanguage } from "./capabilities";

/**
 * Notices for the ast-grep authoring traps `create-sg-rule` lists as SILENT:
 * the rule parses, validates, runs and exits zero while missing what its
 * author meant it to match.
 *
 * Notices and never errors. Each shape has a legitimate use — a sibling
 * relation meant to stop at the neighbour, a pattern meant to require at least
 * one argument — and `validate` cannot tell which the author meant. A notice is
 * something they can decide about; an error is something they cannot write
 * past.
 *
 * Decided over the parsed rule object rather than by a second engine pass.
 * Every trap here is a fact about the rule's own structure, so the structure is
 * the place to read it, and it costs no subprocess.
 *
 * A trap ast-grep refuses outright (a keyword named as a `kind`, a Markdown
 * inline construct) is not here: `parseSgRuleAlone` rejects those.
 *
 * Every trap carries a stable id, and a rule that has decided a trap does not
 * apply says so by listing that id under `metadata.taskless.acknowledge`. An
 * acknowledged trap moves from `notices` to `acknowledged`, so it stops
 * repeating on every run while `--json` still shows why it went quiet.
 */
export function findSgTraps(rule: Record<string, unknown>): SgTrapReport {
  const traps: SgTrap[] = [];
  const language =
    typeof rule.language === "string"
      ? resolveAstGrepLanguage(rule.language)
      : undefined;
  const typescriptFamily = language === "TypeScript" || language === "Tsx";

  for (const key of ["rule", "constraints", "utils"] as const) {
    const container = rule[key];
    if (container === undefined) continue;
    walk(container, key, (node, path) => {
      traps.push(
        ...separatorTraps(node, path),
        ...siblingTraps(node, path),
        ...descentTraps(node, path),
        ...(typescriptFamily ? calleeTraps(node, path) : [])
      );
    });
  }

  const { ids, notices } = readAcknowledgements(rule);
  return {
    notices: [
      ...traps.filter((trap) => !ids.has(trap.id)).map((trap) => trap.notice),
      ...notices,
    ],
    acknowledged: traps.filter((trap) => ids.has(trap.id)),
  };
}

/**
 * The stable id of each trap: what a rule names to acknowledge one.
 *
 * One id per remedy rather than per kind of relation. The two `$$$` forms and
 * the two `stopBy` forms are separate decisions, so acknowledging one must
 * leave the other audible. Rules name these strings, so an id is a contract:
 * renaming one would un-acknowledge it everywhere without a word.
 */
export const SG_TRAP_IDS = [
  "ellipsis-before-comma",
  "comma-before-ellipsis",
  "sibling-without-stopby",
  "descent-without-stopby",
  "awaited-generic-callee",
] as const;

export type SgTrapId = (typeof SG_TRAP_IDS)[number];

/** One trap found in a rule: its id and the notice that describes it. */
export interface SgTrap {
  id: SgTrapId;
  notice: string;
}

/**
 * What `validate` has to say about a rule's traps.
 *
 * `notices` is what prints: every trap the rule did not acknowledge, then any
 * complaint about the acknowledgement itself. `acknowledged` is what does not.
 */
export interface SgTrapReport {
  notices: string[];
  acknowledged: SgTrap[];
}

/**
 * The trap ids a rule acknowledges under `metadata.taskless.acknowledge`.
 *
 * `metadata` is ast-grep's own free-form field, so the acknowledgement lives in
 * the rule file `validate` already reads, passes ast-grep's schema untouched,
 * and travels with the rule. Per rule and per id, never per relation: a
 * relation's dotted path shifts whenever a branch is added, and an
 * acknowledgement keyed on it would stop matching silently.
 *
 * A malformed list or an unknown id is a notice rather than an error, like the
 * traps themselves: the rule still runs, and the author decides. So is a
 * `taskless` block that holds no `acknowledge` list, such as the id placed one
 * level too high: an acknowledgement that does nothing must say so, or the
 * author reads the repeating notice as a bug rather than a typo.
 */
function readAcknowledgements(rule: Record<string, unknown>): {
  ids: Set<string>;
  notices: string[];
} {
  const ids = new Set<string>();
  const known = SG_TRAP_IDS.map((id) => `\`${id}\``).join(", ");
  const metadata = field(rule, "metadata");
  if (metadata === undefined || !("taskless" in metadata)) {
    return { ids, notices: [] };
  }
  const taskless = field(metadata, "taskless");
  if (taskless === undefined || !("acknowledge" in taskless)) {
    return {
      ids,
      notices: [
        `metadata.taskless holds no \`acknowledge\` list, so it acknowledges nothing. Write \`metadata: { taskless: { acknowledge: [<id>] } }\`. Known ids: ${known}.`,
      ],
    };
  }
  const list = taskless.acknowledge;
  if (!Array.isArray(list) || list.some((item) => typeof item !== "string")) {
    return {
      ids,
      notices: [
        `metadata.taskless.acknowledge must be a list of notice ids, so it acknowledges nothing. Known ids: ${known}.`,
      ],
    };
  }
  const notices: string[] = [];
  for (const id of list as string[]) {
    if ((SG_TRAP_IDS as readonly string[]).includes(id)) {
      ids.add(id);
    } else {
      notices.push(
        `metadata.taskless.acknowledge names \`${id}\`, which is not a notice id, so it acknowledges nothing. Known ids: ${known}.`
      );
    }
  }
  return { ids, notices };
}

/** A child object of `value`, or undefined when either is not one. */
function field(
  value: Record<string, unknown> | undefined,
  key: string
): Record<string, unknown> | undefined {
  const child = value?.[key];
  if (child === null || typeof child !== "object" || Array.isArray(child)) {
    return undefined;
  }
  return child as Record<string, unknown>;
}

type Visit = (node: Record<string, unknown>, path: string) => void;

/** Every object in a rule tree, with a dotted path for the message. */
function walk(value: unknown, path: string, visit: Visit): void {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      walk(item, `${path}[${String(index)}]`, visit);
    }
    return;
  }
  if (value === null || typeof value !== "object") return;
  const node = value as Record<string, unknown>;
  visit(node, path);
  for (const [key, child] of Object.entries(node)) {
    walk(child, `${path}.${key}`, visit);
  }
}

/** A comma directly after a `$$$` metavariable: the leading form. */
const LEADING_ELLIPSIS = /\$\$\$[A-Z0-9_]*\s*,/;
/** A comma directly before a `$$$` metavariable: the trailing form. */
const TRAILING_ELLIPSIS = /,\s*\$\$\$/;

/**
 * `$$$` beside a comma. Under the default `smart` strictness the `,` is a node
 * the target must also have, so `foo($A, $$$)` never matches `foo(1)`.
 *
 * The trailing form is rescued by an object pattern with `strictness: ast`, so
 * one that already declares it is left alone. The leading form is not rescued
 * by anything but alternatives, so it is reported either way. One pattern can
 * hold both (`foo($$$HEAD, $A, $$$TAIL)`), and they have different remedies,
 * so each is reported on its own: an author who fixes one must still hear
 * about the other.
 */
function separatorTraps(node: Record<string, unknown>, path: string): SgTrap[] {
  const pattern = node.pattern;
  let text: string | undefined;
  let astStrict = false;
  if (typeof pattern === "string") {
    text = pattern;
  } else if (
    pattern !== null &&
    typeof pattern === "object" &&
    !Array.isArray(pattern)
  ) {
    const object = pattern as Record<string, unknown>;
    if (typeof object.context === "string") text = object.context;
    astStrict = object.strictness === "ast";
  }
  if (text === undefined) return [];

  const traps: SgTrap[] = [];
  if (LEADING_ELLIPSIS.test(text)) {
    traps.push(
      trap(
        "ellipsis-before-comma",
        `${path}.pattern \`${text}\` puts \`$$$\` before a \`,\`, so it never matches a call where nothing precedes the last item: the comma is a node the target must also have. \`strictness: ast\` does not rescue this form. Match each arity as its own branch of an \`any\` instead.`
      )
    );
  }
  if (TRAILING_ELLIPSIS.test(text) && !astStrict) {
    traps.push(
      trap(
        "comma-before-ellipsis",
        `${path}.pattern \`${text}\` puts a \`,\` before \`$$$\`, so under the default \`smart\` strictness it never matches zero trailing items (\`foo($A, $$$)\` misses \`foo(1)\`). Write it as a pattern object with \`context\`, \`selector\` and \`strictness: ast\`, which ignores the separator.`
      )
    );
  }
  return traps;
}

/**
 * `follows` or `precedes` with no `stopBy`. The default walks only the
 * immediate sibling, and separators are siblings too, so the previous element
 * of `[10, 10]` is the `,` rather than the `10`.
 */
function siblingTraps(node: Record<string, unknown>, path: string): SgTrap[] {
  const traps: SgTrap[] = [];
  for (const relation of ["follows", "precedes"] as const) {
    const value = node[relation];
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      continue;
    }
    if ("stopBy" in value) continue;
    traps.push(
      trap(
        "sibling-without-stopby",
        `${path}.${relation} declares no \`stopBy\`, so it checks only the immediately adjacent sibling, and punctuation such as \`,\` counts as one: in \`[10, 10]\` the second \`10\` does not follow a number. Add \`stopBy: end\` inside \`${relation}\` unless stopping at the neighbour is what you mean.`
      )
    );
  }
  return traps;
}

/** How far `has` and `inside` look under the default `stopBy: neighbor`. */
const DESCENT = {
  has: {
    reach: "only the direct children",
    missed: "a match nested any deeper is missed",
    scope: "whole subtree",
  },
  inside: {
    reach: "only the direct parent",
    missed: "an ancestor any further up is missed",
    scope: "every ancestor",
  },
} as const;

/**
 * `has` or `inside` with no `stopBy`. The default `neighbor` checks only the
 * direct children (`has`) or the direct parent (`inside`), so an exclusion such
 * as `not: { inside: { kind: ... } }` stops excluding anything nested deeper,
 * and a fixture written from the same assumption passes.
 *
 * A relation that names a `field` is left alone: the field already pins one
 * particular parent-child link, which is exactly what the default looks at.
 */
function descentTraps(node: Record<string, unknown>, path: string): SgTrap[] {
  const traps: SgTrap[] = [];
  for (const relation of ["has", "inside"] as const) {
    const value = node[relation];
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      continue;
    }
    if ("stopBy" in value || "field" in value) continue;
    const { reach, missed, scope } = DESCENT[relation];
    // Under a negation the miss turns into a match: the exclusion quietly
    // stops excluding, which is the form authors report hitting.
    const negated = /(^|\.)not(\.|$)/.test(path)
      ? `, so the \`not\` around it excludes nothing nested deeper`
      : "";
    traps.push(
      trap(
        "descent-without-stopby",
        `${path}.${relation} declares no \`stopBy\`, so it checks ${reach}: ${missed}${negated}. Add \`stopBy: end\` inside \`${relation}\` to search the ${scope}, or \`stopBy: neighbor\` if stopping there is what you mean.`
      )
    );
  }
  return traps;
}

/**
 * A callee matched by `regex` under `field: function`, in TypeScript or Tsx,
 * with no branch for the awaited form. The grammar parses
 * `await rpc<Foo>()` as a call OF the await expression, so the callee is an
 * `await_expression` and the regex never sees `rpc`.
 *
 * Any `await_expression` inside the relation counts as handling it, which is
 * how both of the recipe's workarounds (function and method) are written.
 */
function calleeTraps(node: Record<string, unknown>, path: string): SgTrap[] {
  if (node.field !== "function") return [];
  if (
    !subtreeHas(node, (key, value) => key === "regex" && value !== undefined)
  ) {
    return [];
  }
  if (
    subtreeHas(
      node,
      (key, value) => key === "kind" && value === "await_expression"
    )
  ) {
    return [];
  }
  return [
    trap(
      "awaited-generic-callee",
      `${path} matches the callee by \`regex\` under \`field: function\`, which misses every awaited generic call: TypeScript parses \`await rpc<Foo>()\` as a call of the \`await_expression\`, so the callee is never \`rpc\`. Add an \`any\` branch with \`kind: await_expression\` that matches the same callee inside it. If this callee is never awaited with type arguments, acknowledge the notice instead: list \`awaited-generic-callee\` under \`metadata.taskless.acknowledge\`.`
    ),
  ];
}

function trap(id: SgTrapId, notice: string): SgTrap {
  return { id, notice };
}

function subtreeHas(
  value: unknown,
  test: (key: string, value: unknown) => boolean
): boolean {
  if (Array.isArray(value)) return value.some((item) => subtreeHas(item, test));
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(
    ([key, child]) => test(key, child) || subtreeHas(child, test)
  );
}
