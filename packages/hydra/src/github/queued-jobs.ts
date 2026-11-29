import { array, fail, number, object, string } from "banditypes";
import type { GitHubClient } from "./client";

export type RepositoryRef = { owner: string; repo: string };

export type QueuedJobReader = { queued(signal: AbortSignal): Promise<number> };

export type QueuedJobReaderOptions = {
  client: GitHubClient;
  labels: readonly string[];
  repositories: () => Promise<readonly RepositoryRef[]>;
};

export const ACTIVE_RUN_STATUSES = ["queued", "in_progress"] as const;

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

export function createQueuedJobReader({ client, labels, repositories }: QueuedJobReaderOptions): QueuedJobReader {
  async function activeRuns(repository: RepositoryRef, name: string): Promise<number[]> {
    const ids = new Set<number>();
    for (const status of ACTIVE_RUN_STATUSES) {
      const runs = await client.paginate({
        item: runSchema,
        key: "workflow_runs",
        operation: `List the ${status} workflow runs of ${name}`,
        path: `${repositoryPath(repository)}/actions/runs?status=${status}`,
      });
      for (const run of runs) ids.add(run.id);
    }
    return [...ids];
  }

  async function queuedIn(repository: RepositoryRef, signal: AbortSignal): Promise<number> {
    const name = `${repository.owner}/${repository.repo}`;
    let count = 0;
    for (const runId of await activeRuns(repository, name)) {
      if (signal.aborted) return count;
      const jobs = await client.paginate({
        item: jobSchema,
        key: "jobs",
        operation: `List the jobs of workflow run ${runId} of ${name}`,
        path: `${repositoryPath(repository)}/actions/runs/${runId}/jobs?filter=latest`,
      });
      count += jobs.filter((job) => job.status === QUEUED && jobMatches(job.labels, labels)).length;
    }
    return count;
  }

  return {
    async queued(signal: AbortSignal): Promise<number> {
      let total = 0;
      for (const repository of await repositories()) {
        if (signal.aborted) break;
        total += await queuedIn(repository, signal);
      }
      return total;
    },
  };
}
