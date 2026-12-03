import { join } from "node:path";
import { type ProcessOptions, type ProcessResult, runProcess } from "@r5n/cli-core/testing";

export const CLI_PATH = join(import.meta.dir, "../../src/cli.ts");

export function runSis(args: readonly string[], options?: ProcessOptions): Promise<ProcessResult> {
  return runProcess([process.execPath, CLI_PATH, ...args], options);
}
