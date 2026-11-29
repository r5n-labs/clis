import { guardArgv } from "../argv";
import { runProcess } from "../process";
import type { StdinSecret } from "../secret";

export type AppleContainerFailure =
  | "failed"
  | "invalid-name"
  | "missing"
  | "no-network"
  | "not-ready"
  | "refused-config"
  | "timeout"
  | "unavailable"
  | "wrong-guest";

export type AppleContainerLimits = {
  callMs: number;
  createMs: number;
  pollMs: number;
  readyMs: number;
  runnerMs: number;
  stopMs: number;
};

export type ToolCall = { check?: boolean; maxOutputChars?: number; stdin?: StdinSecret; timeoutMs?: number };

export type ToolOutput = { exitCode: number; stderr: string; stdout: string };

export type ContainerTool = {
  binary: string;
  limits: AppleContainerLimits;
  recover(): void;
  run(operation: string, target: string, args: readonly string[], call?: ToolCall): Promise<ToolOutput>;
  unavailable(): boolean;
};

export class AppleContainerError extends Error {
  readonly _tag = "AppleContainerError";

  constructor(
    readonly reason: AppleContainerFailure,
    readonly operation: string,
    readonly target: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`Could not ${operation} ${target}: ${detail}`, options);
    this.name = "AppleContainerError";
  }
}

export const APPLE_CONTAINER_TOOL = "container";
export const TIMEOUTS_BEFORE_UNAVAILABLE = 3;

const MS_PER_SECOND = 1000;
const STDERR_TAIL_LINES = 10;
const REDACTED = "[redacted]";
const OUTPUT_LIMIT_CHARS = 4 * 1024 * 1024;

export const DEFAULT_LIMITS: AppleContainerLimits = {
  callMs: 60 * MS_PER_SECOND,
  createMs: 10 * 60 * MS_PER_SECOND,
  pollMs: MS_PER_SECOND,
  readyMs: 5 * 60 * MS_PER_SECOND,
  runnerMs: 60 * MS_PER_SECOND,
  stopMs: 2 * 60 * MS_PER_SECOND,
};

export function containerTool(binary: string, limits: AppleContainerLimits): ContainerTool {
  let timeoutsInARow = 0;
  let unavailable = false;

  const run = async (
    operation: string,
    target: string,
    args: readonly string[],
    call: ToolCall = {},
  ): Promise<ToolOutput> => {
    guardArgv("apple-container", args, call.stdin);
    const timeoutMs = call.timeoutMs ?? limits.callMs;
    const input = call.stdin ? new TextEncoder().encode(call.stdin.line()) : undefined;
    try {
      const maxOutputChars = call.maxOutputChars ?? OUTPUT_LIMIT_CHARS;
      const result = await start(operation, target, [binary, ...args], { input, maxOutputChars, timeoutMs });
      if (result.timedOut) {
        timeoutsInARow += 1;
        unavailable ||= timeoutsInARow >= TIMEOUTS_BEFORE_UNAVAILABLE;
        const seconds = timeoutMs / MS_PER_SECOND;
        throw new AppleContainerError("timeout", operation, target, `${binary} did not finish within ${seconds} s`);
      }
      timeoutsInARow = 0;
      const output = {
        exitCode: result.exitCode,
        stderr: redact(result.stderr, call.stdin),
        stdout: redact(result.stdout, call.stdin),
      };
      if (output.exitCode === 0 || call.check === false) return output;
      throw new AppleContainerError("failed", operation, target, failure(binary, output));
    } finally {
      input?.fill(0);
    }
  };

  const recover = () => {
    timeoutsInARow = 0;
    unavailable = false;
  };

  return { binary, limits, recover, run, unavailable: () => unavailable };
}

async function start(
  operation: string,
  target: string,
  argv: readonly string[],
  options: { input: Uint8Array | undefined; maxOutputChars: number; timeoutMs: number },
) {
  try {
    return await runProcess(argv, options);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new AppleContainerError("missing", operation, target, `${argv[0]} could not start (${reason})`, {
      cause: error,
    });
  }
}

function redact(text: string, secret: StdinSecret | undefined): string {
  return secret?.contains(text) ? REDACTED : text;
}

function failure(binary: string, output: ToolOutput): string {
  const tail = output.stderr.trim().split("\n").slice(-STDERR_TAIL_LINES).join("\n");
  return `${binary} exited with code ${output.exitCode}${tail ? `\n${tail}` : ""}`;
}
