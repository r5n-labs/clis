import { homedir } from "node:os";
import { join } from "node:path";
import { UsageError } from "@r5n/cli-core";
import { repositoryRoot } from "../repo";
import { stateDirectory } from "../store";

export type InstallScope = "project" | "user";
export type ScopeBase = { scope: InstallScope; base: string; receipts: string };

export const INSTALL_SCOPES: readonly InstallScope[] = ["project", "user"];

const USER_STATE = ".ari";
const USER_RECEIPTS = "receipts";
const HOME_PREFIX = "~/";

export function requireScope(value: string | undefined): InstallScope {
  const scope = value ?? "project";
  const known = INSTALL_SCOPES.find((candidate) => candidate === scope);
  if (known !== undefined) return known;
  throw new UsageError(`Unknown scope "${scope}"`, `Choose one of: ${INSTALL_SCOPES.join(", ")}`);
}

export async function scopeBase(scope: InstallScope, cwd: string): Promise<ScopeBase> {
  if (scope === "user") return { base: homedir(), receipts: join(homedir(), USER_STATE, USER_RECEIPTS), scope };
  const root = await repositoryRoot(cwd);
  return { base: root, receipts: await stateDirectory(root), scope };
}

export function displayPath(scope: InstallScope, file: string): string {
  return scope === "user" ? `${HOME_PREFIX}${file}` : file;
}
