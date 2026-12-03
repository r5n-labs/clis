import { spawn } from "node:child_process";
import { closeSync, constants, fchmodSync, openSync } from "node:fs";
import { guardArgv } from "../argv";
import { createToolRunner, type ToolRunner } from "../tool-runner";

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

export type TartTool = ToolRunner & {
  binary: string;
  env: Record<string, string | undefined>;
  launch(target: string, args: readonly string[], logPath: string): number;
  limits: TartLimits;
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

const MS_PER_SECOND = 1000;
const MINUTE_MS = 60 * MS_PER_SECOND;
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
  const runner = createToolRunner({ binary, callMs: limits.callMs, driver: "tart", env, error: TartError });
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

  return { binary, env, launch, limits, ...runner };
}
