import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { readString, requireRecord, ValidationError } from "../../domain/validate";
import { parseReportText } from "../run-queue/report";
import type { RunQueueReport } from "../run-queue/report-schema";
import { selfArgv, stopWorkers, workerEnvironment } from "../run-worker-process";

export type PassOptions = { agent?: string; model?: string; workers?: number };
export type PassError = { tag: string; message: string; hint: string | null; exitCode: number };
export type PassResult =
  | { kind: "report"; report: RunQueueReport }
  | { kind: "error"; error: PassError }
  | { kind: "none"; exitCode: number | null };
export type Pass = { result: Promise<PassResult>; stop: () => Promise<void> };

const CHILD_OUTPUT = "the output of the pass";

export function passArgv(options: PassOptions): string[] {
  return selfArgv([
    "run",
    "--all",
    "--json",
    ...(options.agent === undefined ? [] : ["--agent", options.agent]),
    ...(options.model === undefined ? [] : ["--model", options.model]),
    ...(options.workers === undefined ? [] : ["--workers", String(options.workers)]),
  ]);
}

export function startPass(root: string, options: PassOptions): Pass {
  const child = spawnPass(root, options);
  const result = Promise.all([new Response(child.stdout).text(), child.exited]).then(([text, exitCode]) =>
    readPassResult(text, exitCode),
  );
  return { result, stop: () => stopWorkers([child]) };
}

export function readPassResult(text: string, exitCode: number | null): PassResult {
  const none: PassResult = { exitCode, kind: "none" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return none;
  }
  try {
    const document = requireRecord(parsed, CHILD_OUTPUT);
    if (document.error !== undefined) return { error: errorOf(document.error), kind: "error" };
    return { kind: "report", report: parseReportText(text, CHILD_OUTPUT) };
  } catch (error) {
    if (error instanceof Exit || error instanceof ValidationError) return none;
    throw error;
  }
}

function errorOf(value: unknown): PassError {
  const raw = requireRecord(value, "error");
  const hint = raw.hint === undefined || raw.hint === null ? null : readString(raw.hint, "error.hint");
  const exitCode = Number.isInteger(raw.exitCode) ? Number(raw.exitCode) : FAILURE_EXIT_CODE;
  return { exitCode, hint, message: readString(raw.message, "error.message"), tag: readString(raw._tag, "error._tag") };
}

function spawnPass(root: string, options: PassOptions): Bun.Subprocess<"ignore", "pipe", "inherit"> {
  try {
    return Bun.spawn(passArgv(options), {
      cwd: root,
      env: workerEnvironment(),
      stderr: "inherit",
      stdin: "ignore",
      stdout: "pipe",
    });
  } catch (error) {
    throw new Exit(
      `ari run --watch could not start a pass: ${error instanceof Error ? error.message : String(error)}`,
      "Run 'ari run --all --watch' again",
      FAILURE_EXIT_CODE,
      { cause: error },
    );
  }
}
