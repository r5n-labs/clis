import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runProcess } from "./test-support";

type Diagnostic = { category: string; location: { path: string }; message: string };
type LintReport = { diagnostics: Diagnostic[] };
type Location = { file: (name: string) => string; label: string };
type Probe = { location: Location; message: string | null; path: string };
type Form = "dynamic" | "import" | "reexport" | "require";

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const BIOME_LAUNCHER = join(REPOSITORY_ROOT, "node_modules/@biomejs/biome/bin/biome");
const SHARED_CONFIG = join(REPOSITORY_ROOT, "tools/biome.json");
const RESTRICTED_IMPORT = "lint/style/noRestrictedImports";
const ZOD_MESSAGE = "banditypes";
const TEST_SUPPORT_MESSAGE = "Test support belongs to tests";
const ZOD_ENTRY_POINTS = ["zod", "zod/mini", "zod/v3", "zod/v4", "zod/v4-mini", "zod/v4/mini", "zod/v4/core"];
const ZOD_DEEP_SUBPATHS = ["zod/v4/locales/en", "zod/locales"];
const LOOKALIKE_PACKAGE = "zodiac";
const TEST_SUPPORT = "@r5n/cli-core/testing";
const STATIC_FORMS: readonly Form[] = ["import", "reexport", "dynamic"];
const ALL_FORMS: readonly Form[] = [...STATIC_FORMS, "require"];

const SOURCE_LOCATIONS: readonly Location[] = [
  { file: (name) => `packages/demo/src/${name}.ts`, label: "package source" },
  { file: (name) => `tools/scripts/${name}.ts`, label: "tools script" },
];
const TEST_LOCATIONS: readonly Location[] = [
  { file: (name) => `packages/demo/tests/${name}.ts`, label: "package tests directory" },
  { file: (name) => `packages/demo/src/${name}.test.ts`, label: "test file beside source" },
  { file: (name) => `packages/demo/testing/${name}.ts`, label: "testing directory" },
  { file: (name) => `tools/scripts/${name}.test.ts`, label: "tools test file" },
];
const EVERY_LOCATION = [...SOURCE_LOCATIONS, ...TEST_LOCATIONS];

let fixture: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-biome-rules-"));
  writeFileSync(join(fixture, "biome.json"), JSON.stringify({ extends: [SHARED_CONFIG], root: true }));
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

function statement(form: Form, specifier: string): string {
  switch (form) {
    case "import":
      return `import { z } from "${specifier}";\nexport const probe = z;\n`;
    case "reexport":
      return `export { z } from "${specifier}";\n`;
    case "dynamic":
      return `export const probe = await import("${specifier}");\n`;
    case "require":
      return `export const probe = require("${specifier}");\n`;
  }
}

function probe(location: Location, form: Form, specifier: string, message: string | null): Probe {
  const path = location.file(`${form}-${encodeURIComponent(specifier)}`);
  const absolute = join(fixture, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, statement(form, specifier), { flag: "wx" });
  return { location, message, path };
}

async function restrictedImports(): Promise<Map<string, string[]>> {
  const result = await runProcess(
    [process.execPath, BIOME_LAUNCHER, "lint", "--reporter=json", "--max-diagnostics=none", "."],
    { cwd: fixture, env: { ...process.env } },
  );
  const report = JSON.parse(result.stdout) as LintReport;
  const found = new Map<string, string[]>();
  for (const diagnostic of report.diagnostics) {
    if (diagnostic.category !== RESTRICTED_IMPORT) continue;
    found.set(diagnostic.location.path, [...(found.get(diagnostic.location.path) ?? []), diagnostic.message]);
  }
  return found;
}

async function mismatches(probes: readonly Probe[]): Promise<string[]> {
  const found = await restrictedImports();
  return probes.flatMap(({ location, message, path }) => {
    const messages = found.get(path) ?? [];
    if (message === null) return messages.length === 0 ? [] : [`${location.label}: ${path} was reported`];
    if (messages.length === 0) return [`${location.label}: ${path} was not reported`];
    return messages.every((text) => text.includes(message))
      ? []
      : [`${location.label}: ${path} reported ${messages.join(" | ")}`];
  });
}

describe("the zod restriction", () => {
  test("rejects an import, a re-export and a dynamic import of zod at any subpath depth, in source and tests", async () => {
    const probes = EVERY_LOCATION.flatMap((location) =>
      [...ZOD_ENTRY_POINTS, ...ZOD_DEEP_SUBPATHS].flatMap((specifier) =>
        STATIC_FORMS.map((form) => probe(location, form, specifier, ZOD_MESSAGE)),
      ),
    );

    expect(await mismatches(probes)).toEqual([]);
  });

  test("rejects a require of each zod entry point that exports a schema API, in source and tests", async () => {
    const probes = EVERY_LOCATION.flatMap((location) =>
      ZOD_ENTRY_POINTS.map((specifier) => probe(location, "require", specifier, ZOD_MESSAGE)),
    );

    expect(await mismatches(probes)).toEqual([]);
  });

  test("leaves a different package whose name starts with zod alone", async () => {
    const probes = EVERY_LOCATION.flatMap((location) => [
      ...ALL_FORMS.map((form) => probe(location, form, LOOKALIKE_PACKAGE, null)),
      probe(location, "import", "zod", ZOD_MESSAGE),
    ]);

    expect(await mismatches(probes)).toEqual([]);
  });
});

describe("the test-support restriction", () => {
  test("still rejects @r5n/cli-core/testing in source files and allows it in tests", async () => {
    const probes = [
      ...SOURCE_LOCATIONS.map((location) => probe(location, "import", TEST_SUPPORT, TEST_SUPPORT_MESSAGE)),
      ...TEST_LOCATIONS.map((location) => probe(location, "import", TEST_SUPPORT, null)),
    ];

    expect(await mismatches(probes)).toEqual([]);
  });
});
