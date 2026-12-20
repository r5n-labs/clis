import { closeSync, constants, openSync } from "node:fs";
import { args, Exit, errorCode, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { loadAtlasConfig, resolveAtlasEnv } from "../services/config";
import { parseProfileOption, resolveWorkingDirectory } from "../utils";

type Child = ReturnType<typeof Bun.spawn>;

const COMMAND_NOT_FOUND_EXIT_CODE = 127;
const COMMAND_NOT_EXECUTABLE_EXIT_CODE = 126;
const PROFILE_USAGE = "Usage: atlas run --profile <name,...> <command...>";
const CWD_USAGE = "Usage: atlas run --cwd <dir> <command...>";
const SPAWN_FAILED_TAG = "AtlasSpawnFailed";
const FORWARDED_SIGNALS = ["SIGTERM", "SIGHUP", "SIGUSR1", "SIGUSR2"] as const;
const TERMINAL_SIGNALS = ["SIGINT", "SIGQUIT"] as const;
const CONTROLLING_TERMINAL = "/dev/tty";
const WINDOWS_PLATFORM = "win32";
const PROBE_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOCTTY;

export const run = defineCommand({
  args: args({
    cwd: { description: "Working directory override", type: "string" },
    profile: { alias: "p", description: "Comma-separated profiles to apply", type: "string" },
  }),
  description: "Run a command with resolved Atlas env; Atlas options go before the command",
  examples: ["atlas run --profile app:web,env:dev bun dev --hot", "atlas run --cwd apps/web -- make test"],
  name: "run",
  passthrough: true,
  positionals: positionals({
    command: { description: "Command and its arguments, passed on unchanged", required: true, variadic: true },
  }),
  run: async (ctx) => {
    const cwd = resolveWorkingDirectory(ctx.args.cwd, CWD_USAGE);
    const profiles = parseProfileOption(ctx.args.profile, PROFILE_USAGE);
    const env = buildRunEnvironment(cwd, profiles);
    return await runChild((ownGroup) => spawnChild(ctx.positionals.command, cwd, env, ownGroup));
  },
});

function buildRunEnvironment(cwd: string, profiles?: string[]): Record<string, string> {
  const resolved = resolveAtlasEnv(loadAtlasConfig({ cwd }), { profiles });
  const baseEnv = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );

  return { ...baseEnv, ...resolved.env };
}

function spawnChild(command: string[], cwd: string, env: Record<string, string>, ownGroup: boolean): Child {
  try {
    return Bun.spawn(command, { cwd, detached: ownGroup, env, stderr: "inherit", stdin: "inherit", stdout: "inherit" });
  } catch (error) {
    throw spawnFailure(command[0] ?? "", error);
  }
}

function spawnFailure(name: string, error: unknown): Exit {
  const code = errorCode(error);
  if (code === "ENOENT") {
    return new Exit(
      `Command not found: ${name}`,
      "Check that it is installed and on PATH",
      COMMAND_NOT_FOUND_EXIT_CODE,
    );
  }
  if (code === "EACCES") {
    return new Exit(
      `Command is not executable: ${name}`,
      "Check the executable permissions",
      COMMAND_NOT_EXECUTABLE_EXIT_CODE,
    );
  }
  return new Exit(
    `Failed to start command: ${name}${code ? ` (${code})` : ""}`,
    "Check the command, its arguments and the resolved environment",
    undefined,
    { tag: SPAWN_FAILED_TAG },
  );
}

export async function runChild(spawn: (ownGroup: boolean) => Child): Promise<number> {
  const terminalOwnsInterrupts = hasTerminal();
  const ownGroup = !terminalOwnsInterrupts && process.platform !== WINDOWS_PLATFORM;
  const early: NodeJS.Signals[] = [];
  let child: Child | undefined;
  const deliver = (target: Child, signal: NodeJS.Signals): void => {
    if (ownGroup) signalGroup(target, signal);
    else target.kill(signal);
  };
  const forward = (signal: NodeJS.Signals): void => {
    if (child === undefined) early.push(signal);
    else deliver(child, signal);
  };
  const handlers = [...FORWARDED_SIGNALS, ...TERMINAL_SIGNALS].map((signal) => {
    const fromTerminal = terminalOwnsInterrupts && (TERMINAL_SIGNALS as readonly string[]).includes(signal);
    const handler = fromTerminal ? () => undefined : () => forward(signal);
    process.on(signal, handler);
    return { handler, signal };
  });

  try {
    child = spawn(ownGroup);
    for (const signal of early) deliver(child, signal);
    return await child.exited;
  } finally {
    for (const { handler, signal } of handlers) process.off(signal, handler);
  }
}

function signalGroup(child: Child, signal: NodeJS.Signals): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function hasTerminal(): boolean {
  return (
    process.stdin.isTTY === true ||
    process.stdout.isTTY === true ||
    process.stderr.isTTY === true ||
    hasControllingTerminal()
  );
}

function hasControllingTerminal(): boolean {
  try {
    closeSync(openSync(CONTROLLING_TERMINAL, PROBE_FLAGS));
    return true;
  } catch {
    return false;
  }
}
