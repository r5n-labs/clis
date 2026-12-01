import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Exit } from "@r5n/cli-core";
import { Language, type Node, Parser, type Tree } from "web-tree-sitter";
import { ONE_BASED_LINE } from "../constants";

declare const ARGUS_RUNTIME_WASM: string | undefined;

export type Grammar = Readonly<{ label: string; specifier: string; embedded?: string }>;

const ONE_BASED_COLUMN = 1;

let runtime: Promise<void> | undefined;

export function grammarBytes(specifier: string, embedded?: string): Uint8Array {
  return embedded
    ? Bun.zstdDecompressSync(Buffer.from(embedded, "base64"))
    : readFileSync(fileURLToPath(import.meta.resolve(specifier)));
}

function initialiseRuntime(): Promise<void> {
  runtime ??= Parser.init({
    wasmBinary: grammarBytes(
      "web-tree-sitter/web-tree-sitter.wasm",
      typeof ARGUS_RUNTIME_WASM === "string" ? ARGUS_RUNTIME_WASM : undefined,
    ),
  }).catch((error: unknown) => {
    runtime = undefined;
    throw error;
  });
  return runtime;
}

export function lazyParser(grammar: Grammar): () => Promise<TreeSitterParser> {
  let parser: Promise<TreeSitterParser> | undefined;
  return () => {
    parser ??= TreeSitterParser.load(grammar).catch((error: unknown) => {
      parser = undefined;
      throw error;
    });
    return parser;
  };
}

export class TreeSitterParser {
  private constructor(
    private readonly language: Language,
    private readonly label: string,
  ) {}

  static async load(grammar: Grammar): Promise<TreeSitterParser> {
    await initialiseRuntime();
    return new TreeSitterParser(await Language.load(grammarBytes(grammar.specifier, grammar.embedded)), grammar.label);
  }

  read<T>(path: string, source: string, extract: (root: Node) => T): T {
    const parser = new Parser().setLanguage(this.language);
    let tree: Tree | null = null;
    try {
      tree = parser.parse(source);
      if (!tree) throw new Exit(`Cannot parse ${path}`);
      if (tree.rootNode.hasError) {
        const { row, column } = firstError(tree.rootNode).startPosition;
        throw new Exit(
          `${this.label} syntax not understood: ${path}:${row + ONE_BASED_LINE}:${column + ONE_BASED_COLUMN}`,
          `Fix invalid syntax, or exclude the file if it is valid code that Argus's ${this.label} grammar does not support; Argus will not silently omit evidence`,
        );
      }
      return extract(tree.rootNode);
    } finally {
      tree?.delete();
      parser.delete();
    }
  }
}

function firstError(root: Node): Node {
  let node = root;
  while (node.type !== "ERROR" && !node.isMissing) {
    const next = node.children.find((child) => child.hasError || child.isMissing);
    if (!next) return node;
    node = next;
  }
  return node;
}
