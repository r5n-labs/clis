import type { RunnerEntry } from "../types";
import type { JobHookSync } from "./job-hooks";
import type { StartOptions, StartResult, StopResult } from "./runner-process";

export const UNKNOWN_RUNNER_NAME = "unknown";

export type RunnerStatus = "running" | "stopped" | "registered" | "unknown";

export type RunnerInfo = {
  agentId?: number;
  id: string;
  name: string;
  directory: string;
  status: RunnerStatus;
  pid?: number;
  startedAt?: Date;
};

export type DownloadResult = { version: string; path: string };

export type CreateOptions = {
  onDirectoryCreated?: (directory: string) => void;
  onDirectoryRemoved?: (directory: string) => void;
};

export type LogFileType = "runner" | "worker";

export type RunnerLogFile = { type: LogFileType; name: string; path: string; mtime: Date; size: number };

export interface RunnerProvider {
  download(): Promise<DownloadResult>;
  create(ids: string[], options?: CreateOptions): Promise<RunnerInfo[]>;
  remove(entries: readonly RunnerEntry[]): Promise<void>;
  start(ids: string[], options?: StartOptions): Promise<StartResult[]>;
  stop(ids: string[]): Promise<StopResult[]>;
  busy(id: string): Promise<boolean>;
  registered(id: string): boolean;
  list(): Promise<RunnerInfo[]>;
  currentVersion(id: string): Promise<string | null>;
  update(ids: string[]): Promise<void>;
  configureJobHooks(id: string): Promise<JobHookSync>;
  logFiles(id: string): Promise<RunnerLogFile[]>;
}
