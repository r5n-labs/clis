import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { digestOf, GENERATED_PARSERS, generatedParsers, toDense, toSparse } from "./sparse-tables";

const parsers = generatedParsers(await Bun.file(join(import.meta.dir, GENERATED_PARSERS)).text());
const textOf = (path: string) => Bun.file(join(import.meta.dir, path)).text();

describe("the sparse tables of the grammars", () => {
  test.each(parsers)(
    "$path gives back the parser that tree-sitter generated",
    async ({ path, denseStates, digest }) => {
      const sparse = await textOf(path);
      const generated = toDense(sparse, denseStates);
      expect(digestOf(generated)).toBe(digest);
      expect(toSparse(generated) === sparse).toBe(true);
    },
  );

  test("a lost, an added and a changed entry are each noticed", async () => {
    const [parser] = parsers;
    if (parser === undefined) throw new Error("No grammar has sparse tables");
    const sparse = await textOf(parser.path);
    const damaged = (from: RegExp, to: string) => {
      const table = sparse.indexOf("static const uint16_t ts_small_parse_table[]");
      const text = sparse.slice(0, table) + sparse.slice(table).replace(from, to);
      expect(text === sparse).toBe(false);
      return text;
    };
    const digest = (text: string) => digestOf(toDense(text, parser.denseStates));
    expect(digest(damaged(/^( {4}(?:ACTIONS|STATE)\()(\d+)(\), 1,)$/m, "$1999999$3"))).not.toBe(parser.digest);
    expect(() => digest(damaged(/^ {6}\w+,\n/m, ""))).toThrow("miscounts its entries");
    expect(() => digest(damaged(/^( {6}\w+,\n)/m, "$1$1"))).toThrow("miscounts its entries");
  });
});
