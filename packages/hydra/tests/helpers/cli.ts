import { join, resolve } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";

export const CLI_PATH = resolve(import.meta.dir, "../../src/cli.ts");

export const SUCCESS = 0;
export const FAILURE = 1;
export const USAGE = 2;
export const EXECUTABLE_MODE = 0o755;
export const PRIVATE_FILE = 0o600;

export type HydraRunOptions = { bun?: readonly string[]; cwd?: string; env?: Record<string, string | undefined> };

export type HydraEnv = Record<string, string | undefined>;

export type HydraRun = { exitCode: number; output: string; stderr: string; stdout: string };

export function hydraEnv(root: string, extra: HydraEnv = {}): HydraEnv {
  return { ...process.env, HOME: join(root, "user"), HYDRA_HOME: join(root, "home"), NO_COLOR: "1", ...extra };
}

export async function runHydra(argv: readonly string[], options: HydraRunOptions = {}): Promise<HydraRun> {
  const { exitCode, stderr, stdout } = await runProcess([process.execPath, ...(options.bun ?? []), CLI_PATH, ...argv], {
    cwd: options.cwd,
    env: options.env,
  });
  return { exitCode, output: `${stdout}${stderr}`, stderr, stdout };
}
