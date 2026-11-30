import { expect, spyOn, test } from "bun:test";
import { posix } from "node:path";
import { ModuleIndex } from "../../src/languages/typescript/ModuleIndex";
import type { ModuleSymbols } from "../../src/languages/typescript/symbols";

const SPECIFIERS = 20;

function module(path: string): ModuleSymbols {
  return { path, scope: { name: path, bindings: new Map() }, units: [], exports: [], stars: [], targets: [] };
}

function indexOf(...paths: string[]) {
  const index = new ModuleIndex(paths.map(module));
  const resolve = (from: string, reference: string) => {
    const source = index.modules.get(from);
    if (!source) throw new Error(`Missing ${from}`);
    return index.resolve(source, reference)?.path;
  };
  return { index, resolve };
}

test("relative imports resolve files, substituted extensions, directories and the project root", () => {
  const { resolve } = indexOf("index.ts", "src/a.ts", "src/b.tsx", "src/lib/index.ts", "src/types.d.ts", "src/c.mts");
  expect(resolve("src/a.ts", "./b")).toBe("src/b.tsx");
  expect(resolve("src/a.ts", "./b.js")).toBe("src/b.tsx");
  expect(resolve("src/a.ts", "./c.mjs")).toBe("src/c.mts");
  expect(resolve("src/a.ts", "./types.js")).toBe("src/types.d.ts");
  expect(resolve("src/a.ts", "./lib")).toBe("src/lib/index.ts");
  expect(resolve("src/a.ts", "./lib/")).toBe("src/lib/index.ts");
  expect(resolve("src/lib/index.ts", "..")).toBeUndefined();
  expect(resolve("src/a.ts", "..")).toBe("index.ts");
  expect(resolve("src/a.ts", "../../outside")).toBeUndefined();
  expect(resolve("src/a.ts", "./lib.css")).toBeUndefined();
  expect(resolve("src/a.ts", "package")).toBeUndefined();
});

test("import candidates are probed once per directory and specifier, hits and misses alike", () => {
  const { index, resolve } = indexOf("src/a.ts", "src/b.ts", "src/c.ts");
  const probe = index.modules.get;
  let probes = 0;
  index.modules.get = (path) => {
    probes++;
    return probe.call(index.modules, path);
  };
  const resolved = () => ["src/a.ts", "src/b.ts"].map((from) => [resolve(from, "./c"), resolve(from, "./missing")]);
  const expected = [
    ["src/c.ts", undefined],
    ["src/c.ts", undefined],
  ];
  expect(resolved()).toEqual(expected);
  const first = probes;
  expect(resolved()).toEqual(expected);
  const lookups = expected.flat().length;
  expect(probes - first).toBe(lookups);
});

test("a module's directory is derived once however many imports it resolves", () => {
  const { resolve } = indexOf("src/a.ts", "src/c.ts");
  const dirname = spyOn(posix, "dirname");
  try {
    for (let index = 0; index < SPECIFIERS; index++) expect(resolve("src/a.ts", `./missing${index}`)).toBeUndefined();
    expect(resolve("src/a.ts", "./c")).toBe("src/c.ts");
    expect(dirname).toHaveBeenCalledTimes(1);
  } finally {
    dirname.mockRestore();
  }
});
