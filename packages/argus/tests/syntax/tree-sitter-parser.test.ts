import { afterEach, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { TypeScriptAdapter } from "../../src/languages/typescript/TypeScriptAdapter";
import { grammarBytes, lazyParser } from "../../src/syntax/TreeSitterParser";

const GRAMMAR = new URL("../../src/formats/godot-resource/grammar/tree-sitter-godot_resource.wasm", import.meta.url);
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

test("concurrent first uses share one grammar load", async () => {
  const parser = lazyParser({ label: "Godot resource", specifier: GRAMMAR.href });
  const [first, second] = await Promise.all([parser(), parser()]);
  expect(first).toBe(second);
  expect(await parser()).toBe(first);
});

test("a failed grammar load is retried on the next use", async () => {
  const directory = mkdtempSync(join(tmpdir(), "argus-grammar-"));
  directories.push(directory);
  const path = join(directory, "grammar.wasm");
  const parser = lazyParser({ label: "Godot resource", specifier: pathToFileURL(path).href });
  await expect(parser()).rejects.toThrow();
  copyFileSync(GRAMMAR, path);
  const loaded = await parser();
  expect(loaded.read("ok.tres", "[resource]\nvalue = 1\n", (root) => root.namedChildren.length)).toBe(1);
});

test("embedded grammars are decoded from base64 zstd", () => {
  const bytes = readFileSync(GRAMMAR);
  expect(grammarBytes("unused", Bun.zstdCompressSync(bytes).toString("base64"))).toEqual(new Uint8Array(bytes));
});

test.each([
  [
    "a missing closing brace",
    "missing.ts",
    "const a = 1;\nconst b = 2;\nfunction f() {\n  return 1;\n",
    "missing.ts:4:12",
  ],
  ["a missing closing bracket", "missing.tres", "[resource]\na = 1\nb = [1, 2\n", "missing.tres:3:10"],
])("syntax errors repaired with %s point at the repair", async (_case, path, source, location) => {
  const parse = path.endsWith(".ts")
    ? () => new TypeScriptAdapter().parse(path, source)
    : async () =>
        (await lazyParser({ label: "Godot resource", specifier: GRAMMAR.href })()).read(path, source, () => 0);
  await expect(parse()).rejects.toThrow(`syntax not understood: ${location}`);
});
