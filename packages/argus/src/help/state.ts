import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { record } from "../config/validation";
import { CACHE_DIRECTORY, REPORTS_DIRECTORY } from "../constants";
import { isSettled } from "../reports/candidates";
import {
  EVALUATIONS_DIRECTORY,
  isStaleLock,
  LOCK_FILE,
  PENDING_DIRECTORY,
  reclaimFile,
} from "../storage/EvaluationStore";
import { RUN_REPORT_NAME } from "../storage/RunReports";
import { indexFile, LATEST_SNAPSHOT_FILE, reviewsDirectory, templateFile } from "../verification/ReviewSnapshotStore";
import { hashValue } from "../verification/schema";
import { parseSnapshotIndex } from "../verification/snapshot-index";
import { parseSubmission } from "../verification/submission";

export const MAX_STATE_FILE_BYTES = 2 * 1024 * 1024;

export type LockState = "none" | "live" | "stale" | "reclaiming";
export type RunCounts = { pending: number; blocked: number };
export type ReviewState = {
  lock: LockState;
  journals: boolean;
  evaluations: boolean;
  lastRun: RunCounts | undefined;
  snapshot: boolean;
  completedTemplate: string | undefined;
  openCandidates: boolean;
};

function readSmallJson(path: string): unknown {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (!stats?.isFile() || stats.size > MAX_STATE_FILE_BYTES) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

function names(directory: string): string[] {
  try {
    return readdirSync(directory);
  } catch {
    return [];
  }
}

function lockState(cache: string): LockState {
  const path = join(cache, LOCK_FILE);
  if (!existsSync(path)) return "none";
  if (!isStaleLock(path)) return "live";
  const guard = reclaimFile(path);
  return existsSync(guard) && !isStaleLock(guard) ? "reclaiming" : "stale";
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function lastRun(reports: string): RunCounts | undefined {
  const newest = names(reports)
    .filter((name) => RUN_REPORT_NAME.test(name))
    .sort()
    .at(-1);
  if (newest === undefined) return undefined;
  try {
    const { pending, blocked } = record(record(readSmallJson(join(reports, newest)), "run report").summary, "summary");
    return { pending: count(pending), blocked: count(blocked) };
  } catch {
    return undefined;
  }
}

function latestSnapshotId(reviews: string): string | undefined {
  try {
    return hashValue(record(readSmallJson(join(reviews, LATEST_SNAPSHOT_FILE)), "latest snapshot").snapshotId);
  } catch {
    return undefined;
  }
}

function completedTemplate(reviews: string, snapshotId: string): string | undefined {
  const path = templateFile(reviews, snapshotId, "candidates");
  try {
    const { verdicts } = parseSubmission(readSmallJson(path));
    return verdicts.some((item) => item.verdict !== "") ? path : undefined;
  } catch {
    return undefined;
  }
}

function openCandidates(reviews: string, snapshotId: string): boolean {
  try {
    const index = parseSnapshotIndex(readSmallJson(indexFile(reviews, snapshotId)));
    return index.candidates.some((item) => !isSettled(item.verification));
  } catch {
    return false;
  }
}

export function readReviewState(stateDir: string): ReviewState {
  const cache = join(stateDir, CACHE_DIRECTORY);
  const reviews = reviewsDirectory(stateDir);
  const snapshot = existsSync(join(reviews, LATEST_SNAPSHOT_FILE));
  const snapshotId = snapshot ? latestSnapshotId(reviews) : undefined;
  return {
    lock: lockState(cache),
    journals: names(join(cache, PENDING_DIRECTORY)).some((name) => name.endsWith(".json")),
    evaluations: existsSync(join(cache, EVALUATIONS_DIRECTORY)),
    lastRun: lastRun(join(stateDir, REPORTS_DIRECTORY)),
    snapshot,
    completedTemplate: snapshotId === undefined ? undefined : completedTemplate(reviews, snapshotId),
    openCandidates: snapshotId !== undefined && openCandidates(reviews, snapshotId),
  };
}
