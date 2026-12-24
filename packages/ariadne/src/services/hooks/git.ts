import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { Exit } from "@r5n/cli-core";
import { CONFIG_UNSET, gitPath, runGit, SUCCESS } from "../repo";
import type { InstallAction } from "./settings-file";
import { writeAtomically } from "./settings-file";

export type GitHookFile = { hook: string; path: string; action: InstallAction };
export type InstalledGitHooks = { agent: "git"; files: GitHookFile[] };

export type GitHookManager = { name: string; hint: string; lines: readonly string[]; runsAri: boolean };
export type PlannedGitHook = GitHookFile & { target: string; script: string };

type GitHook = { name: string; command: string };

export const MANAGED_MARKER = "# ari:managed";
const EXECUTABLE_MODE = 0o755;
const OWNER_EXECUTE = 0o100;
const GIT_HOOKS: readonly GitHook[] = [
  { command: "ari scope --staged", name: "pre-commit" },
  { command: "ari verify", name: "pre-push" },
];
export const GIT_HOOK_NAMES: readonly string[] = GIT_HOOKS.map(({ name }) => name);
const LEFTHOOK_FILES = ["", "."].flatMap((prefix) =>
  ["yml", "yaml", "json", "toml"].map((extension) => `${prefix}lefthook.${extension}`),
);
const HUSKY_DIRECTORY = ".husky";
const YAML_FILE = /\.ya?ml$/;

export async function gitHooksInstalled(root: string): Promise<boolean> {
  const directory = await gitPath(root, "hooks");
  return GIT_HOOKS.every(({ name }) => {
    const path = join(directory, name);
    return isManagedHook(path) && isExecutable(path);
  });
}

export async function installGitHooks(root: string): Promise<InstalledGitHooks> {
  const planned = await planGitHooks(root);
  for (const file of planned) {
    if (file.action !== "unchanged") writeAtomically(file.target, file.script, EXECUTABLE_MODE);
  }
  return { agent: "git", files: planned.map(({ action, hook, path }) => ({ action, hook, path })) };
}

export async function planGitHooks(root: string): Promise<PlannedGitHook[]> {
  const manager = await gitHookManager(root);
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
    throw new Exit(
      `Unmanaged git hooks already exist: ${names}`,
      `Add the lines yourself: ${hookLines("").join("; ")}`,
    );
  }
  return planned.map(({ hook, path, script }): PlannedGitHook => {
    const exists = existsSync(path);
    const current = exists && readFileSync(path, "utf8") === script && isExecutable(path);
    const action = current ? "unchanged" : exists ? "updated" : "created";
    return { action, hook: hook.name, path: relative(root, path), script, target: path };
  });
}

export function gitHookScript(name: string): string | null {
  const hook = GIT_HOOKS.find((candidate) => candidate.name === name);
  return hook === undefined ? null : hookScript(hook);
}

export function hookManagerFile(root: string): boolean {
  return LEFTHOOK_FILES.some((file) => existsSync(join(root, file))) || existsSync(join(root, HUSKY_DIRECTORY));
}

export async function gitHooksDirectory(root: string): Promise<string> {
  return relative(root, await gitPath(root, "hooks"));
}

export type PlannedGitRemoval = GitHookFile & { target: string };

export async function planGitHookRemoval(root: string): Promise<PlannedGitRemoval[]> {
  const directory = await gitPath(root, "hooks");
  return GIT_HOOKS.map(({ name }): PlannedGitRemoval => {
    const target = join(directory, name);
    return {
      action: isManagedHook(target) ? "removed" : "unchanged",
      hook: name,
      path: relative(root, target),
      target,
    };
  });
}

export async function uninstallGitHooks(root: string): Promise<InstalledGitHooks> {
  const planned = await planGitHookRemoval(root);
  for (const file of planned) {
    if (file.action === "removed") rmSync(file.target);
  }
  return { agent: "git", files: planned.map(({ action, hook, path }) => ({ action, hook, path })) };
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

export async function gitHookManager(root: string): Promise<GitHookManager | null> {
  const configured = await runGit(root, ["config", "--get", "core.hooksPath"], {
    allowedExitCodes: [SUCCESS, CONFIG_UNSET],
  });
  const hooksPath = configured.stdout.trim();
  if (configured.exitCode === SUCCESS && hooksPath.length > 0) {
    const directory = isAbsolute(hooksPath) ? hooksPath : join(root, hooksPath);
    return withLines(
      `core.hooksPath (${hooksPath})`,
      hookLines(`${hooksPath}/`),
      "Add the lines yourself: ",
      hookFilesRunAri(directory),
    );
  }
  const lefthook = LEFTHOOK_FILES.find((file) => existsSync(join(root, file)));
  if (lefthook !== undefined) {
    const lines = YAML_FILE.test(lefthook) ? lefthookYaml() : hookLines("lefthook ");
    const config = readText(join(root, lefthook));
    return withLines(
      `lefthook (${lefthook})`,
      lines,
      YAML_FILE.test(lefthook) ? `Add to ${lefthook}:\n` : "Add the lines yourself: ",
      GIT_HOOKS.every(({ command }) => config.includes(command)),
    );
  }
  if (existsSync(join(root, HUSKY_DIRECTORY))) {
    return withLines(
      "husky",
      hookLines(`${HUSKY_DIRECTORY}/`),
      "Add the lines yourself: ",
      hookFilesRunAri(join(root, HUSKY_DIRECTORY)),
    );
  }
  return null;
}

function hookFilesRunAri(directory: string): boolean {
  return GIT_HOOKS.every(({ command, name }) => readText(join(directory, name)).includes(command));
}

function readText(path: string): string {
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, "utf-8") : "";
}

function hookLines(prefix: string): string[] {
  return GIT_HOOKS.map((hook) => `${prefix}${hook.name}: ${hook.command}`);
}

function withLines(name: string, lines: readonly string[], lead: string, runsAri: boolean): GitHookManager {
  const separator = lead.endsWith("\n") ? "\n" : "; ";
  return { hint: `${lead}${lines.join(separator)}`, lines, name, runsAri };
}

function lefthookYaml(): string[] {
  return GIT_HOOKS.flatMap((hook) => [
    `${hook.name}:`,
    "  commands:",
    `    ari-${hook.name}:`,
    `      run: ${hook.command}`,
  ]);
}
