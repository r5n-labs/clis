import { resolve } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";

export const CLI_PATH = resolve(import.meta.dir, "../../src/cli.ts");

export type HydraRunOptions = { bun?: readonly string[]; cwd?: string; env?: Record<string, string | undefined> };

export type HydraRun = { exitCode: number; output: string; stderr: string; stdout: string };

export async function runHydra(argv: readonly string[], options: HydraRunOptions = {}): Promise<HydraRun> {
  const { exitCode, stderr, stdout } = await runProcess([process.execPath, ...(options.bun ?? []), CLI_PATH, ...argv], {
    cwd: options.cwd,
    env: options.env,
  });
  return { exitCode, output: `${stdout}${stderr}`, stderr, stdout };
}
