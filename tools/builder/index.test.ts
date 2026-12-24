import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunPackageBuilder, CLI_SHEBANG, startupRssBudgetMb, startupTimeBudgetMs } from "./index";

const CLI_MAIN = "dist/cli.js";
const CLI_ENTRYPOINT = "./cli.js";
const GENEROUS_STARTUP_MS = 60_000;
const GENEROUS_RSS_MB = 4096;
const IMPOSSIBLE_STARTUP_MS = 0.001;
const BUSY_STARTUP_MS = 900;
const ROUND_RUNS = 7;
const ALL_ROUNDS_RUNS = 35;
const IDLE_STARTUP_BUDGET_MS = 150;
const SLOW_STARTUP_MS = 200;
const FAST_STARTUP_BUDGET_MS = 40;
const SLOW_CLI_TEST_TIMEOUT_MS = 90_000;
const ARIADNE_STARTUP_BUDGET_MS = 75;
const REFERENCE_HOST_MS = 10;
const FAST_HOST_MS = 6;
const SLOW_HOST_MS = 16;
const SLOW_HOST_ARIADNE_BUDGET_MS = 120;
const CAPPED_HOST_MS = 30;
const CONTENDED_HOST_MS = 300;
const CAPPED_ARIADNE_BUDGET_MS = 150;
const HOST_DELAY_MS = 250;
const DELAYED_HOST_STARTUP_BUDGET_MS = 250;
const DELAYED_HOST_CAPPED_BUDGET = "budget 500.0 ms";
const IMPOSSIBLE_RSS_MB = 1;
const FAILING_EXIT_CODE = 3;
const BYTES_PER_MB = 1024 * 1024;
const BUILDER_BALLAST_MB = 256;
const CLI_RSS_BUDGET_MB = 128;
const ARIADNE_RSS_BUDGET_MB = 48;
const ARIADNE_LINUX_RSS_BUDGET_MB = 60;

let originalCwd: string;
let fixture: string;

beforeEach(() => {
  originalCwd = process.cwd();
  fixture = mkdtempSync(join(tmpdir(), "r5n-builder-"));
  writeFileSync(join(fixture, "package.json"), JSON.stringify({ name: "builder-fixture" }));
  writeFileSync(join(fixture, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, types: [] } }));
  writeFileSync(join(fixture, "input.ts"), 'console.log("built");\n');
  process.chdir(fixture);
});

afterEach(() => {
  process.chdir(originalCwd);
  rmSync(fixture, { force: true, recursive: true });
});

function useCliFixture(source = 'console.log("1.0.0");\n') {
  writeFileSync(join(fixture, "package.json"), JSON.stringify({ main: CLI_MAIN, name: "builder-fixture" }));
  writeFileSync(join(fixture, "cli.js"), source);
}

function preloadInWorkingDirectory(source: string) {
  writeFileSync(join(fixture, "bunfig.toml"), 'preload = ["./preload.js"]\n');
  writeFileSync(join(fixture, "preload.js"), source);
}

function countingCli(slowRuns: number): string {
  return `import { appendFileSync, readFileSync } from "node:fs";
appendFileSync("runs", "x");
if (readFileSync("runs", "utf8").length <= ${slowRuns}) await Bun.sleep(${BUSY_STARTUP_MS});
console.log("1.0.0");
`;
}

function cliRuns(): number {
  return readFileSync(join(fixture, "runs"), "utf8").length;
}

async function runDirectly(executable: string, cwd: string) {
  const child = Bun.spawn([executable], { cwd, stderr: "pipe", stdout: "pipe" });
  const [exitCode, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  return { exitCode, stdout };
}

describe("bunPackageBuilder", () => {
  test("builds the given entrypoints", async () => {
    await expect(bunPackageBuilder({ entrypoints: ["./input.ts"] })).resolves.toBe(true);
    expect(await Bun.file(join(fixture, "dist/input.js")).text()).toContain("built");
  });

  test("bundles installed dependencies into the output", async () => {
    mkdirSync(join(fixture, "node_modules/probe-dependency"), { recursive: true });
    writeFileSync(join(fixture, "node_modules/probe-dependency/index.js"), 'export const probe = "bundled-probe";\n');
    writeFileSync(join(fixture, "probe.d.ts"), 'declare module "probe-dependency" { export const probe: string; }\n');
    writeFileSync(join(fixture, "input.ts"), 'import { probe } from "probe-dependency";\nconsole.log(probe);\n');

    await bunPackageBuilder({ entrypoints: ["./input.ts"], target: "bun" });

    expect(await Bun.file(join(fixture, "dist/input.js")).text()).toContain("bundled-probe");
  });

  test("rejects an empty entrypoint list", async () => {
    await expect(bunPackageBuilder({ entrypoints: [] })).rejects.toThrow("No entrypoints provided for build");
  });

  test("lets callers handle type-check failures", async () => {
    writeFileSync(join(fixture, "broken.ts"), 'export const count: number = "one";\n');
    await expect(bunPackageBuilder({ entrypoints: ["./input.ts"] })).rejects.toThrow("Type check failed");
  });

  test("ships CLIs that ignore the caller's .env files", async () => {
    useCliFixture('console.log(process.env.R5N_ENV_PROBE ?? "unset");\n');
    const caller = join(fixture, "caller");
    mkdirSync(caller);
    writeFileSync(join(caller, ".env"), "R5N_ENV_PROBE=leaked\n");

    await bunPackageBuilder({ banner: "#!/usr/bin/env bun", entrypoints: [CLI_ENTRYPOINT], type: "cli" });

    const output = await Bun.file(join(fixture, CLI_MAIN)).text();
    expect(output.split("\n")[0]).toBe(CLI_SHEBANG);
    expect(await runDirectly(join(fixture, CLI_MAIN), caller)).toEqual({ exitCode: 0, stdout: "unset\n" });
  });

  test("ships a launcher whose empty env file alone keeps the caller's .env files out", async () => {
    useCliFixture('console.log(process.env.R5N_ENV_PROBE ?? "unset");\n');
    const caller = join(fixture, "caller");
    mkdirSync(caller);
    writeFileSync(join(caller, ".env"), "R5N_ENV_PROBE=leaked\n");
    const main = join(fixture, CLI_MAIN);

    await bunPackageBuilder({ entrypoints: [CLI_ENTRYPOINT], type: "cli" });
    writeFileSync(main, (await Bun.file(main).text()).replace(" --no-env-file", ""));

    expect(await runDirectly(main, caller)).toEqual({ exitCode: 0, stdout: "unset\n" });
  });

  test("ships CLIs that ignore the caller's bunfig.toml preload scripts", async () => {
    useCliFixture('console.log("cli ran");\n');
    const caller = join(fixture, "caller");
    mkdirSync(caller);
    writeFileSync(join(caller, "bunfig.toml"), 'preload = ["./preload.ts"]\n');
    writeFileSync(join(caller, "preload.ts"), 'console.log("preload ran");\n');

    await bunPackageBuilder({ entrypoints: [CLI_ENTRYPOINT], type: "cli" });

    expect(await runDirectly(join(fixture, CLI_MAIN), caller)).toEqual({ exitCode: 0, stdout: "cli ran\n" });
  });

  test("passes a CLI build within its startup budgets", async () => {
    useCliFixture();
    await expect(
      bunPackageBuilder({
        entrypoints: [CLI_ENTRYPOINT],
        maxRssMb: GENEROUS_RSS_MB,
        maxStartupMs: GENEROUS_STARTUP_MS,
        type: "cli",
      }),
    ).resolves.toBe(true);
  });

  test("measures the CLI's own peak memory, not that of the process that builds it", async () => {
    useCliFixture();
    const ballast = Buffer.alloc(BUILDER_BALLAST_MB * BYTES_PER_MB, 1);
    await expect(
      bunPackageBuilder({ entrypoints: [CLI_ENTRYPOINT], maxRssMb: CLI_RSS_BUDGET_MB, type: "cli" }),
    ).resolves.toBe(true);
    expect(ballast.at(-1)).toBe(1);
  });

  test("judges the fastest run, so a slow first run neither fails the build nor measures another round", async () => {
    useCliFixture(countingCli(1));
    await expect(
      bunPackageBuilder({
        entrypoints: [CLI_ENTRYPOINT],
        maxStartupMs: IDLE_STARTUP_BUDGET_MS,
        target: "bun",
        type: "cli",
      }),
    ).resolves.toBe(true);
    expect(cliRuns()).toBe(ROUND_RUNS);
  });

  test("measures again when a whole round of startups runs on a busy machine", async () => {
    useCliFixture(countingCli(ROUND_RUNS));
    await expect(
      bunPackageBuilder({
        entrypoints: [CLI_ENTRYPOINT],
        maxStartupMs: IDLE_STARTUP_BUDGET_MS,
        target: "bun",
        type: "cli",
      }),
    ).resolves.toBe(true);
    expect(cliRuns()).toBe(2 * ROUND_RUNS);
  });

  test(
    "fails a CLI that starts slowly on every run after measuring every round",
    async () => {
      useCliFixture(`import { appendFileSync } from "node:fs";
appendFileSync("runs", "x");
await Bun.sleep(${SLOW_STARTUP_MS});
console.log("1.0.0");
`);
      await expect(
        bunPackageBuilder({
          entrypoints: [CLI_ENTRYPOINT],
          maxStartupMs: FAST_STARTUP_BUDGET_MS,
          target: "bun",
          type: "cli",
        }),
      ).rejects.toThrow(/exceeds startup budget: startup \d+\.\d ms > \d+\.\d ms \(40 ms where Bun starts in 10 ms; /);
      expect(cliRuns()).toBe(ALL_ROUNDS_RUNS);
    },
    SLOW_CLI_TEST_TIMEOUT_MS,
  );

  test(
    "holds the CLI to the package's budget scaled by the host's own Bun startup, at most twice",
    async () => {
      useCliFixture(countingCli(0));
      preloadInWorkingDirectory(`Bun.sleepSync(${HOST_DELAY_MS});\n`);
      const info = spyOn(console, "info");
      try {
        await expect(
          bunPackageBuilder({
            entrypoints: [CLI_ENTRYPOINT],
            maxStartupMs: DELAYED_HOST_STARTUP_BUDGET_MS,
            target: "bun",
            type: "cli",
          }),
        ).resolves.toBe(true);
        expect(info.mock.calls.flat().join("\n")).toContain(`${DELAYED_HOST_CAPPED_BUDGET})`);
      } finally {
        info.mockRestore();
      }
      expect(cliRuns()).toBeLessThan(ALL_ROUNDS_RUNS);
    },
    SLOW_CLI_TEST_TIMEOUT_MS,
  );

  test("fails a budgeted CLI build whose startup reference fails, with the reference's exit code and stderr", async () => {
    useCliFixture();
    preloadInWorkingDirectory(`if (Bun.main.endsWith("startup-reference.js")) {
  console.error("broken reference");
  process.exit(${FAILING_EXIT_CODE});
}
`);
    await expect(
      bunPackageBuilder({ entrypoints: [CLI_ENTRYPOINT], maxStartupMs: GENEROUS_STARTUP_MS, type: "cli" }),
    ).rejects.toThrow(
      new RegExp(
        `Startup check failed: bun \\S+startup-reference\\.js exited with ${FAILING_EXIT_CODE}\\nbroken reference`,
      ),
    );
  });

  test.each([
    [
      { maxStartupMs: IMPOSSIBLE_STARTUP_MS },
      /exceeds startup budget: startup [\d.]+ ms > [\d.]+ ms \(0\.001 ms where Bun starts in 10 ms; Bun started in [\d.]+ ms here\)$/,
    ],
    [
      { maxRssMb: IMPOSSIBLE_RSS_MB },
      new RegExp(`exceeds startup budget: peak RSS [\\d.]+ MB > ${startupRssBudgetMb(IMPOSSIBLE_RSS_MB)} MB$`),
    ],
  ])("fails a CLI build over its budget %j", async (budget, message) => {
    useCliFixture();
    await expect(bunPackageBuilder({ entrypoints: [CLI_ENTRYPOINT], type: "cli", ...budget })).rejects.toThrow(message);
  });

  test("fails a budgeted CLI build whose --version run fails", async () => {
    useCliFixture(`console.error("broken start");\nprocess.exit(${FAILING_EXIT_CODE});\n`);
    await expect(
      bunPackageBuilder({ entrypoints: [CLI_ENTRYPOINT], maxStartupMs: GENEROUS_STARTUP_MS, type: "cli" }),
    ).rejects.toThrow(`--version exited with ${FAILING_EXIT_CODE}\nbroken start`);
  });

  test("names the signal that ended a budgeted CLI's --version run", async () => {
    useCliFixture(`process.kill(process.pid, "SIGKILL");\n`);
    await expect(
      bunPackageBuilder({ entrypoints: [CLI_ENTRYPOINT], maxStartupMs: GENEROUS_STARTUP_MS, type: "cli" }),
    ).rejects.toThrow("--version was ended by SIGKILL\n");
  });

  test("rejects startup budgets for a build without an executable", async () => {
    await expect(bunPackageBuilder({ entrypoints: ["./input.ts"], maxStartupMs: GENEROUS_STARTUP_MS })).rejects.toThrow(
      'Startup budgets need type: "cli"',
    );
  });
});

describe("startupTimeBudgetMs", () => {
  test("keeps the package's time budget on a host that starts Bun as fast as the reference runner", () => {
    expect(startupTimeBudgetMs(ARIADNE_STARTUP_BUDGET_MS, REFERENCE_HOST_MS)).toBe(ARIADNE_STARTUP_BUDGET_MS);
  });

  test("never shortens the time budget on a host that starts Bun faster", () => {
    expect(startupTimeBudgetMs(ARIADNE_STARTUP_BUDGET_MS, FAST_HOST_MS)).toBe(ARIADNE_STARTUP_BUDGET_MS);
  });

  test("lengthens the time budget in proportion on a host that starts Bun slower", () => {
    expect(startupTimeBudgetMs(ARIADNE_STARTUP_BUDGET_MS, SLOW_HOST_MS)).toBeCloseTo(SLOW_HOST_ARIADNE_BUDGET_MS);
  });

  test.each([CAPPED_HOST_MS, CONTENDED_HOST_MS])(
    "lengthens the time budget at most twice on a host that starts Bun in %d ms",
    (referenceMs) => {
      expect(startupTimeBudgetMs(ARIADNE_STARTUP_BUDGET_MS, referenceMs)).toBe(CAPPED_ARIADNE_BUDGET_MS);
    },
  );

  test("sets no time budget for a package without one", () => {
    expect(startupTimeBudgetMs(undefined, SLOW_HOST_MS)).toBeUndefined();
  });
});

describe("startupRssBudgetMb", () => {
  test("allows Linux its shared libraries and page cache on top of the package's memory budget", () => {
    expect(startupRssBudgetMb(ARIADNE_RSS_BUDGET_MB, "linux")).toBe(ARIADNE_LINUX_RSS_BUDGET_MB);
  });

  test("keeps the package's memory budget on macOS", () => {
    expect(startupRssBudgetMb(ARIADNE_RSS_BUDGET_MB, "darwin")).toBe(ARIADNE_RSS_BUDGET_MB);
  });

  test("sets no memory budget for a package without one", () => {
    expect(startupRssBudgetMb(undefined, "linux")).toBeUndefined();
  });
});
