import { closeSync, fchmodSync, openSync, readFileSync } from "node:fs";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { readEnum, readNullableString, readObject, readString } from "../domain/validate";
import { DETACHED_GIT_ENVIRONMENT } from "./git-environment";
import { startToken } from "./process-identity";
import { PRIVATE_FILE_MODE, privateDirectory } from "./run-ledger/turns";
import { RUN_VARIABLE } from "./run-marker";
import { type RunPaths, type WorkerFiles, workerDirectory, workerFiles } from "./run-queue/paths";

export type WorkerOptions = { agent?: string; model?: string };
export type StartedWorker = { pid: number; start: string | null; child: Bun.Subprocess; files: WorkerFiles };
export type WorkerOutcome = "done" | "blocked" | "waiting" | "unavailable";
export type WorkerReport = { outcome: WorkerOutcome; reason: string | null; waitsFor: "approval" | "contract" | null };
export type WorkerResult = { kind: "report"; report: WorkerReport } | { kind: "error"; error: Exit } | { kind: "none" };

export const WORKER_STOP_GRACE_MS = 15_000;

const RUNTIME_FLAG = "--no-env-file";
const RUNTIME_PREFIXES = ["--env-file=", "--config="];
const OUTCOMES: readonly WorkerOutcome[] = ["done", "blocked", "waiting", "unavailable"];
const WAITS_FOR = ["approval", "contract"] as const;
const REPORT_KEYS = ["task", "agent", "outcome", "waitsFor", "reason", "settles", "turns"];
const ERROR_KEYS = ["_tag", "message", "hint", "exitCode", "causes"];
const NO_SUCH_PROCESS = "ESRCH";
const TRUNCATE = "w";
const APPEND = "a";
const NO_RESULT: WorkerResult = { kind: "none" };

export function runtimeFlags(execArgv: readonly string[]): string[] {
  return execArgv.filter((flag) => flag === RUNTIME_FLAG || RUNTIME_PREFIXES.some((prefix) => flag.startsWith(prefix)));
}

export function workerArgv(id: string, options: WorkerOptions): string[] {
  return [
    process.execPath,
    ...runtimeFlags(process.execArgv),
    process.argv[1] ?? "",
    "run",
    "--task",
    id,
    "--json",
    ...(options.agent === undefined ? [] : ["--agent", options.agent]),
    ...(options.model === undefined ? [] : ["--model", options.model]),
  ];
}

export function workerEnvironment(): Record<string, string> {
  const environment: Record<string, string | undefined> = { ...process.env, ...DETACHED_GIT_ENVIRONMENT };
  delete environment[RUN_VARIABLE];
  return Object.fromEntries(
    Object.entries(environment).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

export function startWorker(
  paths: RunPaths,
  run: string,
  id: string,
  worktree: string,
  options: WorkerOptions,
): StartedWorker {
  privateDirectory(workerDirectory(paths, run));
  const files = workerFiles(paths, run, id);
  const result = privateDescriptor(files.result, TRUNCATE);
  const log = privateDescriptor(files.log, APPEND);
  try {
    const child = Bun.spawn(workerArgv(id, options), {
      cwd: worktree,
      env: workerEnvironment(),
      stderr: log,
      stdin: "ignore",
      stdout: result,
    });
    return { child, files, pid: child.pid, start: startToken(child.pid) };
  } catch (error) {
    throw new Exit(
      `ari run could not start the worker for task "${id}": ${error instanceof Error ? error.message : String(error)}`,
      "Run 'ari run --all' again, or with --workers 1",
      FAILURE_EXIT_CODE,
      { cause: error },
    );
  } finally {
    closeSync(result);
    closeSync(log);
  }
}

export async function stopWorkers(children: readonly Bun.Subprocess[]): Promise<void> {
  for (const child of children) signal(child.pid, "SIGTERM");
  const exited = Promise.all(children.map((child) => child.exited));
  await Promise.race([exited, Bun.sleep(WORKER_STOP_GRACE_MS)]);
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) signal(child.pid, "SIGKILL");
  }
  await exited;
}

export function readWorkerResult(path: string): WorkerResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return NO_RESULT;
  }
  try {
    const document = readObject(parsed, "result", [...REPORT_KEYS, "error"]);
    if (document.error !== undefined) return { error: errorOf(document.error), kind: "error" };
    const waitsFor = document.waitsFor === null ? null : readEnum(WAITS_FOR, document.waitsFor, "waitsFor");
    return {
      kind: "report",
      report: {
        outcome: readEnum(OUTCOMES, document.outcome, "outcome"),
        reason: readNullableString(document.reason, "reason"),
        waitsFor,
      },
    };
  } catch {
    return NO_RESULT;
  }
}

function errorOf(value: unknown): Exit {
  const raw = readObject(value, "error", ERROR_KEYS);
  const hint = raw.hint === undefined || raw.hint === null ? undefined : readString(raw.hint, "error.hint");
  return new Exit(readString(raw.message, "error.message"), hint, FAILURE_EXIT_CODE, {
    tag: readString(raw._tag, "error._tag"),
  });
}

function privateDescriptor(path: string, flags: string): number {
  const descriptor = openSync(path, flags, PRIVATE_FILE_MODE);
  fchmodSync(descriptor, PRIVATE_FILE_MODE);
  return descriptor;
}

function signal(pid: number, name: NodeJS.Signals): void {
  try {
    process.kill(pid, name);
  } catch (error) {
    if (errorCode(error) !== NO_SUCH_PROCESS) throw error;
  }
}
