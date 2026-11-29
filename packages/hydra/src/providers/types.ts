import type { JobHookSync } from "./job-hooks";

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

export type LogFileType = "runner" | "worker";

export type RunnerLogFile = { type: LogFileType; name: string; path: string; mtime: Date; size: number };

export interface RunnerProvider {
  download(): Promise<DownloadResult>;
  create(ids: string[]): Promise<RunnerInfo[]>;
  remove(ids: string[]): Promise<void>;
  start(ids: string[]): Promise<void>;
  stop(ids: string[]): Promise<void>;
  list(): Promise<RunnerInfo[]>;
  currentVersion(id: string): Promise<string | null>;
  update(ids: string[]): Promise<void>;
  configureJobHooks(id: string): Promise<JobHookSync>;
  logFiles(id: string): Promise<RunnerLogFile[]>;
}
