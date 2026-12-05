import { enums } from "banditypes";
import { NO_CEILING } from "../config/pools";
import { wholeNumber } from "../schema";
import { type AdmissionState, admit, refusal, type Waiting } from "./admission";
import type { ClassCeiling } from "./budget";
import { LEASE_REQUEST_FIELDS, type LeaseRequest } from "./leases";

export type OfferRequest = Omit<LeaseRequest, "slot"> & { assigned: number; ceiling: ClassCeiling };

export type PoolOffer = { active: boolean; offer: number; pool: string };

export type OfferEntry = { claimedAt: number; demandAt?: number; fleet: string; request: OfferRequest };

export type OfferInput = {
  entries: readonly OfferEntry[];
  fleet: string;
  open?: (request: LeaseRequest) => boolean;
  state: AdmissionState;
  waiting: readonly Waiting[];
};

export type OfferBook = {
  claim(fleet: string, pool: string, now: number): void;
  offers(input: Omit<OfferInput, "entries">): PoolOffer[];
  report(fleet: string, pools: readonly OfferRequest[], now: number): void;
};

export const RECENT_DEMAND_MS = 10 * 60_000;
export const UNUSED_OFFER_MS = 60_000;
export const MAX_POOL_OFFER = 64;
export const MAX_OFFER_POOLS = 32;

const MAX_OFFERED = 256;
const OFFER_SLOT = "offer";
const { slot: _slot, ...SHAPE_FIELDS } = LEASE_REQUEST_FIELDS;

export const OFFER_REQUEST_FIELDS = {
  ...SHAPE_FIELDS,
  assigned: wholeNumber(0),
  ceiling: wholeNumber(1).or(enums([NO_CEILING] as const)),
};

export function createOfferBook(): OfferBook {
  const fleets = new Map<string, Map<string, OfferEntry>>();
  return {
    claim(fleet, pool, now) {
      const pools = fleets.get(fleet);
      const entry = pools?.get(pool);
      if (pools && entry) pools.set(pool, { ...entry, claimedAt: now });
    },
    offers: (input) => offersFor({ ...input, entries: [...fleets.values()].flatMap((pools) => [...pools.values()]) }),
    report(fleet, pools, now) {
      const before = fleets.get(fleet);
      fleets.set(
        fleet,
        new Map(pools.map((request) => [request.pool, reported(fleet, request, before?.get(request.pool), now)])),
      );
    },
  };
}

function isActive(entry: OfferEntry, now: number): boolean {
  return (
    entry.demandAt !== undefined && now - entry.demandAt < RECENT_DEMAND_MS && now - entry.claimedAt < UNUSED_OFFER_MS
  );
}

function offersFor(input: OfferInput): PoolOffer[] {
  const { entries, fleet, state } = input;
  const open = input.open ?? (() => true);
  const waiting = input.waiting.filter((entry) => open(entry.request));
  const room = new Map(entries.map((entry) => [entry, roomFor(entry, state, waiting, open)]));
  const roomOf = (entry: OfferEntry) => room.get(entry) ?? 0;
  const shares = share(
    entries.filter((entry) => isActive(entry, state.now) && roomOf(entry) > 0),
    roomOf,
    waiting,
    state,
  );
  return entries
    .filter((entry) => entry.fleet === fleet)
    .map((entry) => {
      const offer = shares.get(entry) ?? 0;
      const overlap = offer === 0 && roomOf(entry) > 0 && fitsAtOnce(entry, waiting, state);
      return { active: isActive(entry, state.now), offer: overlap ? 1 : offer, pool: entry.request.pool };
    });
}

function reported(fleet: string, request: OfferRequest, previous: OfferEntry | undefined, now: number): OfferEntry {
  const grew = request.assigned > (previous?.request.assigned ?? 0);
  const demandAt = request.assigned > 0 ? now : previous?.demandAt;
  return {
    claimedAt: grew || !previous ? now : previous.claimedAt,
    ...(demandAt === undefined ? {} : { demandAt }),
    fleet,
    request,
  };
}

function roomFor(
  entry: OfferEntry,
  state: AdmissionState,
  waiting: readonly Waiting[],
  open: (request: LeaseRequest) => boolean,
): number {
  const request = leaseShape(entry);
  if (!open(request) || refusal(entry.fleet, request, state.budget, state.live.cores)) return 0;
  const { ceiling, pool } = entry.request;
  if (ceiling === NO_CEILING) return MAX_POOL_OFFER;
  const held =
    state.leases.filter((lease) => lease.fleet === entry.fleet && lease.pool === pool).length +
    waiting.filter((other) => other.fleet === entry.fleet && other.request.pool === pool).length;
  return Math.max(0, Math.min(MAX_POOL_OFFER, ceiling - held));
}

function share(
  sharers: readonly OfferEntry[],
  roomOf: (entry: OfferEntry) => number,
  waiting: readonly Waiting[],
  state: AdmissionState,
): Map<OfferEntry, number> {
  const counts = new Map<OfferEntry, number>();
  if (sharers.length === 0) return counts;
  const owners = new Map<number, OfferEntry>();
  let seq = nextSeq(waiting);
  let offered = 0;
  const candidate = (entry: OfferEntry): Waiting => {
    owners.set(seq, entry);
    return { fleet: entry.fleet, request: leaseShape(entry), seq: seq++ };
  };
  const refill = (granted: Waiting): Waiting | undefined => {
    const entry = owners.get(granted.seq);
    if (!entry) return undefined;
    offered++;
    const count = (counts.get(entry) ?? 0) + 1;
    counts.set(entry, count);
    return count < roomOf(entry) && offered < MAX_OFFERED ? candidate(entry) : undefined;
  };
  admit([...waiting, ...sharers.map(candidate)], state, refill);
  return counts;
}

function fitsAtOnce(entry: OfferEntry, waiting: readonly Waiting[], state: AdmissionState): boolean {
  const seq = nextSeq(waiting);
  const probe: Waiting = { fleet: entry.fleet, request: leaseShape(entry), seq };
  return admit([...waiting, probe], state).granted.some((grant) => grant.seq === seq);
}

function nextSeq(waiting: readonly Waiting[]): number {
  return waiting.reduce((next, entry) => Math.max(next, entry.seq + 1), 0);
}

function leaseShape(entry: OfferEntry): LeaseRequest {
  const { assigned: _assigned, ceiling: _ceiling, ...request } = entry.request;
  return { ...request, slot: OFFER_SLOT };
}
