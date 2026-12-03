import { readdir, readFile, readlink } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode } from "@r5n/cli-core";
import { parseExternalsVersion } from "../providers/runner-version";

export type RunnerLayout = { kind: "copied" | "missing" | "self-updated" | "shared" | "unknown"; version?: string };

export type Registration = { agentId?: number; agentName?: string; disableUpdate: boolean; gitHubUrl?: string };

const EXTERNALS = "externals";
const SELF_UPDATED_EXTERNALS = /(?:^|\/)externals\.(\d+\.\d+\.\d+)$/;
const VERSIONED_ENTRY = /^(?:bin|externals)\.\d+\.\d+\.\d+$/;
const SCRIPT_ENTRY = /^[\w.-]+\.sh(?:\.template)?$/;
const BYTE_ORDER_MARK = /^\uFEFF/;
const KNOWN_ENTRIES: ReadonlySet<string> = new Set([
  ".DS_Store",
  ".credentials",
  ".credentials_migrated",
  ".credentials_rsaparams",
  ".env",
  ".path",
  ".pid",
  ".runner",
  ".runner_migrated",
  "_diag",
  "_update",
  "_work",
  "bin",
  "externals",
  "hydra-hooks",
]);

export async function runnerLayout(directory: string): Promise<RunnerLayout> {
  try {
    const target = await readlink(join(directory, EXTERNALS));
    const shared = parseExternalsVersion(target);
    if (shared) return { kind: "shared", version: shared };
    const own = target.match(SELF_UPDATED_EXTERNALS)?.[1];
    return own ? { kind: "self-updated", version: own } : { kind: "unknown" };
  } catch (error) {
    return hasErrorCode(error, "EINVAL") ? { kind: "copied" } : { kind: "missing" };
  }
}

export async function readRegistration(directory: string): Promise<Registration | undefined> {
  let data: unknown;
  try {
    data = JSON.parse((await readFile(join(directory, ".runner"), "utf-8")).replace(BYTE_ORDER_MARK, ""));
  } catch {
    return undefined;
  }
  if (typeof data !== "object" || data === null) return undefined;
  const { agentId, agentName, disableUpdate, gitHubUrl } = data as Record<string, unknown>;
  return {
    agentId: Number.isSafeInteger(agentId) && (agentId as number) > 0 ? (agentId as number) : undefined,
    agentName: typeof agentName === "string" && agentName ? agentName : undefined,
    disableUpdate: disableUpdate === true,
    gitHubUrl: typeof gitHubUrl === "string" ? gitHubUrl : undefined,
  };
}

export async function unexpectedEntries(directory: string): Promise<string[]> {
  const entries = await readdir(directory);
  return entries.filter((name) => !isRunnerEntry(name)).sort();
}

export function runnerEntries(names: readonly string[]): string[] {
  return names.filter(isRunnerEntry);
}

function isRunnerEntry(name: string): boolean {
  return KNOWN_ENTRIES.has(name) || VERSIONED_ENTRY.test(name) || SCRIPT_ENTRY.test(name);
}
