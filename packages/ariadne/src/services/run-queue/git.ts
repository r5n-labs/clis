import { resolve } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { absolutePathEnvironment } from "../absolute-path";
import { DETACHED_GIT_ENVIRONMENT } from "../git-environment";
import { onInterrupt } from "../interrupts";
import { signalGroup } from "../process-group";
import { FATAL, type GitOutput, gitErrors, runGit, SUCCESS } from "../repo";
import { STATE_DIRECTORY } from "../store";

export type LimitedOutput = { exitCode: number; started: boolean; timedOut: boolean; tail: string };

export const RUN_GIT_FAILED = "RunGitFailed";

const NO = 1;
const NOT_STARTED = 127;
const MS_PER_SECOND = 1000;
const MAX_TIMER_MS = 2_147_483_647;
const TAIL_LINES = 20;
const LINE_BREAK = "\n";

export async function git(cwd: string, args: readonly string[], allowed: readonly number[] = [SUCCESS]) {
  return runGit(cwd, args, { allowedExitCodes: allowed, env: DETACHED_GIT_ENVIRONMENT });
}

export async function taskGit(cwd: string, args: readonly string[], allowed?: readonly number[]): Promise<GitOutput> {
  try {
    return await git(cwd, args, allowed);
  } catch (error) {
    throw gitFailure(cwd, args, error);
  }
}

export function gitFailure(cwd: string, args: readonly string[], error: unknown): Exit {
  const reason = error instanceof Error ? error.message : String(error);
  return new Exit(
    `git ${args[0] ?? ""} failed in ${cwd}: ${reason}`,
    "Fix the repository state there, then run 'ari run --all' again",
    FAILURE_EXIT_CODE,
    { cause: error, tag: RUN_GIT_FAILED },
  );
}

export async function taskStateDirectory(worktree: string): Promise<string> {
  const result = await taskGit(worktree, ["rev-parse", "--git-path", STATE_DIRECTORY]);
  return resolve(worktree, result.stdout.trim());
}

export async function taskHead(worktree: string): Promise<string> {
  return (await taskGit(worktree, ["rev-parse", "--verify", "HEAD^{commit}"])).stdout.trim();
}

export async function revision(cwd: string, ref: string): Promise<string | null> {
  const args = ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`];
  const result = await git(cwd, args, [SUCCESS, NO]);
  return result.exitCode === SUCCESS ? result.stdout.trim() : null;
}

export async function ancestor(cwd: string, older: string, newer: string): Promise<boolean> {
  const result = await git(cwd, ["merge-base", "--is-ancestor", older, newer], [SUCCESS, NO]);
  return result.exitCode === SUCCESS;
}

export async function moveRef(cwd: string, ref: string, to: string, from: string): Promise<boolean> {
  const result = await git(cwd, ["update-ref", ref, to, from], [SUCCESS, NO, FATAL]);
  return result.exitCode === SUCCESS;
}

export async function deleteRef(cwd: string, ref: string, expected: string): Promise<boolean> {
  const result = await git(cwd, ["update-ref", "-d", ref, expected], [SUCCESS, NO, FATAL]);
  return result.exitCode === SUCCESS;
}

export function shortError(stderr: string): string {
  return gitErrors(stderr);
}

export async function runLimited(cwd: string, argv: readonly string[], seconds: number): Promise<LimitedOutput> {
  const spawned = spawnLimited(cwd, argv);
  if (typeof spawned === "string") return { exitCode: NOT_STARTED, started: false, tail: spawned, timedOut: false };
  const child = spawned;
  const release = onInterrupt(() => signalGroup(child.pid, "SIGKILL"));
  const deadline = { timedOut: false };
  const timer = setTimeout(
    () => {
      deadline.timedOut = true;
      signalGroup(child.pid, "SIGKILL");
    },
    Math.min(seconds * MS_PER_SECOND, MAX_TIMER_MS),
  );
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    const output = `${stdout}${stderr}`;
    if (output.length > 0) process.stderr.write(output.endsWith(LINE_BREAK) ? output : `${output}${LINE_BREAK}`);
    return { exitCode, started: true, tail: lastLines(output), timedOut: deadline.timedOut };
  } finally {
    clearTimeout(timer);
    signalGroup(child.pid, "SIGKILL");
    release();
  }
}

export function lastLines(text: string, count = TAIL_LINES): string {
  const lines = text.split(LINE_BREAK).filter((line) => line.trim().length > 0);
  return lines.slice(-count).join(LINE_BREAK);
}

export function reasonOf(error: Exit): string {
  return error.hint === undefined || error.hint.length === 0 ? error.message : `${error.message}; ${error.hint}`;
}

function spawnLimited(cwd: string, argv: readonly string[]) {
  try {
    return Bun.spawn([...argv], {
      cwd,
      detached: true,
      env: { ...process.env, ...absolutePathEnvironment(), ...DETACHED_GIT_ENVIRONMENT },
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
    });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
