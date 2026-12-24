import { realpathSync } from "node:fs";
import { resolve } from "node:path";

export type InstallMethod = "bun" | "pnpm" | "yarn" | "npm";

export const PACKAGE_NAME = "@r5n/ariadne";

const METHODS: readonly (readonly [InstallMethod, string])[] = [
  ["bun", "/.bun/install/global/node_modules/@r5n/ariadne/"],
  ["pnpm", "/pnpm/global/"],
  ["yarn", "/yarn/global/"],
  ["npm", "/lib/node_modules/@r5n/ariadne/"],
];
const MANAGER_ARGS: Readonly<Record<InstallMethod, readonly string[]>> = {
  bun: ["bun", "add", "-g"],
  npm: ["npm", "install", "-g"],
  pnpm: ["pnpm", "add", "-g"],
  yarn: ["yarn", "global", "add"],
};
const FALLBACK_METHOD: InstallMethod = "bun";

export function runningEntry(): string {
  const entry = resolve(process.argv[1] ?? "");
  try {
    return realpathSync(entry);
  } catch {
    return entry;
  }
}

export function installMethod(entry: string = runningEntry()): InstallMethod | null {
  return METHODS.find(([, segment]) => entry.includes(segment))?.[0] ?? null;
}

export function updateArgv(method: InstallMethod, version: string): string[] {
  return [...MANAGER_ARGS[method], `${PACKAGE_NAME}@${version}`];
}

export function globalInstallCommand(method: InstallMethod | null = installMethod()): string {
  return [...MANAGER_ARGS[method ?? FALLBACK_METHOD], PACKAGE_NAME].join(" ");
}
