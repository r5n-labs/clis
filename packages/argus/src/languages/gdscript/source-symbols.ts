import type { Node } from "web-tree-sitter";
import { localBinding } from "./lexical-bindings";
import { stringValue } from "./string-literals";
import type { ClassSymbols, DeclarationSymbols, MethodSymbols, SourceBinding, SourceExpression } from "./symbols";

const METHODS = new Set(["function_definition", "constructor_definition"]);
const BINDINGS = new Set(["variable_statement", "const_statement"]);
const SELF_PREFIX = "self.";

type Assignments = Readonly<{ self: ReadonlySet<string>; names: ReadonlyMap<string, readonly number[]> }>;

export function classSymbols({
  scope,
  owner,
  declarations,
  definition,
}: {
  scope: Node;
  owner: string;
  declarations: readonly DeclarationSymbols[];
  definition?: Node;
}): ClassSymbols {
  const methods = scope.namedChildren.filter((node) => METHODS.has(node.type));
  const bindings = scope.namedChildren.filter((node) => BINDINGS.has(node.type)).map(binding);
  markDuplicates(bindings);
  const members = byName(bindings);
  const namedClass = scope.namedChildren.find((node) => node.type === "class_name_statement");
  const baseNode =
    definition?.childForFieldName("extends")?.namedChildren[0] ??
    namedClass?.childForFieldName("extends")?.namedChildren[0] ??
    scope.namedChildren.find((node) => node.type === "extends_statement")?.namedChildren[0];
  return {
    declarations,
    owner,
    globalName: namedClass?.childForFieldName("name")?.text,
    base: baseNode ? (baseNode.type === "string" ? resourcePath(baseNode) : expression(baseNode)) : undefined,
    bindings,
    operations: scope.namedChildren
      .filter((node) => !METHODS.has(node.type) && node.type !== "class_definition")
      .flatMap((node) => operations(scopedNodes(node))),
    methods: methods.map((method) => methodSymbols(method, members)),
  };
}

function methodSymbols(node: Node, members: ReadonlyMap<string, readonly SourceBinding[]>): MethodSymbols {
  const nodes = scopedNodes(node);
  const body = node.childForFieldName("body") ?? node;
  const parameters = node.childForFieldName("parameters")?.namedChildren ?? [];
  const bindingNames = new Set([
    ...parameters.map((parameter) => (parameter.type === "identifier" ? parameter.id : parameter.namedChildren[0]?.id)),
    ...nodes.filter((entry) => entry.type === "for_statement").map((entry) => entry.childForFieldName("left")?.id),
    ...nodes.filter((entry) => entry.type === "pattern_binding").map((entry) => entry.namedChildren[0]?.id),
  ]);
  const bindings = [
    ...parameters.map((parameter): SourceBinding => {
      const name =
        parameter.type === "identifier" ? parameter.text : (parameter.namedChildren[0]?.text ?? parameter.text);
      const type = parameter.childForFieldName("type");
      return {
        name,
        value: type ? expression(type) : unknown(name),
        typed: Boolean(type),
        scope: bindingScope(body, body.startIndex),
      };
    }),
    ...nodes
      .filter((entry) => BINDINGS.has(entry.type))
      .map((entry) => ({ ...binding(entry), scope: bindingScope(enclosingBody(entry), entry.endIndex) })),
    ...nodes
      .filter((entry) => entry.type === "for_statement")
      .map(
        (entry): SourceBinding => ({
          name: entry.childForFieldName("left")?.text ?? "",
          value: unknown(entry.text),
          typed: false,
          scope: bindingScope(entry.childForFieldName("body") ?? entry),
        }),
      ),
    ...nodes
      .filter((entry) => entry.type === "pattern_binding")
      .map(
        (entry): SourceBinding => ({
          name: entry.namedChildren[0]?.text ?? "",
          value: unknown(entry.text),
          typed: false,
          scope: bindingScope(patternSection(entry), entry.endIndex),
        }),
      ),
  ];
  const assigned = assignments(nodes);
  markDuplicates(bindings);
  for (const entry of bindings) if (isAssigned(entry, assigned, bindings)) markAmbiguous(entry);
  for (const name of new Set([...assigned.self, ...assigned.names.keys()]))
    for (const entry of members.get(name) ?? []) if (isAssigned(entry, assigned, bindings)) markAmbiguous(entry);
  const returnType = node.childForFieldName("return_type");
  return {
    name: node.type === "constructor_definition" ? "_init" : (node.childForFieldName("name")?.text ?? ""),
    bindings,
    operations: operations(nodes),
    uses: nodes
      .filter((entry) => entry.type === "identifier" && !bindingNames.has(entry.id))
      .map((entry) => ({ kind: "name", name: entry.text, position: entry.startIndex })),
    returnType: returnType ? expression(returnType) : undefined,
  };
}

function bindingScope(node: Node, available = node.startIndex) {
  return { start: node.startIndex, end: node.endIndex, available };
}

function enclosingBody(node: Node): Node {
  let parent = node.parent;
  while (parent && parent.type !== "body") parent = parent.parent;
  return parent ?? node;
}

function patternSection(node: Node): Node {
  let parent = node.parent;
  while (parent && parent.type !== "pattern_section") parent = parent.parent;
  return parent ?? node;
}

function operations(nodes: Node[]): SourceExpression[] {
  return nodes.filter((entry) => ["call", "attribute", "lambda", "get_node"].includes(entry.type)).map(expression);
}

function binding(node: Node): SourceBinding {
  const name = node.childForFieldName("name")?.text ?? "";
  const type = node.childForFieldName("type");
  const typed = type?.type === "type" && node.type !== "const_statement";
  const value = typed ? type : node.childForFieldName("value");
  const initialiser = typed ? node.childForFieldName("value") : undefined;
  return {
    name,
    value: value ? expression(value) : unknown(name),
    typed,
    initialiser: initialiser ? expression(initialiser) : undefined,
  };
}

function markDuplicates(bindings: readonly SourceBinding[]): void {
  const keys = bindings.map((entry) => JSON.stringify([entry.name, entry.scope?.start, entry.scope?.end]));
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const [index, entry] of bindings.entries()) if ((counts.get(keys[index] ?? "") ?? 0) > 1) markAmbiguous(entry);
}

function assignments(nodes: readonly Node[]): Assignments {
  const self = new Set<string>();
  const names = new Map<string, number[]>();
  for (const node of nodes) {
    if (node.type !== "assignment" && node.type !== "augmented_assignment") continue;
    const left = node.childForFieldName("left");
    if (!left) continue;
    const text = left.text;
    if (text.startsWith(SELF_PREFIX)) self.add(text.slice(SELF_PREFIX.length));
    if (left.type !== "identifier") continue;
    const positions = names.get(text);
    if (positions) positions.push(left.startIndex);
    else names.set(text, [left.startIndex]);
  }
  return { self, names };
}

function isAssigned(entry: SourceBinding, assigned: Assignments, locals: readonly SourceBinding[]): boolean {
  if (entry.typed) return false;
  if (!entry.scope && assigned.self.has(entry.name)) return true;
  return (assigned.names.get(entry.name) ?? []).some((position) => {
    const local = localBinding({ kind: "name", name: entry.name, position }, locals);
    return entry.scope ? local === entry : !local;
  });
}

function markAmbiguous(entry: SourceBinding): void {
  entry.value = unknown(`Ambiguous binding: ${entry.name}`);
}

function byName(bindings: readonly SourceBinding[]): ReadonlyMap<string, readonly SourceBinding[]> {
  const result = new Map<string, SourceBinding[]>();
  for (const entry of bindings) {
    const entries = result.get(entry.name);
    if (entries) entries.push(entry);
    else result.set(entry.name, [entry]);
  }
  return result;
}

function scopedNodes(root: Node): Node[] {
  const result: Node[] = [];
  const visit = (node: Node) => {
    if (node !== root && (METHODS.has(node.type) || node.type === "class_definition")) return;
    result.push(node);
    if (node.type === "lambda") return;
    for (const child of node.namedChildren) visit(child);
  };
  visit(root);
  return result;
}

function unknown(text: string): SourceExpression {
  return { kind: "unknown", text };
}

function resourcePath(node: Node): SourceExpression {
  const path = stringValue(node);
  return path.startsWith("res://") && !path.includes("\\") ? { kind: "path", path } : unknown(node.text);
}

function expression(node: Node): SourceExpression {
  switch (node.type) {
    case "identifier":
    case "name":
      return { kind: "name", name: node.text, position: node.startIndex };
    case "type":
    case "parenthesized_expression": {
      const child = node.namedChildren[0];
      return child && node.namedChildren.length === 1 ? expression(child) : unknown(node.text);
    }
    case "string":
    case "string_name":
      return { kind: "value", text: stringValue(node) };
    case "integer":
    case "float":
    case "true":
    case "false":
    case "null":
    case "array":
    case "dictionary":
      return { kind: "value" };
    case "binary_operator": {
      const cast = node.childForFieldName("op")?.text === "as";
      const type = node.childForFieldName("right");
      return cast && type ? expression(type) : unknown(node.text);
    }
    case "attribute":
      return attributeExpression(node);
    case "get_node": {
      const literal = node.children.find((child) => child.type === "value");
      const path = literal ? stringValue(literal) : node.text.slice(1);
      return {
        kind: "call",
        callee: {
          kind: "member",
          receiver: { kind: "name", name: "self", position: node.startIndex },
          name: "get_node",
        },
        arguments: [{ kind: "value", text: `${node.text.startsWith("%") ? "%" : ""}${path}` }],
      };
    }
    case "call": {
      const callee = node.namedChildren[0];
      const argument = node.childForFieldName("arguments")?.namedChildren[0];
      if (callee && ["preload", "load"].includes(callee.text) && argument?.type === "string")
        return resourcePath(argument);
      return callee
        ? {
            kind: "call",
            callee: expression(callee),
            arguments: node.childForFieldName("arguments")?.namedChildren.map(expression),
          }
        : unknown(node.text);
    }
    default:
      return unknown(node.text);
  }
}

function attributeExpression(node: Node): SourceExpression {
  const [first, ...members] = node.namedChildren;
  if (!first) return unknown(node.text);
  let current = expression(first);
  for (const member of members) {
    const name = member.type === "attribute_call" ? member.namedChildren[0]?.text : member.text;
    if (!name) return unknown(node.text);
    current = { kind: "member", receiver: current, name };
    if (member.type === "attribute_call")
      current = {
        kind: "call",
        callee: current,
        arguments: member.childForFieldName("arguments")?.namedChildren.map(expression),
      };
  }
  return current;
}
