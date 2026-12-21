import { basename } from "node:path";
import { canPrompt } from "@r5n/cli-core";
import type { $ } from "bun";
import { runInContext } from "./run";

const SSH_BATCH_MODE_OPTION = "-o BatchMode=yes";
const DEFAULT_SSH_COMMAND = "ssh";
const OPENSSH_VARIANT = "ssh";
const AUTO_SSH_VARIANT = "auto";
const WINDOWS_EXECUTABLE_SUFFIX = /\.exe$/i;
const SSH_COMMAND_KEY = "core.sshcommand";
const SSH_VARIANT_KEY = "ssh.variant";
const SSH_CONFIG_PATTERN = "^(core\\.sshcommand|ssh\\.variant)$";
const DISABLED_CI_VALUES = new Set(["", "0", "false"]);

export type GitEnvironment = Readonly<Record<string, string | undefined>>;

export type RemoteGitContext = { interactive: boolean; repositoryRoot: () => Promise<string> };

export type RemoteGitOptions = { cwd?: string; interactive: boolean };

export function isContinuousIntegration(env: GitEnvironment = process.env): boolean {
  const value = env.CI?.trim().toLowerCase();
  return value !== undefined && !DISABLED_CI_VALUES.has(value);
}

export function canPromptForCredentials(ctx: { readonly json: boolean }, consented: boolean): boolean {
  return canPrompt(ctx) && !consented && !isContinuousIntegration();
}

export async function getRemoteGitEnv(
  interactive: boolean,
  cwd?: string,
  env: GitEnvironment = process.env,
): Promise<Record<string, string>> {
  const inherited = definedEntries(env);
  if (interactive) return inherited;

  const sshCommand = await resolveBatchSshCommand(env, cwd);
  return {
    ...inherited,
    GCM_INTERACTIVE: "never",
    GIT_TERMINAL_PROMPT: "0",
    ...(sshCommand ? { GIT_SSH_COMMAND: sshCommand } : {}),
  };
}

export async function runRemoteGit(
  args: readonly string[],
  options: RemoteGitOptions,
  context: string,
): Promise<$.ShellOutput> {
  const env = await getRemoteGitEnv(options.interactive, options.cwd);
  return runInContext(() => {
    const command = Bun.$`git ${args}`.env(env).quiet();
    return options.cwd ? command.cwd(options.cwd) : command;
  }, context);
}

export async function runObservedRemoteGit(
  args: readonly string[],
  options: RemoteGitOptions,
  context: string,
  onSpawn: (pid: number) => Promise<void>,
): Promise<void> {
  const env = await getRemoteGitEnv(options.interactive, options.cwd);
  const child = await runInContext(
    async () => Bun.spawn(["git", ...args], { cwd: options.cwd, env, stderr: "pipe", stdin: "ignore", stdout: "pipe" }),
    context,
  );
  const stderr = new Response(child.stderr).text();
  const stdout = new Response(child.stdout).text();
  try {
    await onSpawn(child.pid);
  } finally {
    await Promise.all([child.exited, stdout]);
  }
  const exitCode = await child.exited;
  if (exitCode === 0) return;
  throw new Error(`${context}: ${(await stderr).trim() || `Failed with exit code ${exitCode}`}`);
}

async function resolveBatchSshCommand(env: GitEnvironment, cwd?: string): Promise<string | undefined> {
  const config = await readSshConfig(env, cwd);
  const configured = env.GIT_SSH_COMMAND?.trim() || config.command;
  if (!configured && env.GIT_SSH) return undefined;

  const command = configured || DEFAULT_SSH_COMMAND;
  const variant = env.GIT_SSH_VARIANT?.trim().toLowerCase() || config.variant || AUTO_SSH_VARIANT;
  return acceptsOpenSshOptions(command, variant) ? `${command} ${SSH_BATCH_MODE_OPTION}` : undefined;
}

function acceptsOpenSshOptions(command: string, variant: string): boolean {
  if (variant === OPENSSH_VARIANT) return true;
  if (variant !== AUTO_SSH_VARIANT) return false;
  const [program = ""] = command.split(/\s+/);
  return basename(program).replace(WINDOWS_EXECUTABLE_SUFFIX, "").toLowerCase() === OPENSSH_VARIANT;
}

async function readSshConfig(env: GitEnvironment, cwd?: string): Promise<{ command?: string; variant?: string }> {
  const query = Bun.$`git config --get-regexp ${SSH_CONFIG_PATTERN}`.env(definedEntries(env)).quiet().nothrow();
  const result = await (cwd ? query.cwd(cwd) : query);
  if (result.exitCode !== 0) return {};

  const config: { command?: string; variant?: string } = {};
  for (const line of result.stdout.toString().split("\n")) {
    const separator = line.indexOf(" ");
    if (separator < 0) continue;
    const key = line.slice(0, separator).toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === SSH_COMMAND_KEY && value) config.command = value;
    if (key === SSH_VARIANT_KEY && value) config.variant = value.toLowerCase();
  }
  return config;
}

function definedEntries(env: GitEnvironment): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));
}
