import type { GitHubClient } from "../github/client";
import { createEtagCache } from "../github/etag-cache";
import {
  createQueuedJobCaches,
  jobMatches,
  type QueuedJobReader,
  queuedJobLabels,
  type RepositoryRef,
  repositoryKey,
} from "../github/queued-jobs";
import { admittedRepositories, isGroupVisibility, type ListedRepository } from "../github/repositories";
import { findRunnerGroup, type RunnerGroup } from "../github/runner-groups";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import { type DemandClock, DemandError, SYSTEM_DEMAND_CLOCK } from "./demand";

export type PoolRepositories = () => Promise<readonly RepositoryRef[]>;

export type PolledPool = {
  labels: readonly string[];
  pool: string;
  priority: number;
  repositories: PoolRepositories;
  room(): number;
};

export type ClaimingPool = Pick<PolledPool, "labels" | "pool" | "priority"> & { room: number };

export type QueuedJob = { admittedBy: ReadonlySet<string>; labels: readonly string[] };

export type QueuedJobBoard = { reader(pool: string): QueuedJobReader };

export type QueuedJobBoardOptions = {
  client: GitHubClient;
  clock?: Pick<DemandClock, "now">;
  freshMs?: number;
  pools: readonly PolledPool[];
};

export type PoolRepositoriesOptions = {
  clock?: Pick<DemandClock, "now">;
  github: GitHubClient;
  pool: string;
  refreshMs?: number;
  runnerGroup?: string;
  url: string;
};

export const BOARD_FRESH_MS = 10_000;
export const REPOSITORY_REFRESH_MS = 5 * 60_000;

type Round = { counts: ReadonlyMap<string, number>; failures: ReadonlyMap<string, Error> };

type SharedRound = { round: Promise<Round>; signal: AbortSignal };

export function claimQueuedJobs(pools: readonly ClaimingPool[], jobs: readonly QueuedJob[]): Map<string, number> {
  const ordered = [...pools].sort((a, b) => b.priority - a.priority || (a.pool < b.pool ? -1 : 1));
  const room = new Map(ordered.map((pool) => [pool.pool, pool.room]));
  const counts = new Map(ordered.map((pool) => [pool.pool, 0]));
  const claimable = jobs
    .map((job) => ordered.filter((pool) => job.admittedBy.has(pool.pool) && jobMatches(job.labels, pool.labels)))
    .filter((candidates) => candidates.length > 0)
    .sort((a, b) => a.length - b.length);
  for (const candidates of claimable) {
    const claimant = candidates.find((pool) => (room.get(pool.pool) ?? 0) > 0) ?? candidates[0];
    if (!claimant) continue;
    counts.set(claimant.pool, (counts.get(claimant.pool) ?? 0) + 1);
    room.set(claimant.pool, (room.get(claimant.pool) ?? 0) - 1);
  }
  return counts;
}

export function createQueuedJobBoard(options: QueuedJobBoardOptions): QueuedJobBoard {
  const { client, pools } = options;
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const freshMs = options.freshMs ?? BOARD_FRESH_MS;
  const caches = createQueuedJobCaches();
  let last: { at: number; round: Round } | undefined;
  let running: SharedRound | undefined;

  async function read(signal: AbortSignal): Promise<Round> {
    const failures = new Map<string, Error>();
    const fail = (names: Iterable<string>, error: unknown): void => {
      signal.throwIfAborted();
      const cause = error instanceof Error ? error : new Error(String(error));
      for (const name of names) if (!failures.has(name)) failures.set(name, cause);
    };
    const admitting = new Map<string, { admittedBy: Set<string>; repository: RepositoryRef }>();
    for (const pool of pools) {
      try {
        for (const repository of await pool.repositories()) {
          const key = repositoryKey(repository);
          const entry = admitting.get(key) ?? { admittedBy: new Set<string>(), repository };
          entry.admittedBy.add(pool.pool);
          admitting.set(key, entry);
        }
      } catch (error) {
        fail([pool.pool], error);
      }
    }
    const jobs: QueuedJob[] = [];
    for (const { admittedBy, repository } of admitting.values()) {
      try {
        for (const labels of await queuedJobLabels(client, repository, caches, signal))
          jobs.push({ admittedBy, labels });
      } catch (error) {
        fail(admittedBy, error);
      }
    }
    const claiming = pools
      .filter((entry) => !failures.has(entry.pool))
      .map(({ labels, pool, priority, room }) => ({ labels, pool, priority, room: room() }));
    return { counts: claimQueuedJobs(claiming, jobs), failures };
  }

  function current(signal: AbortSignal): SharedRound {
    const startedAt = clock.now();
    if (last && startedAt - last.at < freshMs) return { round: Promise.resolve(last.round), signal };
    running ??= {
      round: read(signal)
        .then((round) => {
          last = { at: startedAt, round };
          return round;
        })
        .finally(() => {
          running = undefined;
        }),
      signal,
    };
    return running;
  }

  async function settled(signal: AbortSignal): Promise<Round> {
    for (;;) {
      const shared = current(signal);
      try {
        return await shared.round;
      } catch (error) {
        if (signal.aborted || !shared.signal.aborted) throw error;
      }
    }
  }

  return {
    reader(pool: string): QueuedJobReader {
      if (!pools.some((entry) => entry.pool === pool)) throw new Error(`Pool ${pool} is not on the queued job board`);
      return {
        queued: async (signal) => {
          const round = await settled(signal);
          const failure = round.failures.get(pool);
          if (failure) throw failure;
          return round.counts.get(pool) ?? 0;
        },
      };
    },
  };
}

export function createPoolRepositories(options: PoolRepositoriesOptions): PoolRepositories {
  const { github, pool } = options;
  const target: GitHubTarget = parseGitHubUrl(options.url);
  if (target.kind === "repo") {
    const only: readonly RepositoryRef[] = [{ owner: target.owner, repo: target.repo }];
    return async () => only;
  }
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const refreshMs = options.refreshMs ?? REPOSITORY_REFRESH_MS;
  const groups = createEtagCache<RunnerGroup>();
  const listed = createEtagCache<ListedRepository>();
  const operation = `Read the repositories whose jobs may reach pool ${pool}`;
  let known: { at: number; repositories: readonly RepositoryRef[] } | undefined;

  return async () => {
    const now = clock.now();
    if (known && now - known.at < refreshMs) return known.repositories;
    const name = options.runnerGroup;
    const group = name === undefined ? undefined : await findRunnerGroup(github, target.org, name, groups);
    if (!group) {
      throw new DemandError(
        pool,
        operation,
        "runner-group-missing",
        `${target.org} has no runner group named ${name ?? "(none set)"}`,
      );
    }
    const { visibility } = group;
    if (!isGroupVisibility(visibility)) {
      throw new DemandError(
        pool,
        operation,
        "runner-group-visibility",
        `the runner group ${group.name} admits repositories by ${visibility}, which Hydra does not know`,
      );
    }
    const repositories = await admittedRepositories(github, target.org, { ...group, visibility }, listed);
    known = { at: now, repositories };
    return repositories;
  };
}
