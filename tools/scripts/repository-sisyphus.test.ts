import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runProcess } from "./test-support";

type Schema = { $id?: string; $ref?: string; properties?: Record<string, unknown> };
type RootManifest = {
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
  workspaces: { catalog: Record<string, string> };
};
type CheckReport = { packages: { name: string; version: string }[] };

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const PACKAGE = "@r5n/sisyphus";
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const DEVELOP = "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/";
const SCHEMA = "sisyphus/schema.json";
const FORMER_SCHEMA = "packages/sisyphus/schema.json";
const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const readSchema = (path: string) => JSON.parse(read(path)) as Schema;
const root = JSON.parse(read("package.json")) as RootManifest;
const pinned = root.workspaces.catalog[PACKAGE] ?? "";

describe("the sisyphus that releases this repository", () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "r5n-repository-sisyphus-"));
  });

  afterEach(() => {
    rmSync(home, { force: true, recursive: true });
  });

  const sis = (...args: string[]) =>
    runProcess(["bun", "run", "--silent", "sis", ...args], {
      cwd: REPOSITORY_ROOT,
      env: { ...process.env, HOME: home },
    });

  test("is the published package at one exact version, not the sources of this checkout", async () => {
    expect(pinned).toMatch(EXACT_VERSION);
    expect(root.devDependencies[PACKAGE]).toBe("catalog:");
    expect(root.scripts.sis).toBe("sis");
    expect(existsSync(join(REPOSITORY_ROOT, "packages/sisyphus/package.json"))).toBe(false);
    const version = await sis("--version");
    expect(version.stdout.trim(), version.stderr).toBe(`SISYPHUS ${pinned}`);
  });

  test("sees the unit it is released from beside the workspace packages", async () => {
    const report = await sis("check", "--json");
    expect(report.exitCode, report.stderr).toBe(0);
    const versions = new Map((JSON.parse(report.stdout) as CheckReport).packages.map((entry) => [entry.name, entry]));
    const launcher = JSON.parse(read("sisyphus/npm/sisyphus/package.json")) as { version: string };
    expect(versions.get(PACKAGE)?.version).toBe(launcher.version);
    expect([...versions.keys()].filter((name) => name.startsWith(`${PACKAGE}-`))).toEqual([]);
  });
});

describe("the editor schema of sisyphus", () => {
  test("stands at the address that new configs name", () => {
    const schema = readSchema(SCHEMA);
    expect(schema.$id).toBe(`${DEVELOP}${SCHEMA}`);
    expect(read("sisyphus/src/services/config/config.blood")).toContain(`pub const SCHEMA_URL: str = "${schema.$id}"`);
    expect(JSON.parse(read(".sisyphus/config.json"))).toHaveProperty("$schema", schema.$id);
    expect(Object.keys(schema.properties ?? {})).toContain("units");
  });

  test("is still found by the configs that name its former address", () => {
    const former = readSchema(FORMER_SCHEMA);
    expect(former.$id).toBe(`${DEVELOP}${FORMER_SCHEMA}`);
    expect(former.$ref).toBe(`${DEVELOP}${SCHEMA}`);
    expect(former).not.toHaveProperty("properties");
  });
});
