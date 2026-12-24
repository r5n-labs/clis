import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enforceStartupBudgets } from "./index";
import { DEFERRED_STARTUP_ENV, readStartupChecks } from "./startup-queue";

const SUCCESS_EXIT_CODE = 0;
const FAILURE_EXIT_CODE = 1;
export const QUEUE_PREFIX = "r5n-startup-";

export const BUILD_EVERY_PACKAGE: readonly string[] = [process.execPath, "--filter", "*", "build"];

export async function buildAll(command: readonly string[] = BUILD_EVERY_PACKAGE, cwd = process.cwd()): Promise<number> {
  const queue = mkdtempSync(join(tmpdir(), QUEUE_PREFIX));
  try {
    const build = Bun.spawn([...command], {
      cwd,
      env: { ...process.env, [DEFERRED_STARTUP_ENV]: queue },
      stdio: ["inherit", "inherit", "inherit"],
    });
    const exitCode = await build.exited;
    if (exitCode !== SUCCESS_EXIT_CODE) return exitCode;
    return await checkQueuedStartups(queue);
  } finally {
    rmSync(queue, { force: true, recursive: true });
  }
}

async function checkQueuedStartups(queue: string): Promise<number> {
  const checks = readStartupChecks(queue);
  if (checks.length > 0)
    console.info(`Measuring the startup of ${checks.length} CLIs now that every package has built`);
  const failures: string[] = [];
  for (const { directory, main, packageName, ...budgets } of checks) {
    try {
      await enforceStartupBudgets(packageName, main, budgets, directory);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  for (const failure of failures) console.error(failure);
  return failures.length === 0 ? SUCCESS_EXIT_CODE : FAILURE_EXIT_CODE;
}

if (import.meta.main) process.exitCode = await buildAll();
