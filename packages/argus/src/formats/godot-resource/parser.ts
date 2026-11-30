import { Exit } from "@r5n/cli-core";
import type { Node } from "web-tree-sitter";
import { ONE_BASED_LINE } from "../../constants";
import type { SourceFile } from "../../domain/source-target";
import { lazyParser, type TreeSitterParser } from "../../syntax/TreeSitterParser";

declare const ARGUS_GODOT_RESOURCE_WASM: string | undefined;

export type ResourceReference = Readonly<{ kind: "sub_resource" | "ext_resource"; id: string }>;
export type ResourceValue = Readonly<{ text: string; string?: string; reference?: ResourceReference }>;
export type ResourceSection = Readonly<{
  kind: string;
  header: string;
  body: string;
  attributes: ReadonlyMap<string, ResourceValue>;
  properties: ReadonlyMap<string, ResourceValue>;
  strings: readonly string[];
  references: readonly ResourceReference[];
}>;

const resourceParser = lazyParser({
  label: "Godot resource",
  specifier: new URL("./grammar/tree-sitter-godot_resource.wasm", import.meta.url).href,
  embedded: typeof ARGUS_GODOT_RESOURCE_WASM === "string" ? ARGUS_GODOT_RESOURCE_WASM : undefined,
});
let loadedParser: TreeSitterParser | undefined;
const documents = new WeakMap<SourceFile, readonly ResourceSection[]>();
const ESCAPES: Readonly<Record<string, string>> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
const HEX_RADIX = 16;
const MAX_CODE_POINT = 0x10ffff;

export async function loadResourceParser(): Promise<void> {
  loadedParser ??= await resourceParser();
}

function parser(): TreeSitterParser {
  if (!loadedParser) throw new Error("Godot resource parser used before loadResourceParser() resolved");
  return loadedParser;
}

export function parseResource(path: string, source: string): readonly ResourceSection[] {
  return parser().read(path, source, (root) => {
    const sections = root.namedChildren.filter((node) => node.type === "section");
    return sections.map((node, index) => {
      const headerEnd = node.children.find((child) => child.type === "]")?.endIndex;
      const kind = node.namedChildren.find((child) => child.type === "identifier")?.text;
      if (!headerEnd || !kind) throw new Exit(`Incomplete resource section in ${path}`);
      const properties = node.namedChildren.filter((child) => child.type === "property");
      return {
        kind,
        header: source.slice(node.startIndex, headerEnd),
        body: source.slice(headerEnd, sections[index + 1]?.startIndex ?? source.length).trim(),
        attributes: values(
          path,
          node.namedChildren.filter((child) => child.type === "attribute"),
        ),
        properties: values(path, properties),
        strings: properties.flatMap((property) =>
          property.descendantsOfType("string").map((string) => stringValue(path, string)),
        ),
        references: node.descendantsOfType("constructor").flatMap((child) => {
          const reference = resourceReference(path, child);
          return reference ? [reference] : [];
        }),
      };
    });
  });
}

export function rememberSections(file: SourceFile, sections: readonly ResourceSection[]): void {
  documents.set(file, sections);
}

export function resourceSections(file: SourceFile): readonly ResourceSection[] {
  let sections = documents.get(file);
  if (!sections) {
    sections = parseResource(file.path, file.source);
    documents.set(file, sections);
  }
  return sections;
}

export function attribute(section: ResourceSection, name: string): string | undefined {
  return section.attributes.get(name)?.string;
}

function values(path: string, nodes: readonly Node[]): ReadonlyMap<string, ResourceValue> {
  const result = new Map<string, ResourceValue>();
  for (const node of nodes) {
    const [name, value] = node.namedChildren.filter((child) => child.type !== "comment");
    if (!name || !value) throw new Exit(`Incomplete Godot resource property: ${location(path, node)}`);
    result.set(name.text, {
      text: value.text,
      string: ["string", "string_name"].includes(value.type) ? stringValue(path, value) : undefined,
      reference: resourceReference(path, value),
    });
  }
  return result;
}

function resourceReference(path: string, node: Node): ResourceReference | undefined {
  if (node.type !== "constructor") return undefined;
  const name = node.namedChildren.find((child) => child.type === "identifier")?.text;
  if (name !== "ExtResource" && name !== "SubResource") return undefined;
  const argument = node.namedChildren
    .find((child) => child.type === "arguments")
    ?.namedChildren.find((child) => child.type !== "comment");
  if (!argument || !["string", "integer"].includes(argument.type)) return undefined;
  return {
    kind: name === "ExtResource" ? "ext_resource" : "sub_resource",
    id: argument.type === "string" ? stringValue(path, argument) : argument.text,
  };
}

function stringValue(path: string, node: Node): string {
  const literal = node.type === "string_name" ? node.children.find((child) => child.type === "string") : node;
  if (!literal) throw new Exit(`Incomplete Godot resource string: ${location(path, node)}`);
  return literal.text.slice(1, -1).replace(/\\(u[\da-fA-F]{4}|U[\da-fA-F]{6}|[\s\S])/g, (_, sequence: string) => {
    if (!/^[uU]/.test(sequence)) return ESCAPES[sequence] ?? sequence;
    const codePoint = Number.parseInt(sequence.slice(1), HEX_RADIX);
    if (!Number.isFinite(codePoint) || codePoint > MAX_CODE_POINT)
      throw new Exit(`Malformed Godot string escape \\${sequence}: ${location(path, literal)}`);
    return String.fromCodePoint(codePoint);
  });
}

function location(path: string, node: Node): string {
  return `${path}:${node.startPosition.row + ONE_BASED_LINE}`;
}
