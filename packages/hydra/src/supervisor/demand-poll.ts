import { stdinSecret } from "../drivers/secret";
import { GitHubApiError, type GitHubClient } from "../github/client";
import { DEFAULT_RUNNER_GROUP_ID, findLabelledRunner, generateRunnerJit, type RestJitRunner } from "../github/jit";
import { jobMatches, type QueuedJobReader } from "../github/queued-jobs";
import { findRunnerGroup } from "../github/runner-groups";
import { deleteRunner } from "../github/runners";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import {
  advertisedCapacity,
  type DemandClock,
  DemandError,
  type DemandHooks,
  type DemandSource,
  type DemandState,
  type MintedRunner,
  type RunnerRelease,
  SYSTEM_DEMAND_CLOCK,
} from "./demand";
import type { SlotRecord } from "./slot-machine";

export type PollDemandOptions = DemandHooks & {
  capacity: () => number;
  clock?: DemandClock;
  github: GitHubClient;
  intervalMs?: number;
  labels: readonly string[];
  pool: string;
  reader: QueuedJobReader;
  runnerGroup?: string;
  slots: () => readonly SlotRecord[];
  url: string;
};

export const POLL_INTERVAL_MS = 20_000;

const HTTP_CONFLICT = 409;
const RELEASES: Record<"busy" | "deleted" | "gone", RunnerRelease> = { busy: "busy", deleted: "removed", gone: "gone" };

export function createPollDemand(options: PollDemandOptions): DemandSource {
  const { github, labels, pool, reader } = options;
  const target: GitHubTarget = parseGitHubUrl(options.url);
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const intervalMs = options.intervalMs ?? POLL_INTERVAL_MS;
  let queued = 0;
  let runnerGroupId: number | undefined;
  let state: DemandState = "idle";
  let detail: string | undefined;
  let controller: AbortController | undefined;
  let loop: Promise<void> | undefined;

  const enter = (next: DemandState, text?: string): void => {
    state = next;
    detail = text;
  };

  async function resolveGroup(): Promise<number> {
    if (target.kind === "repo") return DEFAULT_RUNNER_GROUP_ID;
    const name = options.runnerGroup;
    const group = name === undefined ? undefined : await findRunnerGroup(github, target.org, name);
    if (group) return group.id;
    throw new DemandError(
      pool,
      "Start the polled demand",
      "runner-group-missing",
      `${target.org} has no runner group named ${name ?? "(none set)"}`,
    );
  }

  async function run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        queued = await reader.queued(signal);
        if (signal.aborted) return;
        enter("polling");
        await options.onDemand?.(signal);
      } catch (error) {
        if (signal.aborted) return;
        queued = 0;
        enter("retrying", error instanceof Error ? error.message : String(error));
      }
      await clock.sleep(intervalMs, signal);
    }
  }

  async function jit(name: string): Promise<RestJitRunner> {
    if (runnerGroupId === undefined) {
      throw new DemandError(pool, `Mint a runner for slot ${name}`, "not-started", "the demand source has not started");
    }
    return generateRunnerJit(github, target, { labels, name, runnerGroupId });
  }

  function minted({ encodedJitConfig, runner }: RestJitRunner): MintedRunner {
    return { jit: stdinSecret(encodedJitConfig), runner: { id: runner.id, name: runner.name } };
  }

  return {
    desired(): number {
      const busy = options.slots().filter((slot) => slot.pool === pool && slot.phase === "busy").length;
      return Math.min(advertisedCapacity(options.capacity()), busy + queued);
    },

    kind: "poll",

    async mint(slot: string): Promise<MintedRunner> {
      const operation = `Mint a just-in-time runner for slot ${slot}`;
      try {
        return minted(await jit(slot));
      } catch (error) {
        if (!(error instanceof GitHubApiError) || error.status !== HTTP_CONFLICT) throw error;
      }
      const existing = await findLabelledRunner(github, target, slot);
      if (existing && !jobMatches(labels, existing.labels)) {
        throw new DemandError(pool, operation, "runner-exists", `a runner named ${slot} lacks the pool's labels`);
      }
      if (existing && (existing.busy || (await deleteRunner(github, target, existing.id)) === "busy")) {
        throw new DemandError(pool, operation, "runner-exists", `the runner ${slot} is running a job`);
      }
      return minted(await jit(slot));
    },

    pool,

    async release(runner): Promise<RunnerRelease> {
      return RELEASES[await deleteRunner(github, target, runner.id)];
    },

    async start(): Promise<void> {
      if (loop) return;
      runnerGroupId = await resolveGroup();
      const current = new AbortController();
      controller = current;
      loop = run(current.signal);
    },

    status: () => ({ demand: queued, detail, kind: "poll", pool, state }),

    async stop(): Promise<void> {
      controller?.abort();
      await loop;
      controller = undefined;
      loop = undefined;
      enter("stopped");
    },
  };
}
