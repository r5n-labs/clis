import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const EXECUTABLE_MODE = 0o755;
const INTERLOPER_SCRIPT = join(import.meta.dir, "release-interloper.ts");
const LOCK_HOLDER_SCRIPT = join(import.meta.dir, "release-run-lock-holder.ts");
const LOCKED_SIGNAL = "locked";

export type InterloperAction =
  | { kind: "drop-run-lock" }
  | { kind: "push"; remote: string }
  | { kind: "take-over"; config: string; configText: string; stone: string };

export type InterloperPlan = { action: InterloperAction; realGit: string };

export type InterloperTrigger = {
  afterGit?: boolean;
  armOn?: string;
  failFired?: boolean;
  fireOn: string;
  matchPrefix?: boolean;
};

export type GitInterloper = { env: Record<string, string | undefined>; fired: () => boolean };

export async function createGitInterloper(
  root: string,
  trigger: InterloperTrigger,
  action: InterloperAction,
): Promise<GitInterloper> {
  const directory = join(root, ".git", "interloper");
  const bin = join(directory, "bin");
  const armed = join(directory, "armed");
  const fired = join(directory, "fired");
  const planPath = join(directory, "plan.json");
  const realGit = await resolveRealGit();
  mkdirSync(bin, { recursive: true });
  const plan: InterloperPlan = { action, realGit };
  writeFileSync(planPath, JSON.stringify(plan));
  if (!trigger.armOn) writeFileSync(armed, "");

  const output = join(directory, "output");
  const pattern = `${shell(trigger.fireOn)}${trigger.matchPrefix ? "*" : ""}`;
  const interlope = `${shell(process.execPath)} ${shell(INTERLOPER_SCRIPT)} ${shell(planPath)} >&2 || exit 99`;
  const lines = [
    "#!/bin/sh",
    `if [ ! -f ${shell(fired)} ]; then`,
    `  if [ -f ${shell(armed)} ] && case "$*" in ${pattern}) true ;; *) false ;; esac; then`,
    `    : > ${shell(fired)}`,
    trigger.afterGit
      ? `    ${shell(realGit)} "$@" > ${shell(output)}; code=$?; ${interlope}; cat ${shell(output)}; exit $code`
      : `    ${interlope}`,
    trigger.failFired ? "    exit 1" : "",
    "  fi",
    trigger.armOn ? `  if [ "$*" = ${shell(trigger.armOn)} ]; then : > ${shell(armed)}; fi` : "",
    "fi",
    `exec ${shell(realGit)} "$@"`,
  ];
  writeFileSync(join(bin, "git"), `${lines.filter(Boolean).join("\n")}\n`, { mode: EXECUTABLE_MODE });

  return { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, fired: () => existsSync(fired) };
}

const shell = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

async function resolveRealGit(): Promise<string> {
  return (await Bun.$`which git`.text()).trim();
}

export type StalledPush = { env: Record<string, string | undefined>; release: () => void; started: () => boolean };

export async function createStalledPush(root: string): Promise<StalledPush> {
  const directory = join(root, ".git", "stalled-push");
  const bin = join(directory, "bin");
  const started = join(directory, "started");
  const go = join(directory, "go");
  mkdirSync(bin, { recursive: true });
  const lines = [
    "#!/bin/sh",
    'if [ "$1" = push ]; then',
    `  : > ${shell(started)}`,
    `  while [ ! -f ${shell(go)} ] && [ -d ${shell(directory)} ]; do sleep 0.05; done`,
    `  exec ${shell(await resolveRealGit())} "$@" 2>> ${shell(join(directory, "push.log"))}`,
    "fi",
    `exec ${shell(await resolveRealGit())} "$@"`,
  ];
  writeFileSync(join(bin, "git"), `${lines.join("\n")}\n`, { mode: EXECUTABLE_MODE });

  return {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    release: () => {
      if (existsSync(directory)) writeFileSync(go, "");
    },
    started: () => existsSync(started),
  };
}

export type RunLockHolder = { kill: () => Promise<void>; release: () => Promise<void> };

export async function holdReleaseRunLock(root: string): Promise<RunLockHolder> {
  const child = Bun.spawn([process.execPath, LOCK_HOLDER_SCRIPT], {
    cwd: root,
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
  });
  const reader = child.stdout.getReader();
  const { value } = await reader.read();
  reader.releaseLock();
  if (!new TextDecoder().decode(value).startsWith(LOCKED_SIGNAL)) {
    child.kill("SIGKILL");
    throw new Error(`Run lock holder did not take the lock: ${await new Response(child.stderr).text()}`);
  }

  return {
    kill: async () => {
      child.kill("SIGKILL");
      await child.exited;
    },
    release: async () => {
      await child.stdin.end();
      const exitCode = await child.exited;
      if (exitCode !== 0) throw new Error(`Run lock holder exited with ${exitCode}`);
    },
  };
}
