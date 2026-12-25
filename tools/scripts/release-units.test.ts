import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runProcess } from "./test-support";

const SCRIPT = join(import.meta.dir, "release-units.ts");
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const OTHER_COMMIT = "fedcba9876543210fedcba9876543210fedcba98";
const BUDGET = 1_572_864;
const PERMISSION_BITS = 0o777;
const EXECUTABLE_MODE = 0o755;
const ERROR_PREFIX = "::error title=Release unit binaries::";
const PLATFORMS = ["darwin-arm64", "linux-x64", "linux-arm64"];
const ATLAS_MEMBERS = [...PLATFORMS.map((platform) => `atlas/npm/atlas-${platform}`), "atlas/npm/atlas"];

let repository: string;

beforeEach(() => {
  repository = mkdtempSync(join(tmpdir(), "r5n-release-units-"));
});

afterEach(() => {
  rmSync(repository, { force: true, recursive: true });
});

function write(path: string, content: string): void {
  mkdirSync(dirname(join(repository, path)), { recursive: true });
  writeFileSync(join(repository, path), content);
}

function writeManifest(directory: string, name: string): string {
  write(`${directory}/package.json`, JSON.stringify({ name, version: "0.9.0" }));
  return `${directory}/package.json`;
}

function writeConfig(release: Record<string, string>, members = ATLAS_MEMBERS): void {
  const manifests = members.map((directory) => writeManifest(directory, `@r5n/${directory.split("/").at(-1)}`));
  writeManifest("packages/sisyphus", "@r5n/sisyphus");
  write("atlas/release.conf", `bin=atlas\nbudget=${BUDGET}\n`);
  const packages = Object.fromEntries(Object.entries(release).map(([name, newVersion]) => [name, { newVersion }]));
  write(
    ".sisyphus/config.json",
    JSON.stringify({
      ...(Object.keys(release).length > 0 ? { currentRelease: { packages } } : {}),
      units: { atlas: { members: manifests, root: "atlas" } },
    }),
  );
}

async function plan(): Promise<{ exitCode: number; outputs: Record<string, string>; stderr: string }> {
  const outputPath = join(repository, "github-output");
  writeFileSync(outputPath, "");
  const result = await runProcess(["bun", SCRIPT, "plan"], {
    cwd: repository,
    env: { ...process.env, GITHUB_OUTPUT: outputPath },
  });
  const lines = readFileSync(outputPath, "utf8").split("\n").filter(Boolean);
  const outputs = Object.fromEntries(
    lines.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
  return { exitCode: result.exitCode, outputs, stderr: result.stderr };
}

function writeArtifact(platform: string, sidecar: Partial<{ sha: string; sha256: string }> = {}): void {
  const name = `atlas-${platform}`;
  const content = `binary for ${platform}`;
  write(`artifacts/${name}/${name}`, content);
  const sha256 = createHash("sha256").update(content).digest("hex");
  writeSidecar(platform, JSON.stringify({ sha: COMMIT, sha256, ...sidecar }));
}

function writeSidecar(platform: string, content: string): void {
  write(`artifacts/atlas-${platform}/atlas-${platform}.json`, content);
}

function errorLines(stdout: string): string[] {
  return stdout.split("\n").filter(Boolean);
}

function verify(commit = COMMIT) {
  return runProcess(["bun", SCRIPT, "verify", join(repository, "artifacts"), join(repository, "binaries"), commit], {
    cwd: repository,
  });
}

describe("release-units.ts plan", () => {
  test("lists a released unit with its launcher, version and platforms, and one binary job per platform", async () => {
    writeConfig({ "@r5n/atlas": "0.9.1", "@r5n/sisyphus": "1.0.0" });
    const result = await plan();

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.outputs.released).toBe("true");
    expect(JSON.parse(result.outputs.units ?? "")).toEqual([
      { budget: BUDGET, launcher: "@r5n/atlas", platforms: PLATFORMS, root: "atlas", unit: "atlas", version: "0.9.1" },
    ]);
    expect(JSON.parse(result.outputs.binaries ?? "")).toEqual([
      { budget: BUDGET, platform: "darwin-arm64", root: "atlas", runner: "macos-15", unit: "atlas" },
      { budget: BUDGET, platform: "linux-x64", root: "atlas", runner: "ubuntu-24.04", unit: "atlas" },
      { budget: BUDGET, platform: "linux-arm64", root: "atlas", runner: "ubuntu-24.04-arm", unit: "atlas" },
    ]);
  });

  test.each([
    ["another package is released", { "@r5n/sisyphus": "1.0.0" }],
    ["no release is prepared", {}],
  ])("plans nothing when %s", async (_, release) => {
    writeConfig(release);
    const result = await plan();

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.outputs).toEqual({ binaries: "[]", released: "false", units: "[]" });
  });

  test("fails for a platform member with no runner", async () => {
    writeConfig({ "@r5n/atlas": "0.9.1" }, ["atlas/npm/atlas-windows-x64", "atlas/npm/atlas"]);
    const result = await plan();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Release unit atlas member @r5n/atlas-windows-x64 is not @r5n/atlas-<platform>");
  });
});

describe("the size budget of a release unit", () => {
  test.each([
    ["has no line for it", "bin=atlas\n"],
    ["names no number", "budget=1.5MB\n"],
    ["is empty", ""],
  ])("stops the plan when release.conf %s", async (_, settings) => {
    writeConfig({ "@r5n/atlas": "0.9.1" });
    write("atlas/release.conf", settings);
    const result = await plan();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Release unit atlas has no line budget=<bytes> in atlas/release.conf");
  });
});

describe("release-units.ts verify", () => {
  test("copies every binary whose sidecar names the release commit and its digest, as an executable", async () => {
    writeConfig({ "@r5n/atlas": "0.9.1" });
    for (const platform of PLATFORMS) writeArtifact(platform);
    const result = await verify();

    expect(result.exitCode, result.stdout).toBe(0);
    for (const platform of PLATFORMS) {
      const binary = join(repository, "binaries", `atlas-${platform}`);
      expect(readFileSync(binary, "utf8")).toBe(`binary for ${platform}`);
      expect(statSync(binary).mode & PERMISSION_BITS).toBe(EXECUTABLE_MODE);
    }
  });

  test("names every binary that is missing, from another commit or not the one its sidecar describes", async () => {
    writeConfig({ "@r5n/atlas": "0.9.1" });
    writeArtifact("darwin-arm64", { sha: OTHER_COMMIT });
    writeArtifact("linux-x64", { sha256: "0".repeat(64) });
    const result = await verify();

    expect(result.exitCode).toBe(1);
    const errors = errorLines(result.stdout);
    expect(errors).toHaveLength(PLATFORMS.length);
    for (const line of errors) expect(line).toStartWith(`${ERROR_PREFIX}atlas-`);
    expect(result.stdout).toContain(`atlas-darwin-arm64: built from ${OTHER_COMMIT}, not the release commit ${COMMIT}`);
    expect(result.stdout).toContain("atlas-linux-x64: SHA-256 ");
    expect(result.stdout).toContain("atlas-linux-arm64: the run has no artifact atlas-linux-arm64");
  });

  test.each([
    ["is not JSON", '{"sha":'],
    ["is empty", ""],
    ["is null", "null"],
    ["is an array", "[]"],
    ["is a string", '"sidecar"'],
    ["names a commit of two lines", JSON.stringify({ sha: "first\nsecond", sha256: "0" })],
  ])("prints one error line per binary when a sidecar %s", async (_, content) => {
    writeConfig({ "@r5n/atlas": "0.9.1" });
    for (const platform of PLATFORMS) writeArtifact(platform);
    writeSidecar("darwin-arm64", content);
    writeArtifact("linux-arm64", { sha: OTHER_COMMIT });
    const result = await verify();

    expect(result.exitCode, result.stderr).toBe(1);
    const errors = errorLines(result.stdout);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toStartWith(`${ERROR_PREFIX}atlas-darwin-arm64: `);
    expect(errors[1]).toStartWith(`${ERROR_PREFIX}atlas-linux-arm64: built from ${OTHER_COMMIT}`);
    expect(result.stderr).toBe("");
  });

  test("reports usage for a missing argument", async () => {
    writeConfig({ "@r5n/atlas": "0.9.1" });
    const result = await runProcess(["bun", SCRIPT, "verify", "artifacts"], { cwd: repository });

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("usage:");
  });
});
