import type { Node } from "web-tree-sitter";
import type { Expression } from "./symbols";

const HEX_RADIX = 16;
const MAX_CODE_POINT = 0x10ffff;
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };
export const VALUE_WRAPPERS = new Set([
  "parenthesized_expression",
  "as_expression",
  "satisfies_expression",
  "type_assertion",
  "non_null_expression",
]);
export const FUNCTIONS = new Set([
  "function_declaration",
  "generator_function_declaration",
  "function_expression",
  "generator_function",
  "arrow_function",
  "method_definition",
]);

export function unwrapValue(node: Node): Node {
  let current = node;
  while (VALUE_WRAPPERS.has(current.type)) {
    const value = current.type === "type_assertion" ? current.namedChildren.at(-1) : current.namedChildren[0];
    if (!value) break;
    current = value;
  }
  return current;
}

export function valueWrapper(node: Node): Node {
  let current = node;
  for (let parent = node.parent; parent && VALUE_WRAPPERS.has(parent.type); parent = parent.parent) current = parent;
  return current;
}

export function literal(node: Node | null): string | undefined {
  if (!node || !["string", "template_string"].includes(node.type)) return undefined;
  if (node.namedChildren.some((child) => child.type === "template_substitution")) return undefined;
  return node.text
    .slice(1, -1)
    .replace(
      /\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|\r?\n|(.))/g,
      (
        escaped: string,
        point: string | undefined,
        unicode: string | undefined,
        hex: string | undefined,
        char: string | undefined,
      ) => {
        const code = point ?? unicode ?? hex;
        if (code) {
          const value = Number.parseInt(code, HEX_RADIX);
          return value <= MAX_CODE_POINT ? String.fromCodePoint(value) : escaped;
        }
        return char ? (ESCAPES[char] ?? char) : "";
      },
    );
}

const MISSING: Expression = { kind: "unknown" };

export class ExpressionReader {
  private readonly known = new Map<number, Expression>();
  private readonly names = new Map<string, Expression>();
  private readonly types = new Map<string, Expression>();

  constructor(private readonly source: string) {}

  text(node: Node): string {
    return this.source.slice(node.startIndex, node.endIndex);
  }

  read(node: Node | null): Expression {
    if (!node) return MISSING;
    const known = this.known.get(node.id);
    if (known) return known;
    const expression = this.interpret(node);
    this.known.set(node.id, expression);
    return expression;
  }

  name(name: string): Expression {
    return interned(this.names, name, () => ({ kind: "name", name }));
  }

  private interpret(node: Node): Expression {
    switch (node.type) {
      case "identifier":
      case "this":
      case "super":
        return this.name(this.text(node));
      case "type_identifier": {
        const name = this.text(node);
        return interned(this.types, name, () => ({ kind: "name", name, typePosition: true }));
      }
      case "member_expression":
      case "nested_type_identifier": {
        const receiver = node.childForFieldName("object") ?? node.childForFieldName("module");
        const name = node.childForFieldName("property") ?? node.childForFieldName("name");
        return receiver && name ? { kind: "member", receiver: this.read(receiver), name: this.text(name) } : MISSING;
      }
      case "subscript_expression": {
        const name = literal(node.childForFieldName("index"));
        return name === undefined
          ? MISSING
          : { kind: "member", receiver: this.read(node.childForFieldName("object")), name };
      }
      case "call_expression":
      case "new_expression":
        return {
          kind: node.type === "new_expression" ? "new" : "call",
          callee: this.read(node.childForFieldName("function") ?? node.childForFieldName("constructor")),
        };
      case "type_annotation":
      case "parenthesized_expression":
      case "non_null_expression":
      case "await_expression":
      case "parenthesized_type":
      case "satisfies_expression":
        return this.read(node.namedChildren[0] ?? null);
      case "as_expression":
        return this.read(node.namedChildren.at(-1) ?? null);
      case "type_assertion":
        return this.read(node.namedChildren[0]?.namedChildren[0] ?? null);
      case "generic_type":
        return this.read(node.childForFieldName("name"));
      default:
        return MISSING;
    }
  }
}

function interned(known: Map<string, Expression>, name: string, create: () => Expression): Expression {
  const expression = known.get(name) ?? create();
  known.set(name, expression);
  return expression;
}

export function patternNames(node: Node | null): string[] {
  if (!node) return [];
  switch (node.type) {
    case "identifier":
    case "shorthand_property_identifier_pattern":
      return [node.text];
    case "pair_pattern":
      return patternNames(node.childForFieldName("value"));
    case "assignment_pattern":
    case "object_assignment_pattern":
      return patternNames(node.childForFieldName("left"));
    default:
      return node.namedChildren.flatMap(patternNames);
  }
}
