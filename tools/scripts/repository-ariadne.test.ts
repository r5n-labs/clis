import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "./test-support";

type Job = { steps: { env?: Record<string, string>; name?: string; run?: string; with?: Record<string, unknown> }[] };

type RootManifest = {
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
  workspaces: { catalog: Record<string, string> };
};

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const RUNNER_TEMP = "/runner temp";
const SMOKE_STEP = "Take a task to its end with the release binary of ariadne";
const UPLOAD_STEP = "Upload the release binary of ariadne";
const PROGRAM = (platform: string) =>
  `ariadne/scripts/smoke-test.sh|${RUNNER_TEMP}/ariadne-release/ariadne-${platform}|`;
const EMULATED = PROGRAM("linux-x64").replace("smoke-test.sh|", "smoke-test.sh|qemu-x86_64|-cpu|qemu64|");
const LAUNCHER = "ariadne/npm/ariadne/bin/ariadne";
const UPGRADE_GUIDE = "ariadne/docs/upgrading.md";
const PACKAGE = "@r5n/ariadne";
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const LAST_TYPESCRIPT_LINE = "0.18";
const NAMED_LINES = /@r5n\/ariadne@(\d[\w.-]*)/g;
const LOST_PLATFORMS = ["Windows", "Intel Macs", "Alpine"];
const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const { jobs } = Bun.YAML.parse(read(".github/workflows/ci.yml")) as { jobs: Record<string, Job> };

describe("the ari that tracks the tasks of this repository", () => {
  test("is the published package at one exact version, not the sources of this checkout", async () => {
    const root = JSON.parse(read("package.json")) as RootManifest;
    const pinned = root.workspaces.catalog[PACKAGE] ?? "";
    expect(pinned).toMatch(EXACT_VERSION);
    expect(root.devDependencies[PACKAGE]).toBe("catalog:");
    expect(root.scripts.ari).toBe("ari");
    const version = await runProcess(["bun", "run", "--silent", "ari", "--version"], { cwd: REPOSITORY_ROOT });
    expect(version.stdout.trim(), version.stderr).toBe(`Ariadne ${pinned}`);
  });
});

describe("the ariadne package", () => {
  test("comes from its release unit and from no workspace package", async () => {
    expect(existsSync(join(REPOSITORY_ROOT, "packages/ariadne/package.json"))).toBe(false);
    const report = await runProcess(["bun", "run", "--silent", "sis", "check", "--json"], { cwd: REPOSITORY_ROOT });
    expect(report.exitCode, report.stderr).toBe(0);
    const { packages } = JSON.parse(report.stdout) as { packages: { name: string; version: string }[] };
    const launcher = JSON.parse(read("ariadne/npm/ariadne/package.json")) as { version: string };
    expect(packages.filter(({ name }) => name.startsWith(PACKAGE))).toMatchObject([
      { name: PACKAGE, version: launcher.version },
    ]);
  });
});

describe("the packages of the Blood ariadne in CI", () => {
  test.each([
    { platform: "darwin-arm64", started: PROGRAM("darwin-arm64") },
    { platform: "linux-arm64", started: PROGRAM("linux-arm64") },
    { platform: "linux-x64", started: EMULATED },
  ])("asks the release binary of $platform, on Linux x64 on a CPU without AVX", async ({ platform, started }) => {
    const step = jobs.blood?.steps.find(({ name }) => name === SMOKE_STEP)?.run ?? "";
    const result = await runProcess(["bash", "-ec", `sh() { printf '%s|' "$@"; }\n${step}`], {
      env: { PATH: "/usr/bin:/bin", PLATFORM: platform, RUNNER_TEMP },
    });
    expect([result.exitCode, result.stdout]).toEqual([0, started]);
  });

  test("starts the entry for old runs under every Bun release that the images pin", () => {
    const step = jobs["linux-launchers"]?.steps.find(({ env }) => env?.BUN_IMAGES !== undefined);
    const perImage = step?.run?.split("for image in $BUN_IMAGES; do")[1];
    expect(perImage).toContain('--entrypoint sh "$image" /repo/ariadne/scripts/entry-test.sh bun');
  });

  test("keeps the release binary that it built, as for the other CLIs", () => {
    const step = jobs.blood?.steps.find(({ name }) => name === UPLOAD_STEP);
    const platform = "$" + "{{ steps.release.outputs.platform }}";
    expect(step?.with).toMatchObject({
      "if-no-files-found": "error",
      name: `ariadne-${platform}`,
      path: `$${"{{ runner.temp }}"}/ariadne-release/ariadne-${platform}`,
    });
  });
});

describe("the people whose platform has no native ariadne", () => {
  test.each([LAUNCHER, UPGRADE_GUIDE])("read in %s which line is the last one in TypeScript", (path) => {
    const named = [...read(path).matchAll(NAMED_LINES)].map((match) => match[1]);
    expect(named).not.toEqual([]);
    expect(new Set(named)).toEqual(new Set([LAST_TYPESCRIPT_LINE]));
  });

  test("find every lost platform in the upgrade guide", () => {
    for (const platform of LOST_PLATFORMS) expect(read(UPGRADE_GUIDE)).toContain(platform);
  });
});
