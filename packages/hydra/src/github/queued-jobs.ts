import { array, fail, number, object, string } from "banditypes";
import type { GitHubClient } from "./client";
import { createEtagCache, type EtagCache } from "./etag-cache";

export type RepositoryRef = { owner: string; repo: string };

export type QueuedJobReader = { queued(signal: AbortSignal): Promise<number> };

export type WorkflowRun = { id: number };

export type WorkflowJob = { labels: string[]; status: string };

export type QueuedJobCaches = { jobs: EtagCache<WorkflowJob>; runs: EtagCache<WorkflowRun> };

export const ACTIVE_RUN_STATUSES = ["queued", "in_progress"] as const;

export const QUEUED_JOB_ETAG_ENTRIES = 4096;

const QUEUED = "queued";

const idSchema = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const runSchema = object({ id: idSchema });
const jobSchema = object({ labels: array(string()), status: string() });

export function jobMatches(jobLabels: readonly string[], poolLabels: readonly string[]): boolean {
  if (jobLabels.length === 0) return false;
  const offered = new Set(poolLabels.map((label) => label.toLowerCase()));
  return jobLabels.every((label) => offered.has(label.toLowerCase()));
}

export function repositoryPath({ owner, repo }: RepositoryRef): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

export function repositoryKey({ owner, repo }: RepositoryRef): string {
  return `${owner}/${repo}`.toLowerCase();
}

export function createQueuedJobCaches(): QueuedJobCaches {
  return { jobs: createEtagCache(QUEUED_JOB_ETAG_ENTRIES), runs: createEtagCache(QUEUED_JOB_ETAG_ENTRIES) };
}

export async function queuedJobLabels(
  client: GitHubClient,
  repository: RepositoryRef,
  caches: QueuedJobCaches,
  signal: AbortSignal,
): Promise<string[][]> {
  const name = `${repository.owner}/${repository.repo}`;
  const path = repositoryPath(repository);
  const runIds = new Set<number>();
  for (const status of ACTIVE_RUN_STATUSES) {
    signal.throwIfAborted();
    const runs = await client.paginate({
      cache: caches.runs,
      item: runSchema,
      key: "workflow_runs",
      operation: `List the ${status} workflow runs of ${name}`,
      path: `${path}/actions/runs?status=${status}`,
    });
    for (const run of runs) runIds.add(run.id);
  }
  const queued: string[][] = [];
  for (const runId of runIds) {
    signal.throwIfAborted();
    const jobs = await client.paginate({
      cache: caches.jobs,
      item: jobSchema,
      key: "jobs",
      operation: `List the jobs of workflow run ${runId} of ${name}`,
      path: `${path}/actions/runs/${runId}/jobs?filter=latest`,
    });
    for (const job of jobs) if (job.status === QUEUED) queued.push(job.labels);
  }
  return queued;
}
