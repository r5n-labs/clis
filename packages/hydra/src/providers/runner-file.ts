import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { UNKNOWN_RUNNER_NAME } from "./types";

export type RunnerRegistration = { agentId?: number; name: string };

export const RUNNER_FILE = ".runner";

const BYTE_ORDER_MARK = /^\uFEFF/;

export async function readRunnerRegistration(runnerDir: string): Promise<RunnerRegistration> {
  try {
    const content = await readFile(join(runnerDir, RUNNER_FILE), "utf-8");
    const parsed: { agentId?: unknown; agentName?: unknown } = JSON.parse(content.replace(BYTE_ORDER_MARK, ""));
    return {
      agentId: Number.isSafeInteger(parsed.agentId) ? (parsed.agentId as number) : undefined,
      name: typeof parsed.agentName === "string" ? parsed.agentName : UNKNOWN_RUNNER_NAME,
    };
  } catch {
    return { name: UNKNOWN_RUNNER_NAME };
  }
}
