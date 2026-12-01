import { homedir } from "node:os";
import { join } from "node:path";
import { UsageError } from "@r5n/cli-core";
import { repositoryRoot } from "../repo";
import { stateDirectory } from "../store";

export type InstallScope = "project" | "user";
export type ScopeBase = { scope: InstallScope; base: string; receipts: string };
export type IntegrationTarget = { agent: string; label: string; project: string | null; user: string | null };
export type ScopedFile = { scope: InstallScope; file: string; installed: boolean };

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

export function requireTarget<T extends IntegrationTarget>(targets: readonly T[], name: string, kind: string): T {
  const target = targets.find((candidate) => candidate.agent === name);
  if (target !== undefined) return target;
  throw new UsageError(
    `ari has no ${kind} integration for "${name}"`,
    `Choose one of: ${targets.map((candidate) => candidate.agent).join(", ")}`,
  );
}

export function requireTargets<T extends IntegrationTarget>(
  targets: readonly T[],
  names: readonly string[],
  kind: string,
): T[] {
  return [...new Set(names)].map((name) => requireTarget(targets, name, kind));
}
