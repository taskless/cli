/**
 * Turn ast-grep's rule JSON Schema into a zod module.
 *
 * The zod module is the authority for the ast-grep rule shape inside this
 * package: `validate` parses with it, and the JSON Schema the CLI hands an
 * editor or publishes as `@taskless/cli/ast-grep-rule-schema` is compiled
 * from it with `z.toJSONSchema`. Upstream's `rule.json` is the input to this
 * generator and to the fidelity tests, and nothing else reads it.
 *
 * Why generate rather than call `z.fromJSONSchema` at runtime: that function
 * drops every definition name (ast-grep's 27 named `$defs` come back as
 * `__schema0` and `__schema1`), so a schema compiled from it has no
 * `$defs.SerializableRule` to carry the Taskless constraints, and it yields
 * `ZodType<unknown>`, so nothing gets a static type. Generated code keeps the
 * names, as registry ids, and its types are inferred.
 *
 * Covers the JSON Schema subset ast-grep's schema uses (`type`, nullable type
 * pairs, `properties`/`required`/`additionalProperties`, `items`, `$ref`,
 * `anyOf`, `oneOf`, `const`, `enum`, `minimum`, plus annotations). Anything
 * else throws, so an upstream schema that starts using a new keyword fails
 * the upgrade loudly instead of generating a weaker schema.
 *
 * Pure: the caller does the I/O, so the freshness test can run it in memory.
 */

type Json = Record<string, unknown>;

/** Annotations carried into the registry rather than turned into checks. */
const ANNOTATIONS = [
  "description",
  "default",
  "example",
  "format",
  "title",
  "$comment",
];
/** Keywords this generator turns into zod. */
const HANDLED = new Set([
  ...ANNOTATIONS,
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "$ref",
  "anyOf",
  "oneOf",
  "const",
  "enum",
  "minimum",
]);
const ROOT_ONLY = new Set(["$schema", "$defs"]);

const DEFINITION_PREFIX = "#/$defs/";

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function literal(value: unknown): string {
  return JSON.stringify(value);
}

/**
 * The node, once every keyword in it is one this generator handles. Called on
 * every path into a node (its zod expression, its type, a definition's
 * declaration), so no path can generate past a keyword it would drop.
 */
function checked(node: unknown): Json {
  if (!isObject(node)) throw new Error(`unsupported schema ${literal(node)}`);
  for (const name of Object.keys(node)) {
    if (!HANDLED.has(name)) throw new Error(`unsupported keyword "${name}"`);
  }
  return node;
}

/** A property key as an object-literal key. */
function key(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : literal(name);
}

class Generator {
  /**
   * Definitions the one being generated reads at module evaluation: a `$ref`
   * outside an object property's getter and outside `z.lazy`. These must be
   * declared first; every other reference is deferred.
   */
  direct = new Set<string>();
  /** References emitted since the counter was last read. */
  private emitted = 0;
  /** How many getters or lazies the generator is inside. */
  private deferred = 0;

  constructor(private readonly definitions: Json) {}

  /** The annotations of a node, as a `.register(...)` call or nothing. */
  private register(node: Json, extra: Json = {}): string {
    const meta: Json = { ...extra };
    for (const name of ANNOTATIONS) {
      if (name in node) meta[name] = node[name];
    }
    return Object.keys(meta).length === 0
      ? ""
      : `.register(astGrepRuleRegistry, ${literal(meta)})`;
  }

  /** The definition a `$ref` names. */
  private target(reference: string): string {
    if (!reference.startsWith(DEFINITION_PREFIX)) {
      throw new Error(`unsupported $ref ${reference}`);
    }
    const name = reference.slice(DEFINITION_PREFIX.length);
    if (!(name in this.definitions))
      throw new Error(`unknown $ref ${reference}`);
    this.emitted += 1;
    if (this.deferred === 0) this.direct.add(name);
    return name;
  }

  /**
   * A reference. Used bare, it is the definition itself, so `toJSONSchema`
   * renders `$ref`. A reference carrying its own annotations needs a schema of
   * its own to hold them, or registering them would overwrite the
   * definition's id: `z.lazy` is that wrapper, and renders as the same `$ref`
   * with the annotations beside it.
   */
  private reference(node: Json, annotated: boolean): string {
    if (!annotated) return this.target(node.$ref as string);
    this.deferred += 1;
    const name = this.target(node.$ref as string);
    this.deferred -= 1;
    return `z.lazy(() => ${name})`;
  }

  private annotated(node: Json): boolean {
    return ANNOTATIONS.some((name) => name in node);
  }

  private types(node: Json): { types: string[]; nullable: boolean } {
    const raw = node.type;
    const list =
      raw === undefined
        ? []
        : Array.isArray(raw)
          ? (raw as string[])
          : [raw as string];
    const nullable = list.includes("null") && list.length > 1;
    return { types: list.filter((t) => !(nullable && t === "null")), nullable };
  }

  /** The zod expression for one schema node, annotations included. */
  expression(node: unknown, extra: Json = {}): string {
    if (node === true) return "z.unknown()";
    const schema = checked(node);
    return this.base(schema) + this.register(schema, extra);
  }

  private base(node: Json): string {
    if (typeof node.$ref === "string") {
      return this.reference(node, this.annotated(node));
    }
    if (Array.isArray(node.anyOf)) return this.union("z.union", node.anyOf);
    // `oneOf` is exclusive; `z.xor` keeps that, and renders back as `oneOf`.
    if (Array.isArray(node.oneOf)) return this.union("z.xor", node.oneOf);
    if ("const" in node) return `z.literal(${literal(node.const)})`;

    const { types, nullable } = this.types(node);
    if (types.length !== 1) {
      throw new Error(`unsupported type ${literal(node.type)}`);
    }
    let expression: string;
    switch (types[0]) {
      case "string": {
        expression = Array.isArray(node.enum)
          ? `z.enum(${literal(node.enum)})`
          : "z.string()";
        break;
      }
      case "boolean": {
        expression = "z.boolean()";
        break;
      }
      case "integer": {
        expression =
          typeof node.minimum === "number"
            ? `z.int().min(${String(node.minimum)})`
            : "z.int()";
        break;
      }
      case "null": {
        expression = "z.null()";
        break;
      }
      case "array": {
        expression = `z.array(${this.expression(node.items ?? true)})`;
        break;
      }
      case "object": {
        expression = this.object(node);
        break;
      }
      default: {
        throw new Error(`unsupported type ${literal(types[0])}`);
      }
    }
    return nullable ? `${expression}.nullable()` : expression;
  }

  private union(kind: string, branches: unknown[]): string {
    return `${kind}([${branches.map((branch) => this.expression(branch)).join(", ")}])`;
  }

  private object(node: Json): string {
    const properties = isObject(node.properties) ? node.properties : {};
    const required = new Set(node.required as string[] | undefined);
    const additional = node.additionalProperties;
    const entries = Object.entries(properties).map(([name, schema]) => {
      // Every property is generated deferred: one that references a
      // definition becomes a getter, which zod reads on first use and
      // TypeScript infers lazily, so definitions may refer to each other in
      // any order and in cycles.
      const before = this.emitted;
      this.deferred += 1;
      let value: string;
      if (
        !required.has(name) &&
        isObject(schema) &&
        typeof schema.$ref === "string" &&
        this.annotated(schema)
      ) {
        // An optional reference with annotations: `.optional()` is already a
        // schema of its own to hold them, so no `z.lazy` is needed.
        value = `${this.target(schema.$ref)}.optional()${this.register(schema)}`;
      } else {
        value = this.expression(schema);
        if (!required.has(name)) value = `${value}.optional()`;
      }
      this.deferred -= 1;
      return this.emitted === before
        ? `${key(name)}: ${value}`
        : `get ${key(name)}() { return ${value}; }`;
    });
    if (entries.length === 0 && isObject(additional)) {
      return `z.record(z.string(), ${this.expression(additional)})`;
    }
    const shape = `{ ${entries.join(", ")} }`;
    if (additional === false) return `z.strictObject(${shape})`;
    if (isObject(additional)) {
      return `z.object(${shape}).catchall(${this.expression(additional)})`;
    }
    // Absent or `true`: JSON Schema admits unknown keys, and so must we.
    return `z.looseObject(${shape})`;
  }

  /**
   * The TypeScript type a node parses to. Emitted beside each schema and used
   * to annotate it, because TypeScript cannot infer 27 mutually recursive
   * schemas on its own. The annotation is also a check: `tsc` refuses a
   * schema whose output does not match its type, so the two cannot disagree.
   */
  typeOf(value: unknown): string {
    if (value === true) return "unknown";
    const node = checked(value);
    if (typeof node.$ref === "string") {
      return node.$ref.slice(DEFINITION_PREFIX.length);
    }
    if (Array.isArray(node.anyOf)) return this.typeUnion(node.anyOf);
    if (Array.isArray(node.oneOf)) return this.typeUnion(node.oneOf);
    if ("const" in node) return literal(node.const);
    const { types, nullable } = this.types(node);
    let type: string;
    switch (types[0]) {
      case "string": {
        type = Array.isArray(node.enum)
          ? node.enum.map((value) => literal(value)).join(" | ")
          : "string";
        break;
      }
      case "boolean": {
        type = "boolean";
        break;
      }
      case "integer": {
        type = "number";
        break;
      }
      case "null": {
        type = "null";
        break;
      }
      case "array": {
        type = `Array<${this.typeOf(node.items ?? true)}>`;
        break;
      }
      case "object": {
        type = this.typeObject(node);
        break;
      }
      default: {
        throw new Error(`unsupported type ${literal(node.type)}`);
      }
    }
    return nullable ? `${type} | null` : type;
  }

  private typeUnion(branches: unknown[]): string {
    return branches.map((branch) => `(${this.typeOf(branch)})`).join(" | ");
  }

  private typeObject(node: Json): string {
    const properties = isObject(node.properties) ? node.properties : {};
    const required = new Set(node.required as string[] | undefined);
    const additional = node.additionalProperties;
    const entries = Object.entries(properties).map(
      ([name, schema]) =>
        `${key(name)}${required.has(name) ? "" : "?"}: ${this.typeOf(schema)}`
    );
    if (entries.length === 0 && isObject(additional)) {
      return `Record<string, ${this.typeOf(additional)}>`;
    }
    const shape = `{ ${entries.join("; ")} }`;
    if (additional === false) return shape;
    if (isObject(additional)) {
      return `${shape} & Record<string, ${this.typeOf(additional)}>`;
    }
    return `${shape} & { [key: string]: unknown }`;
  }

  /** One definition's declaration, and the definitions it reads directly. */
  definition(
    name: string,
    node: unknown
  ): { source: string; direct: Set<string>; meta: string } {
    if (!isObject(node)) throw new Error(`$defs.${name} is not a schema`);
    checked(node);
    this.direct = new Set();
    // The definition's own id and annotations are registered in a statement
    // of their own, after every declaration. Chaining `.register()` onto an
    // object schema whose getters refer back to it makes TypeScript resolve
    // the getters while inferring the declaration, which it cannot do.
    const source = [
      ...(typeof node.description === "string"
        ? [
            `/** ${node.description
              .replaceAll("*/", String.raw`*\/`)
              .split("\n")
              .join("\n * ")} */`,
          ]
        : []),
      `export type ${name} = ${this.typeOf(node)};`,
      `export const ${name}: z.ZodType<${name}> = ${this.base(node)};`,
    ].join("\n");
    const meta = `astGrepRuleRegistry.add(${name}${this.register(node, { id: name }).replace(/^\.register\(astGrepRuleRegistry/, "")};`;
    return { source, direct: this.direct, meta };
  }
}

/**
 * Declarations in an order where each comes after every definition it reads
 * directly, keeping upstream's order otherwise. A cycle of direct reads
 * cannot be declared at all, so it throws.
 */
function ordered(
  declarations: Array<{
    name: string;
    source: string;
    direct: Set<string>;
    meta: string;
  }>
): string[] {
  const byName = new Map(declarations.map((entry) => [entry.name, entry]));
  const done = new Set<string>();
  const visiting = new Set<string>();
  const output: string[] = [];
  const visit = (name: string): void => {
    if (done.has(name)) return;
    if (visiting.has(name)) {
      throw new Error(`definitions read each other directly: ${name}`);
    }
    visiting.add(name);
    const entry = byName.get(name)!;
    for (const dependency of entry.direct) {
      if (dependency !== name) visit(dependency);
    }
    visiting.delete(name);
    done.add(name);
    output.push(entry.source);
  };
  for (const { name } of declarations) visit(name);
  return [...output, "", ...declarations.map(({ meta }) => meta)];
}

/**
 * The zod module for an ast-grep rule schema, as TypeScript source.
 * `provenance` is the line the module states its source with.
 */
export function generateAstGrepZodModule(
  schema: Json,
  provenance: string
): string {
  for (const name of Object.keys(schema)) {
    if (!HANDLED.has(name) && !ROOT_ONLY.has(name)) {
      throw new Error(`unsupported root keyword "${name}"`);
    }
  }
  const definitions = isObject(schema.$defs) ? schema.$defs : {};
  const generator = new Generator(definitions);
  const { $defs: _defs, $schema: _schema, ...root } = schema;
  const lines = [
    "// GENERATED by scripts/ast-grep-zod-codegen.ts from the vendored ast-grep-rule-schema.json.",
    "// Do not edit by hand: run `pnpm --filter @taskless/cli generate:ast-grep-zod`.",
    `// ${provenance}`,
    "//",
    "// The authority for the ast-grep rule shape: `src/schemas/ast-grep-rule.ts`",
    "// adds the Taskless constraints and compiles the JSON Schema from this.",
    'import { z } from "zod";',
    "",
    "/**",
    " * Where every definition's id and annotations live. Its own registry rather",
    " * than zod's global one, so two copies of this module (a host bundling the",
    " * package twice, say) never collide on an id.",
    " */",
    "export const astGrepRuleRegistry = z.registry<Record<string, unknown>>();",
    "",
    ...ordered(
      Object.entries(definitions).map(([name, node]) => ({
        name,
        ...generator.definition(name, node),
      }))
    ),
    "",
    "/** One ast-grep rule file, as ast-grep's own schema states it. */",
    `export type AstGrepRule = ${generator.typeOf(root)};`,
    `export const astGrepRule: z.ZodType<AstGrepRule> = ${generator.expression(root)};`,
    "",
  ];
  return lines.join("\n");
}
