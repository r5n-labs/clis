import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "./test-support";

type Schema = { $id?: string; $ref?: string; properties?: Record<string, unknown> };
type RootManifest = {
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
  workspaces: { catalog: Record<string, string> };
};
type Job = { steps: { name?: string; run?: string }[] };

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const PACKAGE = "@r5n/argus";
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const DEVELOP = "https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop/";
const SCHEMA = "argus/schema.json";
const FORMER_SCHEMA = "packages/argus/schema.json";
const GUIDES = "argus/docs";
const UPGRADE_GUIDE = `${GUIDES}/upgrading.md`;
const USER_GUIDES = ["ariadne", "configuration", "execution", "models", "review", "source-and-context"];
const DOCUMENTS = ["argus/README.md", ...USER_GUIDES.map((name) => `${GUIDES}/${name}.md`)];
const RETIRED = /clikit\.Retired \{ path: "([^"]+)"/g;
const LAST_TYPESCRIPT_LINE = "@r5n/argus@0.7";
const LOST_PLATFORMS = ["Windows", "Intel Macs", "Alpine"];
const SMOKE_STEP = "Review a small project with the release binary of argus";
const RUNNER_TEMP = "/runner temp";
const NATIVE = (platform: string) => `argus/scripts/smoke-test.sh|${RUNNER_TEMP}/argus-release/argus-${platform}|`;
const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const readSchema = (path: string) => JSON.parse(read(path)) as Schema;
const retired = [...read("argus/src/cli/commands.blood").matchAll(RETIRED)].map((match) => match[1] ?? "");

describe("the argus that reviews this repository", () => {
  test("is the published package at one exact version, not the sources of this checkout", async () => {
    const root = JSON.parse(read("package.json")) as RootManifest;
    const pinned = root.workspaces.catalog[PACKAGE] ?? "";
    expect(pinned).toMatch(EXACT_VERSION);
    expect(root.devDependencies[PACKAGE]).toBe("catalog:");
    expect(root.scripts.argus).toBe("argus");
    const version = await runProcess(["bun", "run", "--silent", "argus", "--version"], { cwd: REPOSITORY_ROOT });
    expect(version.stdout.trim(), version.stderr).toBe(`Argus ${pinned}`);
  });
});

describe("the argus package", () => {
  test("comes from its release unit and from no workspace package", async () => {
    expect(existsSync(join(REPOSITORY_ROOT, "packages/argus/package.json"))).toBe(false);
    const report = await runProcess(["bun", "run", "--silent", "sis", "check", "--json"], { cwd: REPOSITORY_ROOT });
    expect(report.exitCode, report.stderr).toBe(0);
    const { packages } = JSON.parse(report.stdout) as { packages: { name: string; version: string }[] };
    const launcher = JSON.parse(read("argus/npm/argus/package.json")) as { version: string };
    const platforms = /^@r5n\/argus(?!-viewer$)/;
    expect(packages.filter(({ name }) => platforms.test(name))).toMatchObject([
      { name: PACKAGE, version: launcher.version },
    ]);
  });
});

describe("the editor schema of argus", () => {
  test("is still found by the configs that name its former address", () => {
    const former = readSchema(FORMER_SCHEMA);
    expect(former.$id).toBe(`${DEVELOP}${FORMER_SCHEMA}`);
    expect(former.$ref).toBe(`${DEVELOP}${SCHEMA}`);
    expect(former).not.toHaveProperty("properties");
    expect(Object.keys(readSchema(SCHEMA).properties ?? {})).toContain("questions");
  });
});

describe("the documents of argus", () => {
  test("tell people on every lost platform to stay on the last TypeScript version", () => {
    for (const path of ["argus/README.md", UPGRADE_GUIDE]) {
      for (const text of [LAST_TYPESCRIPT_LINE, ...LOST_PLATFORMS]) expect(read(path), path).toContain(text);
    }
  });

  test("say in the upgrade guide what replaces each command that the program refuses as removed", () => {
    const rows = read(UPGRADE_GUIDE).split("\n");
    expect(retired).not.toEqual([]);
    expect(retired.filter((path) => !rows.some((row) => row.startsWith(`| \`argus ${path}`)))).toEqual([]);
  });

  test.each(DOCUMENTS)("%s names no removed command", (path) => {
    const text = read(path);
    expect(retired.filter((command) => new RegExp(`\\bargus ${command}\\b`).test(text))).toEqual([]);
  });

  test("are all listed in the README", () => {
    const guides = readdirSync(join(REPOSITORY_ROOT, GUIDES));
    const readme = read("argus/README.md");
    expect(guides.filter((name) => !readme.includes(`/argus/docs/${name})`))).toEqual([]);
  });
});

describe("the smoke test of the release binary", () => {
  test.each([
    ["darwin-arm64", NATIVE("darwin-arm64")],
    ["linux-arm64", NATIVE("linux-arm64")],
    ["linux-x64", `argus/scripts/smoke-test.sh|qemu-x86_64|-cpu|qemu64|${RUNNER_TEMP}/argus-release/argus-linux-x64|`],
  ])("runs on %s, on Linux x64 with a CPU without AVX", async (platform, started) => {
    const { jobs } = Bun.YAML.parse(read(".github/workflows/ci.yml")) as { jobs: Record<string, Job> };
    const step = jobs.blood?.steps.find(({ name }) => name === SMOKE_STEP)?.run ?? "";
    const result = await runProcess(["bash", "-ec", `sh() { printf '%s|' "$@"; }\n${step}`], {
      env: { ...process.env, PLATFORM: platform, RUNNER_TEMP },
    });
    expect([result.exitCode, result.stdout]).toEqual([0, started]);
  });
});
