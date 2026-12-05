import { errorMessage } from "@r5n/cli-core";
import { guardArgv } from "./argv";
import { runProcess } from "./process";
import type { StdinSecret } from "./secret";
import type { DriverId, HostFinding } from "./types";

export type ToolCall = {
  check?: boolean;
  echo?: boolean;
  input?: string;
  maxOutputChars?: number;
  stdin?: StdinSecret;
  timeoutMs?: number;
};

export type ToolOutput = { exitCode: number; stderr: string; stdout: string };

export type ToolRunner = {
  recover(): void;
  run(operation: string, target: string, args: readonly string[], call?: ToolCall): Promise<ToolOutput>;
  unavailable(): boolean;
};

type ToolErrorClass = new (
  reason: "failed" | "missing" | "timeout",
  operation: string,
  target: string,
  detail: string,
  options?: ErrorOptions,
) => Error;

export type ToolRunnerOptions = {
  binary: string;
  callMs: number;
  driver: DriverId;
  env?: Record<string, string | undefined>;
  error: ToolErrorClass;
};

export const TIMEOUTS_BEFORE_UNAVAILABLE = 3;

const MS_PER_SECOND = 1000;
const STDERR_TAIL_LINES = 10;
const REDACTED = "[redacted]";
const OUTPUT_LIMIT_CHARS = 4 * 1024 * 1024;

export function createToolRunner({ binary, callMs, driver, env, error: ToolError }: ToolRunnerOptions): ToolRunner {
  let timeoutsInARow = 0;
  let unavailable = false;

  const start = async (
    operation: string,
    target: string,
    args: readonly string[],
    options: Parameters<typeof runProcess>[1],
  ) => {
    try {
      return await runProcess([binary, ...args], options);
    } catch (cause) {
      throw new ToolError("missing", operation, target, `${binary} could not start (${errorMessage(cause)})`, {
        cause,
      });
    }
  };

  const run: ToolRunner["run"] = async (operation, target, args, call = {}) => {
    guardArgv(driver, args, call.stdin);
    const timeoutMs = call.timeoutMs ?? callMs;
    const text = call.stdin ? call.stdin.line() : call.input;
    const input = text === undefined ? undefined : new TextEncoder().encode(text);
    try {
      const maxOutputChars = call.maxOutputChars ?? OUTPUT_LIMIT_CHARS;
      const result = await start(operation, target, args, { echo: call.echo, env, input, maxOutputChars, timeoutMs });
      if (result.timedOut) {
        timeoutsInARow += 1;
        unavailable ||= timeoutsInARow >= TIMEOUTS_BEFORE_UNAVAILABLE;
        const seconds = timeoutMs / MS_PER_SECOND;
        throw new ToolError("timeout", operation, target, `${binary} did not finish within ${seconds} s`);
      }
      timeoutsInARow = 0;
      const output = {
        exitCode: result.exitCode,
        stderr: redact(result.stderr, call.stdin),
        stdout: redact(result.stdout, call.stdin),
      };
      if (output.exitCode === 0 || call.check === false) return output;
      throw new ToolError("failed", operation, target, failure(binary, output));
    } finally {
      input?.fill(0);
    }
  };

  const recover = () => {
    timeoutsInARow = 0;
    unavailable = false;
  };

  return { recover, run, unavailable: () => unavailable };
}

export function unresponsiveFinding(tool: string): HostFinding {
  return {
    code: "unresponsive",
    detail: `${TIMEOUTS_BEFORE_UNAVAILABLE} ${tool} calls in a row timed out, so Hydra starts no new guests on this driver`,
    fix: "Running guests keep their jobs; new guests start again once a host check finds the tool answering",
    level: "error",
  };
}

function redact(text: string, secret: StdinSecret | undefined): string {
  return secret?.contains(text) ? REDACTED : text;
}

function failure(binary: string, output: ToolOutput): string {
  const tail = output.stderr.trim().split("\n").slice(-STDERR_TAIL_LINES).join("\n");
  return `${binary} exited with code ${output.exitCode}${tail ? `\n${tail}` : ""}`;
}
