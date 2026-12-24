import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAll, QUEUE_PREFIX } from "./build-all";
import { DEFERRED_STARTUP_ENV } from "./startup-queue";

const BUILDER = join(import.meta.dir, "index.ts");
const ROOT_MANIFEST = join(import.meta.dir, "..", "..", "package.json");
const GENEROUS_STARTUP_MS = 60_000;
const IMPOSSIBLE_STARTUP_MS = 0.001;
const ROUND_RUNS = 7;
const ALL_ROUNDS_RUNS = 35;
const FAILED_BUILD_EXIT_CODE = 3;
const SLOW_TEST_TIMEOUT_MS = 90_000;
const ALL_BUILT = "all-built";
const LATE_BUILD_DELAY_MS = 2000;
const TOOLS_GUIDE = join(import.meta.dir, "..", "AGENTS.md");

let workspace: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "r5n-build-all-"));
});

afterEach(() => {
  rmSync(workspace, { force: true, recursive: true });
});

function writeFixtureTsconfig(directory: string): void {
  writeFileSync(
    join(directory, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, types: [] }, include: ["input.ts"] }),
  );
  writeFileSync(join(directory, "input.ts"), "export {};\n");
}

function cliPackage(name: string, maxStartupMs: number): string {
  const directory = join(workspace, name);
  mkdirSync(directory);
  writeFileSync(join(directory, "package.json"), JSON.stringify({ main: "dist/cli.js", name }));
  writeFixtureTsconfig(directory);
  writeFileSync(
    join(directory, "cli.js"),
    `import { appendFileSync, existsSync } from "node:fs";
appendFileSync("runs", "x");
if (!existsSync(${JSON.stringify(join(workspace, ALL_BUILT))})) {
  console.error("measured while a build was still running");
  process.exit(1);
}
console.log("1.0.0");
`,
  );
  writeFileSync(
    join(directory, "build.ts"),
    `import { bunPackageBuilder } from ${JSON.stringify(BUILDER)};
await bunPackageBuilder({ entrypoints: ["./cli.js"], maxStartupMs: ${maxStartupMs}, target: "bun", type: "cli" });
`,
  );
  return directory;
}

function buildScript(directories: readonly string[], exitCode = 0): string[] {
  const script = join(workspace, "build-every-package.ts");
  writeFileSync(
    script,
    `import { writeFileSync } from "node:fs";
for (const cwd of ${JSON.stringify(directories)}) {
  const build = Bun.spawnSync([process.execPath, "build.ts"], { cwd, stderr: "inherit", stdout: "inherit" });
  if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
}
${exitCode === 0 ? `writeFileSync(${JSON.stringify(join(workspace, ALL_BUILT))}, "");` : `process.exit(${exitCode});`}
`,
  );
  return [process.execPath, script];
}

function runs(directory: string): number {
  const path = join(directory, "runs");
  return existsSync(path) ? readFileSync(path, "utf8").length : 0;
}

function workspaceCli(name: string, source: string, build: string): string {
  const directory = join(workspace, name);
  mkdirSync(directory);
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify({ main: "dist/cli.js", name, scripts: { build: "bun build.ts" } }),
  );
  writeFixtureTsconfig(directory);
  writeFileSync(join(directory, "cli.js"), source);
  writeFileSync(
    join(directory, "build.ts"),
    `import { bunPackageBuilder } from ${JSON.stringify(BUILDER)};
${build}
await bunPackageBuilder({ entrypoints: ["./cli.js"], maxStartupMs: ${GENEROUS_STARTUP_MS}, target: "bun", type: "cli" });
`,
  );
  return directory;
}

function workspaceOfAnEarlyAndALateCli(): { early: string; late: string } {
  writeFileSync(
    join(workspace, "package.json"),
    JSON.stringify({ name: "fixture-root", private: true, workspaces: ["early-cli", "late-cli"] }),
  );
  const lateBundle = join(workspace, "late-cli", "dist", "cli.js");
  const early = workspaceCli(
    "early-cli",
    `import { appendFileSync, existsSync } from "node:fs";
appendFileSync("runs", "x");
if (!existsSync(${JSON.stringify(lateBundle)})) {
  console.error("measured while late-cli was still building");
  process.exit(1);
}
console.log("1.0.0");
`,
    "",
  );
  const late = workspaceCli(
    "late-cli",
    `import { appendFileSync } from "node:fs";
appendFileSync("runs", "x");
console.log("1.0.0");
`,
    `await Bun.sleep(${LATE_BUILD_DELAY_MS});`,
  );
  return { early, late };
}

describe("buildAll", () => {
  test(
    "times the CLIs of a parallel workspace build only after every package has built",
    async () => {
      const { early, late } = workspaceOfAnEarlyAndALateCli();

      expect(await buildAll(undefined, workspace)).toBe(0);

      expect([runs(early), runs(late)]).toEqual([ROUND_RUNS, ROUND_RUNS]);
    },
    SLOW_TEST_TIMEOUT_MS,
  );

  test(
    "a parallel workspace build without the queue times a CLI while another package still builds",
    () => {
      const { early } = workspaceOfAnEarlyAndALateCli();

      const build = Bun.spawnSync([process.execPath, "--filter", "*", "build"], {
        cwd: workspace,
        stderr: "pipe",
        stdout: "pipe",
      });

      expect(build.exitCode).not.toBe(0);
      expect(`${build.stdout}${build.stderr}`).toContain("measured while late-cli was still building");
      expect(runs(early)).toBe(1);
    },
    SLOW_TEST_TIMEOUT_MS,
  );

  test("measures every CLI's startup only after the whole build has finished", async () => {
    const first = cliPackage("first-cli", GENEROUS_STARTUP_MS);
    const second = cliPackage("second-cli", GENEROUS_STARTUP_MS);

    expect(await buildAll(buildScript([first, second]), workspace)).toBe(0);

    expect([runs(first), runs(second)]).toEqual([ROUND_RUNS, ROUND_RUNS]);
  });

  test("a package built on its own still measures its startup as soon as it has built", () => {
    const directory = cliPackage("lone-cli", GENEROUS_STARTUP_MS);

    const build = Bun.spawnSync([process.execPath, "build.ts"], { cwd: directory, stderr: "pipe", stdout: "pipe" });

    expect(build.exitCode).not.toBe(0);
    expect(build.stderr.toString()).toContain("measured while a build was still running");
    expect(runs(directory)).toBe(1);
  });

  test("measures nothing when the build fails, and returns the build's exit code", async () => {
    const directory = cliPackage("broken-cli", GENEROUS_STARTUP_MS);

    expect(await buildAll(buildScript([directory], FAILED_BUILD_EXIT_CODE), workspace)).toBe(FAILED_BUILD_EXIT_CODE);

    expect(runs(directory)).toBe(0);
  });

  test(
    "reports every CLI that misses its startup budget, not only the first",
    async () => {
      const first = cliPackage("first-slow-cli", IMPOSSIBLE_STARTUP_MS);
      const second = cliPackage("second-slow-cli", IMPOSSIBLE_STARTUP_MS);
      const error = spyOn(console, "error");
      try {
        expect(await buildAll(buildScript([first, second]), workspace)).toBe(1);
        const reported = error.mock.calls.flat().join("\n");
        expect(reported).toContain("first-slow-cli exceeds startup budget");
        expect(reported).toContain("second-slow-cli exceeds startup budget");
      } finally {
        error.mockRestore();
      }
      expect([runs(first), runs(second)]).toEqual([ALL_ROUNDS_RUNS, ALL_ROUNDS_RUNS]);
    },
    SLOW_TEST_TIMEOUT_MS,
  );

  test("leaves no queue directory behind", async () => {
    const directory = cliPackage("tidy-cli", GENEROUS_STARTUP_MS);
    const queues = (): string[] => readdirSync(tmpdir()).filter((name) => name.startsWith(QUEUE_PREFIX));
    const before = queues();

    expect(await buildAll(buildScript([directory]), workspace)).toBe(0);
    expect(await buildAll(buildScript([directory], FAILED_BUILD_EXIT_CODE), workspace)).toBe(FAILED_BUILD_EXIT_CODE);

    expect(queues().filter((name) => !before.includes(name))).toEqual([]);
  });

  test("is described in the tools guide", () => {
    const guide = readFileSync(TOOLS_GUIDE, "utf8");

    expect(guide).toContain("builder/build-all.ts");
    expect(guide).toContain(DEFERRED_STARTUP_ENV);
  });

  test("is what the repository's build script runs", async () => {
    const manifest = (await Bun.file(ROOT_MANIFEST).json()) as { scripts: Record<string, string> };

    expect(manifest.scripts.build).toBe("bun tools/builder/build-all.ts");
  });
});
