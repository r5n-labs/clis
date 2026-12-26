import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Language, Node, Parser as TreeParser } from "web-tree-sitter";
import { checkout, eachCase, input, inputs, loadPackage, loadSource, type Query } from "./reference-kit";

type Source = readonly [language: string, path: string, text: string];
type Reader = { read<T>(path: string, source: string, extract: (root: Node) => T): T };

const GODOT_GRAMMAR = "packages/argus/src/formats/godot-resource/grammar/tree-sitter-godot_resource.wasm";
const CHARACTER_CLASSES = ["iswspace", "iswalpha", "iswalnum", "iswdigit"] as const;
const LAST_CODE_POINT = 0x10ffff;
const HEX_RADIX = 16;

async function readers(): Promise<Record<string, Reader>> {
  const { typescriptParser } = await loadSource("languages/typescript/parser.ts");
  const { gdscriptParser } = await loadSource("languages/gdscript/parser.ts");
  const { lazyParser } = await loadSource("syntax/TreeSitterParser.ts");
  return {
    TypeScript: await typescriptParser("a.ts"),
    TSX: await typescriptParser("a.tsx"),
    GDScript: await gdscriptParser(),
    "Godot resource": await lazyParser({
      label: "Godot resource",
      specifier: pathToFileURL(join(checkout, GODOT_GRAMMAR)).href,
    })(),
  };
}

function flags(node: Node): string {
  const marks = [
    node.isNamed ? "n" : "",
    node.isMissing ? "m" : "",
    node.hasError ? "h" : "",
    node.isError ? "e" : "",
    node.isExtra ? "x" : "",
  ];
  return marks.join("") || "-";
}

function describe(root: Node, fields: readonly string[]): string[] {
  const lines: string[] = [];
  const visit = (node: Node, parent: number, field: string) => {
    const index = lines.length;
    const { startPosition: start, endPosition: end } = node;
    const children = node.children;
    const places = new Map(children.map((child, at) => [child.id, at]));
    const place = (found: Node) => places.get(found.id) ?? `@${found.startIndex}-${found.endIndex}`;
    const named = children.length
      ? fields.flatMap((name) => {
          const found = node.childForFieldName(name);
          return found ? [`${name}=${place(found)}`] : [];
        })
      : [];
    lines.push(
      [
        index,
        JSON.stringify(node.type),
        flags(node),
        `${node.startIndex}-${node.endIndex}`,
        `${start.row}:${start.column}-${end.row}:${end.column}`,
        parent,
        field || "-",
        node.namedChildren.map(place).join(",") || "-",
        named.join(",") || "-",
      ].join(" "),
    );
    children.forEach((child, at) => {
      visit(child, index, node.fieldNameForChild(at) ?? "");
    });
  };
  visit(root, -1, "");
  return lines;
}

async function trees<T>(show: (lines: readonly string[]) => T): Promise<(language: string, text: string) => T> {
  const parsers = await readers();
  const { Parser } = await loadPackage("web-tree-sitter");
  return (language, text) => {
    const grammar = (parsers[language] as unknown as { language: Language }).language;
    const parser: TreeParser = new Parser().setLanguage(grammar);
    const tree = parser.parse(text);
    if (!tree) throw new Error("web-tree-sitter gave no tree");
    const names = grammar.fields.filter((name): name is string => Boolean(name));
    const shown = show(describe(tree.rootNode, names));
    tree.delete();
    parser.delete();
    return shown;
  };
}

function digest(lines: readonly string[]): string {
  return `${lines.length} ${createHash("sha256").update(lines.join("\n")).digest("hex")}`;
}

export const syntaxQueries: Record<string, Query> = {
  "syntax-trees": async () => {
    const show = await trees((lines) => lines.join("\n"));
    return (input(0) as Source[]).map(([language, path, text]) => `# ${path}\n${show(language, text)}`).join("\n");
  },
  "syntax-digests": async () => {
    const show = await trees(digest);
    return (input(0) as Source[]).map(([language, path, text]) => `${path} ${show(language, text)}`).join("\n");
  },
  "syntax-files": async () => {
    const show = await trees(digest);
    const lines = readFileSync(inputs[0] ?? "", "utf8")
      .trimEnd()
      .split("\n");
    return lines
      .map((line) => line.split("\t") as [string, string])
      .map(([language, path]) => `${path} ${show(language, readFileSync(path, "utf8"))}`)
      .join("\n");
  },
  "syntax-errors": async () => {
    const parsers = await readers();
    const { loadResourceParser, parseResource } = await loadSource("formats/godot-resource/parser.ts");
    await loadResourceParser();
    return eachCase(input(0) as Source[], ([language, path, text]) => {
      if (language === "Godot resource") return parseResource(path, text).length;
      return parsers[language]?.read(path, text, (root) => root.namedChildCount);
    });
  },
  "syntax-groups": async () => {
    const { nodeGroups } = await loadSource("syntax/node-index.ts");
    const [language, path, text] = input(0) as Source;
    const parsers = await readers();
    return parsers[language]?.read(path, text, (root) => {
      const groups: Record<string, { within(node: Node): readonly { type: string; start: number; end: number }[] }> =
        nodeGroups(root, input(1));
      const every = (node: Node): Node[] => [node, ...node.children.flatMap(every)];
      return every(root)
        .map((node) =>
          Object.keys(groups)
            .map(
              (name) =>
                `${name}=${groups[name]
                  ?.within(node)
                  .map((entry) => `${entry.start}-${entry.end}`)
                  .join(",")}`,
            )
            .join(" "),
        )
        .join("\n");
    }) as string;
  },
  "syntax-positions": async () => {
    const { syntaxNotUnderstood, textPosition } = await loadSource("syntax/syntax-error.ts");
    const lines = (input(0) as string[]).map((text) => JSON.stringify(textPosition(1, text)));
    const failures = [
      syntaxNotUnderstood("Message", "a.po", { line: 2 }),
      syntaxNotUnderstood("Message", "a.po", { line: 2, column: 3 }, "Hint"),
    ].map(({ _tag, message, hint }) => JSON.stringify([_tag, message, hint]));
    return [...lines, ...failures].join("\n");
  },
  "syntax-classes": async () => {
    const { Parser } = await loadPackage("web-tree-sitter");
    const runtime: Record<string, (code: number) => number> = {};
    await Parser.init(runtime);
    return CHARACTER_CLASSES.map((name) => {
      const holds = (code: number) => Boolean(runtime[`_${name}`]?.(code));
      const codes = Array.from({ length: LAST_CODE_POINT + 1 }, (_, code) => code).filter(holds);
      const firsts = codes.filter((code, at) => codes[at - 1] !== code - 1);
      const lasts = codes.filter((code, at) => codes[at + 1] !== code + 1);
      const ranges = firsts.map((first, at) => `${first.toString(HEX_RADIX)}-${lasts[at]?.toString(HEX_RADIX)}`);
      return [name, ...ranges].join(" ");
    }).join("\n");
  },
};
