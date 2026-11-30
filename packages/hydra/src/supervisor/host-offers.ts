import type { Alert } from "../alerts/types";
import { NO_CEILING, type PoolConfig } from "../config/pools";
import { DEFAULT_POOL_PRIORITY, poolClass } from "../host/fit";
import { MAX_OFFER_POOLS, type OfferRequest, type PoolOffer } from "../host/offers";
import { advertisedCapacity, type DemandClock, liveSlots, SYSTEM_DEMAND_CLOCK } from "./demand";
import type { SlotRecord } from "./slot-machine";

export type HostOffersOptions = {
  alert?: (alert: Alert) => void;
  assigned: (pool: string) => number;
  clock?: DemandClock;
  intervalMs?: number;
  offer: (pools: readonly OfferRequest[]) => Promise<readonly PoolOffer[]>;
  pools: Readonly<Record<string, PoolConfig>>;
  slots: () => readonly SlotRecord[];
  unreachableAlertMs?: number;
};

export type HostOffers = {
  capacity(pool: string): number;
  refresh(): Promise<void>;
  start(): void;
  stop(): Promise<void>;
};

type Standing = { live: number; offer: number };

export class HostOffersError extends Error {
  readonly _tag = "HostOffersError";

  constructor(readonly pools: readonly string[]) {
    super(
      `Track the host's offers for ${pools.length} scale-set pools failed: the host daemon makes offers to at most ${MAX_OFFER_POOLS} pools of one fleet`,
    );
    this.name = "HostOffersError";
  }
}

export const OFFER_INTERVAL_MS = 10_000;
export const UNREACHABLE_ALERT_MS = 2 * 60_000;

const MS_PER_SECOND = 1000;

export function offerRequest(pool: string, config: PoolConfig, assigned: number): OfferRequest {
  const { cpus, diskGiB, memoryMiB } = config.resources;
  return {
    assigned,
    ceiling: config.ceiling,
    class: poolClass(config),
    cpus,
    diskGiB,
    memoryMiB,
    pool,
    priority: config.priority ?? DEFAULT_POOL_PRIORITY,
  };
}

export function createHostOffers(options: HostOffersOptions): HostOffers {
  const clock = options.clock ?? SYSTEM_DEMAND_CLOCK;
  const intervalMs = options.intervalMs ?? OFFER_INTERVAL_MS;
  const alertAfterMs = options.unreachableAlertMs ?? UNREACHABLE_ALERT_MS;
  const pools = Object.entries(options.pools).filter(([, config]) => config.demand === "scaleset");
  if (pools.length > MAX_OFFER_POOLS) throw new HostOffersError(pools.map(([name]) => name));
  let standing = new Map<string, Standing>();
  let failingSince: number | undefined;
  let alerted = false;
  let current: Promise<void> | undefined;
  let queued: Promise<void> | undefined;
  let controller: AbortController | undefined;
  let loop: Promise<void> | undefined;

  async function ask(): Promise<void> {
    try {
      const slots = options.slots();
      const live = new Map(pools.map(([name]) => [name, liveSlots(slots, name).length]));
      const requests = pools.map(([name, config]) => offerRequest(name, config, options.assigned(name)));
      const offered = new Map((await options.offer(requests)).map((entry) => [entry.pool, entry.offer]));
      standing = new Map(pools.map(([name]) => [name, { live: live.get(name) ?? 0, offer: offered.get(name) ?? 0 }]));
      failingSince = undefined;
      alerted = false;
    } catch (error) {
      standing = new Map();
      failingSince ??= clock.now();
      if (alerted || clock.now() - failingSince < alertAfterMs) return;
      alerted = true;
      options.alert?.({
        detail: `the host daemon has offered no capacity for ${Math.round(alertAfterMs / MS_PER_SECOND)} s, so no new guest starts: ${errorText(error)}`,
        reason: "host-daemon-unreachable",
      });
    }
  }

  function refresh(): Promise<void> {
    if (!current) {
      current = ask().finally(() => {
        current = undefined;
      });
      return current;
    }
    queued ??= current.then(() => {
      queued = undefined;
      return refresh();
    });
    return queued;
  }

  async function run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      await refresh();
      await clock.sleep(intervalMs, signal);
    }
  }

  return {
    capacity(pool: string): number {
      const config = options.pools[pool];
      if (config?.demand !== "scaleset") return 0;
      const live = liveSlots(options.slots(), pool).length;
      const last = standing.get(pool);
      const unused = last ? Math.max(0, last.offer - Math.max(0, live - last.live)) : 0;
      const total = live + unused;
      return advertisedCapacity(config.ceiling === NO_CEILING ? total : Math.min(config.ceiling, total));
    },

    refresh,

    start(): void {
      if (loop) return;
      const next = new AbortController();
      controller = next;
      loop = run(next.signal);
    },

    async stop(): Promise<void> {
      controller?.abort();
      await loop;
      controller = undefined;
      loop = undefined;
    },
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
