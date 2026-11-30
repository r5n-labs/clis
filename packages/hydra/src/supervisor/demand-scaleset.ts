import { stdinSecret } from "../drivers/secret";
import { type ScaleSetClient, sameLabels } from "../github/scaleset/client";
import { ScaleSetApiError } from "../github/scaleset/http";
import { runScaleSetListener } from "../github/scaleset/listener";
import type { ScaleSetSession } from "../github/scaleset/session";
import type { JitRunner, ScaleSetMessage } from "../github/scaleset/types";
import {
  advertisedCapacity,
  type DemandClock,
  DemandError,
  type DemandHooks,
  type DemandSource,
  type DemandState,
  type MintedRunner,
  SYSTEM_DEMAND_CLOCK,
} from "./demand";

export type ScaleSetDemandClient = Pick<
  ScaleSetClient,
  "findRunnerByName" | "generateJitConfig" | "getScaleSetById" | "openSession" | "removeRunner"
>;

export type SessionRetry = { alertAfterMs: number; retryMs: number; slowRetryMs: number };

export type ScaleSetDemandOptions = DemandHooks & {
  capacity: () => number;
  client: ScaleSetDemandClient;
  clock?: DemandClock;
  labels: readonly string[];
  ownerName: string;
  pool: string;
  retry?: Partial<SessionRetry>;
  runnerGroupId: number;
  scaleSetId: number;
};

type ListenOutcome = "degraded" | "retry" | "stopped";

const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1_000;

export const SESSION_RETRY: SessionRetry = {
  alertAfterMs: 5 * MS_PER_MINUTE,
  retryMs: 30 * MS_PER_SECOND,
  slowRetryMs: 60 * MS_PER_SECOND,
};

export function createScaleSetDemand(options: ScaleSetDemandOptions): DemandSource {
  const { client, labels, ownerName, pool, runnerGroupId, scaleSetId } = options;
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const retry = { ...SESSION_RETRY, ...options.retry };
  const capacity = (): number => advertisedCapacity(options.capacity());
  let assigned = 0;
  let state: DemandState = "idle";
  let detail: string | undefined;
  let controller: AbortController | undefined;
  let loop: Promise<void> | undefined;

  const enter = (next: DemandState, text?: string): void => {
    state = next;
    detail = text;
  };

  async function checkScaleSet(): Promise<void> {
    const operation = "Start the scale set demand";
    const scaleSet = await client.getScaleSetById(scaleSetId);
    if (!scaleSet) {
      throw new DemandError(
        pool,
        operation,
        "scale-set-missing",
        `scale set ${scaleSetId} no longer exists; hydra pool add creates the pool's scale set`,
      );
    }
    if (scaleSet.runnerGroupId !== runnerGroupId) {
      throw new DemandError(
        pool,
        operation,
        "runner-group-changed",
        `scale set ${scaleSet.name} moved to runner group ${scaleSet.runnerGroupId} from ${runnerGroupId}; remove the pool and add it again`,
      );
    }
    if (!sameLabels(scaleSet, labels)) {
      throw new DemandError(
        pool,
        operation,
        "labels-changed",
        `scale set ${scaleSet.name} carries other labels than the pool; remove the pool and add it again`,
      );
    }
  }

  async function connect(signal: AbortSignal): Promise<ScaleSetSession | undefined> {
    let conflictSince: number | undefined;
    let alerted = false;
    while (!signal.aborted) {
      enter("connecting");
      try {
        return await client.openSession(scaleSetId, ownerName, signal);
      } catch (error) {
        if (signal.aborted) return undefined;
        const conflict = error instanceof ScaleSetApiError && error.failure === "conflict";
        conflictSince = conflict ? (conflictSince ?? clock.now()) : undefined;
        const late = conflictSince !== undefined && clock.now() - conflictSince >= retry.alertAfterMs;
        enter(conflict ? "conflict" : "retrying", errorText(error));
        if (late && !alerted) {
          alerted = true;
          options.alert?.({
            detail: `another session has held scale set ${scaleSetId} for ${Math.round(retry.alertAfterMs / MS_PER_SECOND)} s`,
            pool,
            reason: "session-conflict",
          });
        }
        await clock.sleep(late ? retry.slowRetryMs : retry.retryMs, signal);
      }
    }
    return undefined;
  }

  function handler(session: ScaleSetSession) {
    return async (message: ScaleSetMessage | undefined, signal: AbortSignal): Promise<void> => {
      if (message) {
        const requests = [...new Set(message.jobsAvailable.map((job) => job.runnerRequestId).filter((id) => id > 0))];
        if (requests.length > 0) await session.acquireJobs(requests, signal);
        assigned = message.statistics.totalAssignedJobs;
      }
      await options.onDemand?.(signal);
    };
  }

  async function listen(session: ScaleSetSession, signal: AbortSignal): Promise<ListenOutcome> {
    enter("listening");
    try {
      await runScaleSetListener({ capacity, handle: handler(session), session, signal });
      return "stopped";
    } catch (error) {
      if (signal.aborted) return "stopped";
      if (error instanceof ScaleSetApiError && error.failure === "unsupported-message") {
        enter("degraded", error.message);
        options.alert?.({ detail: error.message, pool, reason: "unknown-message" });
        return "degraded";
      }
      enter("retrying", errorText(error));
      return "retry";
    }
  }

  async function run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const session = await connect(signal);
      if (!session) return;
      const outcome = await listen(session, signal);
      assigned = 0;
      await session.close().catch(() => undefined);
      if (outcome !== "retry") return;
      await clock.sleep(retry.retryMs, signal);
    }
  }

  function minted({ jitConfig, runner }: JitRunner): MintedRunner {
    return { jit: stdinSecret(jitConfig.reveal()), runner: { id: runner.id, name: runner.name } };
  }

  return {
    desired: () => Math.min(capacity(), assigned),

    kind: "scaleset",

    async mint(slot: string): Promise<MintedRunner> {
      const operation = `Mint a just-in-time runner for slot ${slot}`;
      try {
        return minted(await client.generateJitConfig(scaleSetId, { name: slot }));
      } catch (error) {
        if (!(error instanceof ScaleSetApiError) || error.failure !== "runner-exists") throw error;
      }
      const existing = await client.findRunnerByName(slot);
      if (existing && existing.scaleSetId !== scaleSetId) {
        throw new DemandError(pool, operation, "runner-exists", `a runner named ${slot} belongs to another scale set`);
      }
      if (existing && (await client.removeRunner(existing.id)) === "busy") {
        throw new DemandError(pool, operation, "runner-exists", `the runner ${slot} is running a job`);
      }
      return minted(await client.generateJitConfig(scaleSetId, { name: slot }));
    },

    pool,

    release: (runner) => client.removeRunner(runner.id),

    async start(): Promise<void> {
      if (loop) return;
      await checkScaleSet();
      const current = new AbortController();
      controller = current;
      loop = run(current.signal);
    },

    status: () => ({ demand: assigned, detail, kind: "scaleset", pool, state }),

    async stop(): Promise<void> {
      controller?.abort();
      await loop;
      controller = undefined;
      loop = undefined;
      enter("stopped");
    },
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
