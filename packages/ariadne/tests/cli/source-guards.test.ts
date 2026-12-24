import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { Glob } from "bun";

const SOURCE = join(import.meta.dir, "..", "..", "src");
const REGISTRY_MODULE = "services/update/registry.ts";
const IMPORTERS: Readonly<Record<string, readonly string[]>> = {
  "services/update/check": ["commands/update.ts"],
  "services/update/registry": ["services/update/check.ts"],
};
const FETCH_CALL = /\bfetch\s*\(/;
const IMPORT_FROM = /from\s+["']([^"']+)["']/g;

function sources(): { file: string; text: string }[] {
  return [...new Glob("**/*.ts").scanSync(SOURCE)]
    .sort()
    .map((file) => ({ file, text: readFileSync(join(SOURCE, file), "utf8") }));
}

function imported(file: string, specifier: string): string {
  return specifier.startsWith(".") ? normalize(join(dirname(file), specifier)) : specifier;
}

test("fetch( appears in the source only in the update registry module", () => {
  const calling = sources()
    .filter(({ text }) => FETCH_CALL.test(text))
    .map(({ file }) => file);

  expect(calling).toEqual([REGISTRY_MODULE]);
});

test("only the foreground check imports the registry, and only the update command imports the check", () => {
  const files = sources();
  for (const [module, allowed] of Object.entries(IMPORTERS)) {
    const importers = files
      .filter(({ file, text }) =>
        [...text.matchAll(IMPORT_FROM)].some((match) => imported(file, match[1] ?? "") === module),
      )
      .map(({ file }) => file);

    expect(importers, module).toEqual([...allowed]);
  }
});
