import { createToolRunner, type ToolRunner } from "../tool-runner";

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

export type ContainerTool = ToolRunner & { binary: string; limits: AppleContainerLimits };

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

const MS_PER_SECOND = 1000;

export const DEFAULT_LIMITS: AppleContainerLimits = {
  callMs: 60 * MS_PER_SECOND,
  createMs: 10 * 60 * MS_PER_SECOND,
  pollMs: MS_PER_SECOND,
  readyMs: 5 * 60 * MS_PER_SECOND,
  runnerMs: 60 * MS_PER_SECOND,
  stopMs: 2 * 60 * MS_PER_SECOND,
};

export function containerTool(binary: string, limits: AppleContainerLimits): ContainerTool {
  const runner = createToolRunner({
    binary,
    callMs: limits.callMs,
    driver: "apple-container",
    error: AppleContainerError,
  });
  return { binary, limits, ...runner };
}
