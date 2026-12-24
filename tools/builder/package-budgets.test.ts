import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startupTimeBudgetMs } from "./index";

type Budgets = { maxRssMb: number; maxSizeKb: number; maxStartupMs: number };

const PACKAGES = join(import.meta.dir, "..", "..", "packages");
const TOOLS_GUIDE = join(import.meta.dir, "..", "AGENTS.md");
const DECIMAL_RADIX = 10;
const SLOW_HOST_BUN_MS = 16;
const CONTENDED_HOST_BUN_MS = 300;
const STARTUP_CONSTANT = /^const MAX_STARTUP_MS = (\d+);$/m;
const RSS_CONSTANT = /^const MAX_RSS_MB = (\d+);$/m;
const SIZE_CONSTANT = /^const MAX_(?:SIZE|BUNDLE|CLI_SIZE)_KB = (\d+);$/m;

const EXPECTED: Readonly<Record<string, Budgets>> = {
  argus: { maxRssMb: 64, maxSizeKb: 2000, maxStartupMs: 100 },
  ariadne: { maxRssMb: 48, maxSizeKb: 880, maxStartupMs: 75 },
  atlas: { maxRssMb: 48, maxSizeKb: 100, maxStartupMs: 60 },
  hydra: { maxRssMb: 50, maxSizeKb: 212, maxStartupMs: 80 },
  sisyphus: { maxRssMb: 52, maxSizeKb: 335, maxStartupMs: 100 },
};

function constant(source: string, pattern: RegExp, file: string): number {
  const value = pattern.exec(source)?.[1];
  if (value === undefined) throw new Error(`${file} declares no constant matching ${pattern}`);
  return Number.parseInt(value, DECIMAL_RADIX);
}

function budgetsOf(name: string): Budgets {
  const file = join(PACKAGES, name, "build.ts");
  const source = readFileSync(file, "utf8");
  return {
    maxRssMb: constant(source, RSS_CONSTANT, file),
    maxSizeKb: constant(source, SIZE_CONSTANT, file),
    maxStartupMs: constant(source, STARTUP_CONSTANT, file),
  };
}

describe("package budgets", () => {
  test.each(Object.keys(EXPECTED))("%s builds with its recorded size, startup and memory budgets", (name) => {
    expect(budgetsOf(name)).toEqual(EXPECTED[name] as Budgets);
  });

  test("the tools guide's host-scaling examples are ariadne's own budget scaled by the builder", () => {
    const { maxStartupMs } = budgetsOf("ariadne");
    const slowHost = startupTimeBudgetMs(maxStartupMs, SLOW_HOST_BUN_MS);
    const capped = startupTimeBudgetMs(maxStartupMs, CONTENDED_HOST_BUN_MS);
    const guide = readFileSync(TOOLS_GUIDE, "utf8");

    expect(guide).toContain(`ariadne's budget is ${maxStartupMs} ms`);
    expect(guide).toContain(`Bun alone takes ${SLOW_HOST_BUN_MS} ms allows ariadne ${slowHost} ms`);
    expect(guide).toContain(`ariadne gets at most ${capped} ms on any host`);
  });
});
