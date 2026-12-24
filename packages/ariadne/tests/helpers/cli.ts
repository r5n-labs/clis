import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { REVOKE_WORD } from "../../src/commands/approve-confirm";
import type { TestRepo } from "./git-repo";
import { type ContractFields, contractText } from "./tasks";

export type AriResult = { exitCode: number; stdout: string; stderr: string };
export type AriOptions = { stdin?: string; cwd?: string; env?: Record<string, string> };
export type ChildExit = { exitCode: number | null; signalCode?: NodeJS.Signals | number };

const EXECUTABLE_MODE = 0o755;
const RUN_VARIABLE = "ARI_RUN";
const VALUE_OPTIONS: ReadonlySet<string> = new Set(["--answer", "--reason", "--onto"]);

export const CLI_ENTRY = join(import.meta.dir, "..", "..", "src", "cli.ts");
export const TERMINAL_ENTRY = join(import.meta.dir, "terminal-entry.ts");

export function exitCodeOf({ exitCode, signalCode }: ChildExit): number {
  if (exitCode !== null) return exitCode;
  throw new Error(`The child process was ended by ${signalCode ?? "an unknown signal"}`);
}

export async function ari(repo: TestRepo, args: readonly string[], options: AriOptions = {}): Promise<AriResult> {
  const typed = typedConfirmation(args);
  if (typed === null) return ariWithoutTerminal(repo, args, options);
  return runProcess([process.execPath, TERMINAL_ENTRY, ...args], {
    cwd: options.cwd ?? repo.root,
    env: { ...cliEnv(repo), ...options.env },
    stdin: options.stdin ?? typed,
  });
}

export async function ariWithoutTerminal(
  repo: TestRepo,
  args: readonly string[],
  options: AriOptions = {},
): Promise<AriResult> {
  return runProcess([process.execPath, CLI_ENTRY, ...args], {
    cwd: options.cwd ?? repo.root,
    env: { ...cliEnv(repo), ...options.env },
    stdin: options.stdin,
  });
}

function typedConfirmation(args: readonly string[]): string | null {
  if (args[0] !== "approve") return null;
  const revoke = args.includes("--revoke");
  const yes = args.includes("--yes") || args.includes("-y");
  if (args.includes("--config") && (!revoke || yes)) return null;
  return `${revoke ? REVOKE_WORD : (firstPositional(args.slice(1)) ?? "")}\n`;
}

function firstPositional(args: readonly string[]): string | undefined {
  const [word, ...rest] = args;
  if (word === undefined) return undefined;
  if (VALUE_OPTIONS.has(word)) return firstPositional(rest.slice(1));
  return word.startsWith("-") ? firstPositional(rest) : word;
}

export function spawnAri(
  repo: TestRepo,
  args: readonly string[],
  options: { detached?: boolean; env?: Record<string, string> } = {},
): Bun.Subprocess<"ignore", "pipe", "pipe"> {
  return Bun.spawn([process.execPath, CLI_ENTRY, ...args], {
    cwd: repo.root,
    detached: options.detached,
    env: { ...cliEnv(repo), ...options.env },
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
}

export async function ariJson<T>(repo: TestRepo, args: readonly string[], options: AriOptions = {}): Promise<T> {
  const result = await ari(repo, [...args, "--json"], options);
  if (result.stdout.length === 0) throw new Error(`ari ${args.join(" ")} printed nothing: ${result.stderr}`);
  return JSON.parse(result.stdout) as T;
}

const STRIPPED_VARIABLES = [
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_PROJECT_DIR_NAME",
  "CLAUDE_CODE_DISABLE_AUTO_MEMORY",
  "CODEX_HOME",
  "COPILOT_HOME",
  "GEMINI_CLI_HOME",
  "ARI_HOOK_SCOPE",
];
const UPDATE_CHECK_OFF = { ARI_UPDATE_CHECK: "0" };

export function cliEnv(repo: TestRepo): Record<string, string> {
  const bin = shimDirectory(repo);
  const inherited = Object.fromEntries(
    Object.entries(repo.env).filter(([key]) => key !== RUN_VARIABLE && !STRIPPED_VARIABLES.includes(key)),
  );
  return {
    ...inherited,
    ...UPDATE_CHECK_OFF,
    HOME: join(repo.parent, "home"),
    NO_COLOR: "1",
    PATH: `${bin}:${repo.env.PATH ?? ""}`,
  };
}

export async function startedTask(repo: TestRepo, fields: ContractFields): Promise<string> {
  const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", fields.title]);
  repo.write(created.contractPath, contractText(fields));
  await repo.commitAll(`contract ${created.id}`);
  await expectOk(repo, ["task", created.id, "--ready"]);
  await expectOk(repo, ["task", created.id, "--start"]);
  return created.id;
}

export async function expectOk(repo: TestRepo, args: readonly string[]): Promise<AriResult> {
  const result = await ari(repo, args);
  if (result.exitCode !== 0) throw new Error(`ari ${args.join(" ")} exited ${result.exitCode}: ${result.stderr}`);
  return result;
}

function shimDirectory(repo: TestRepo): string {
  const bin = join(repo.parent, "bin");
  const shim = join(bin, "ari");
  if (existsSync(shim)) return bin;
  mkdirSync(bin, { recursive: true });
  writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${CLI_ENTRY}" "$@"\n`);
  chmodSync(shim, EXECUTABLE_MODE);
  return bin;
}
