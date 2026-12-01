import { spawn } from "node:child_process";
import { closeSync, constants, fchmodSync, openSync } from "node:fs";
import { guardArgv } from "../argv";
import { runProcess } from "../process";
import type { StdinSecret } from "../secret";

export type TartFailure =
  | "failed"
  | "invalid-name"
  | "missing"
  | "not-ready"
  | "refused-config"
  | "timeout"
  | "unavailable"
  | "wrong-guest";

export type TartLimits = {
  callMs: number;
  cloneMs: number;
  exitMs: number;
  pollMs: number;
  readyMs: number;
  runnerMs: number;
  stopMs: number;
};

export type TartCall = {
  check?: boolean;
  echo?: boolean;
  input?: string;
  maxOutputChars?: number;
  stdin?: StdinSecret;
  timeoutMs?: number;
};

export type TartOutput = { exitCode: number; stderr: string; stdout: string };

export type TartTool = {
  binary: string;
  env: Record<string, string | undefined>;
  launch(target: string, args: readonly string[], logPath: string): number;
  limits: TartLimits;
  recover(): void;
  run(operation: string, target: string, args: readonly string[], call?: TartCall): Promise<TartOutput>;
  unavailable(): boolean;
};

export class TartError extends Error {
  readonly _tag = "TartError";

  constructor(
    readonly reason: TartFailure,
    readonly operation: string,
    readonly target: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`Could not ${operation} ${target}: ${detail}`, options);
    this.name = "TartError";
  }
}

export const TART_TOOL = "tart";
export const TART_TIMEOUTS_BEFORE_UNAVAILABLE = 3;

const MS_PER_SECOND = 1000;
const MINUTE_MS = 60 * MS_PER_SECOND;
const STDERR_TAIL_LINES = 10;
const REDACTED = "[redacted]";
const OUTPUT_LIMIT_CHARS = 4 * 1024 * 1024;
const PRIVATE_FILE = 0o600;

export const DEFAULT_TART_LIMITS: TartLimits = {
  callMs: MINUTE_MS,
  cloneMs: 10 * MINUTE_MS,
  exitMs: 10 * MS_PER_SECOND,
  pollMs: 2 * MS_PER_SECOND,
  readyMs: 5 * MINUTE_MS,
  runnerMs: MINUTE_MS,
  stopMs: 2 * MINUTE_MS,
};

export function tartEnvironment(store: string): Record<string, string | undefined> {
  return { ...process.env, TART_HOME: store, TART_NO_AUTO_PRUNE: "1" };
}

export function tartTool(binary: string, limits: TartLimits, env: Record<string, string | undefined>): TartTool {
  let timeoutsInARow = 0;
  let unavailable = false;

  const run = async (operation: string, target: string, args: readonly string[], call: TartCall = {}) => {
    guardArgv("tart", args, call.stdin);
    const timeoutMs = call.timeoutMs ?? limits.callMs;
    const text = call.stdin ? call.stdin.line() : call.input;
    const input = text === undefined ? undefined : new TextEncoder().encode(text);
    try {
      const maxOutputChars = call.maxOutputChars ?? OUTPUT_LIMIT_CHARS;
      const result = await start(operation, target, [binary, ...args], {
        echo: call.echo,
        env,
        input,
        maxOutputChars,
        timeoutMs,
      });
      if (result.timedOut) {
        timeoutsInARow += 1;
        unavailable ||= timeoutsInARow >= TART_TIMEOUTS_BEFORE_UNAVAILABLE;
        throw new TartError(
          "timeout",
          operation,
          target,
          `${binary} did not finish within ${timeoutMs / MS_PER_SECOND} s`,
        );
      }
      timeoutsInARow = 0;
      const output = {
        exitCode: result.exitCode,
        stderr: redact(result.stderr, call.stdin),
        stdout: redact(result.stdout, call.stdin),
      };
      if (output.exitCode === 0 || call.check === false) return output;
      throw new TartError("failed", operation, target, failure(binary, output));
    } finally {
      input?.fill(0);
    }
  };

  const launch = (target: string, args: readonly string[], logPath: string): number => {
    guardArgv("tart", args);
    const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
    const descriptor = openSync(logPath, flags, PRIVATE_FILE);
    try {
      fchmodSync(descriptor, PRIVATE_FILE);
      const child = spawn(binary, [...args], { detached: true, env, stdio: ["ignore", descriptor, descriptor] });
      if (child.pid === undefined) throw new TartError("missing", "start", target, `${binary} could not start`);
      child.on("error", () => undefined);
      child.unref();
      return child.pid;
    } finally {
      closeSync(descriptor);
    }
  };

  const recover = () => {
    timeoutsInARow = 0;
    unavailable = false;
  };

  return { binary, env, launch, limits, recover, run, unavailable: () => unavailable };
}

async function start(
  operation: string,
  target: string,
  argv: readonly string[],
  options: Parameters<typeof runProcess>[1],
) {
  try {
    return await runProcess(argv, options);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new TartError("missing", operation, target, `${argv[0]} could not start (${reason})`, { cause: error });
  }
}

function redact(text: string, secret: StdinSecret | undefined): string {
  return secret?.contains(text) ? REDACTED : text;
}

export function failure(binary: string, output: TartOutput): string {
  const tail = output.stderr.trim().split("\n").slice(-STDERR_TAIL_LINES).join("\n");
  return `${binary} exited with code ${output.exitCode}${tail ? `\n${tail}` : ""}`;
}
