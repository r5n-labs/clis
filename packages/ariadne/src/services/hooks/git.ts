import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { Exit } from "@r5n/cli-core";
import { gitPath, runGit } from "../repo";
import type { InstallAction } from "./settings-file";
import { writeAtomically } from "./settings-file";

export type GitHookFile = { hook: string; path: string; action: InstallAction };
export type InstalledGitHooks = { agent: "git"; files: GitHookFile[] };

type GitHook = { name: string; command: string };
type HookManager = { name: string; hint: string };

const MANAGED_MARKER = "# ari:managed";
const EXECUTABLE_MODE = 0o755;
const OWNER_EXECUTE = 0o100;
const CONFIG_UNSET = 1;
const SUCCESS = 0;
const GIT_HOOKS: readonly GitHook[] = [
  { command: "ari scope --staged", name: "pre-commit" },
  { command: "ari verify", name: "pre-push" },
];
const LEFTHOOK_FILES = ["", "."].flatMap((prefix) =>
  ["yml", "yaml", "json", "toml"].map((extension) => `${prefix}lefthook.${extension}`),
);
const HUSKY_DIRECTORY = ".husky";
const YAML_FILE = /\.ya?ml$/;

export const GIT_HOOK_NAMES: readonly string[] = GIT_HOOKS.map((hook) => hook.name);

export async function gitHooksInstalled(root: string): Promise<boolean> {
  const directory = await gitPath(root, "hooks");
  return GIT_HOOKS.every(({ name }) => {
    const path = join(directory, name);
    return isManagedHook(path) && isExecutable(path);
  });
}

export async function installGitHooks(root: string): Promise<InstalledGitHooks> {
  const manager = await hookManager(root);
  if (manager !== null) {
    throw new Exit(
      `This repository manages git hooks with ${manager.name}; ari will not write hooks beside it`,
      manager.hint,
    );
  }
  const directory = await gitPath(root, "hooks");
  const planned = GIT_HOOKS.map((hook) => ({ hook, path: join(directory, hook.name), script: hookScript(hook) }));
  const unmanaged = planned.filter(({ path }) => existsSync(path) && !isManagedHook(path));
  if (unmanaged.length > 0) {
    const names = unmanaged.map(({ hook }) => hook.name).join(", ");
    throw new Exit(`Unmanaged git hooks already exist: ${names}`, hookLines(""));
  }
  const files = planned.map(({ hook, path, script }): GitHookFile => {
    const shown = relative(root, path);
    const exists = existsSync(path);
    if (exists && readFileSync(path, "utf8") === script && isExecutable(path)) {
      return { action: "unchanged", hook: hook.name, path: shown };
    }
    writeAtomically(path, script, EXECUTABLE_MODE);
    return { action: exists ? "updated" : "created", hook: hook.name, path: shown };
  });
  return { agent: "git", files };
}

export async function uninstallGitHooks(root: string): Promise<InstalledGitHooks> {
  const directory = await gitPath(root, "hooks");
  const files = GIT_HOOKS.map(({ name }): GitHookFile => {
    const path = join(directory, name);
    const managed = isManagedHook(path);
    if (managed) rmSync(path);
    return { action: managed ? "removed" : "unchanged", hook: name, path: relative(root, path) };
  });
  return { agent: "git", files };
}

function isManagedHook(path: string): boolean {
  return existsSync(path) && readFileSync(path, "utf8").includes(MANAGED_MARKER);
}

function isExecutable(path: string): boolean {
  return (statSync(path).mode & OWNER_EXECUTE) !== 0;
}

function hookScript(hook: GitHook): string {
  return [
    "#!/bin/sh",
    MANAGED_MARKER,
    "if ! command -v ari >/dev/null 2>&1; then",
    `  echo "ari is not on PATH; install @r5n/ariadne or remove .git/hooks/${hook.name}" >&2`,
    "  exit 1",
    "fi",
    `exec ${hook.command}`,
    "",
  ].join("\n");
}

async function hookManager(root: string): Promise<HookManager | null> {
  const configured = await runGit(root, ["config", "--get", "core.hooksPath"], {
    allowedExitCodes: [SUCCESS, CONFIG_UNSET],
  });
  const hooksPath = configured.stdout.trim();
  if (configured.exitCode === SUCCESS && hooksPath.length > 0) {
    return { hint: hookLines(`${hooksPath}/`), name: `core.hooksPath (${hooksPath})` };
  }
  const lefthook = LEFTHOOK_FILES.find((file) => existsSync(join(root, file)));
  if (lefthook !== undefined) return { hint: lefthookHint(lefthook), name: `lefthook (${lefthook})` };
  if (existsSync(join(root, HUSKY_DIRECTORY))) return { hint: hookLines(`${HUSKY_DIRECTORY}/`), name: "husky" };
  return null;
}

function hookLines(prefix: string): string {
  return `Add the lines yourself: ${GIT_HOOKS.map((hook) => `${prefix}${hook.name}: ${hook.command}`).join("; ")}`;
}

function lefthookHint(file: string): string {
  if (!YAML_FILE.test(file)) return hookLines("lefthook ");
  const yaml = GIT_HOOKS.map(
    (hook) => `${hook.name}:\n  commands:\n    ari-${hook.name}:\n      run: ${hook.command}`,
  ).join("\n");
  return `Add to ${file}:\n${yaml}`;
}
