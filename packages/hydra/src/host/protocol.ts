import { errorMessage } from "@r5n/cli-core";
import { array, enums, object } from "banditypes";
import { asFields, onlyKeys } from "../config/fields";
import type { NetStatus } from "../net/pf-firewall";
import { wholeNumber } from "../schema";
import type { Totals } from "./admission";
import type { ClassCeiling, HostClass } from "./budget";
import { LEASE_REQUEST_FIELDS, type Lease, type LeaseRequest } from "./leases";
import type { DiskState, LiveReading } from "./live";
import { MAX_OFFER_POOLS, OFFER_REQUEST_FIELDS, type OfferRequest, type PoolOffer } from "./offers";

export const HOST_OPERATIONS = ["lease", "net.status", "offer", "release", "report", "status"] as const;

export type HostOperation = (typeof HOST_OPERATIONS)[number];

export type HostRequest =
  | { id: number; op: "lease"; request: LeaseRequest }
  | { id: number; op: "net.status" }
  | { id: number; op: "offer"; pools: OfferRequest[] }
  | { id: number; op: "release"; slot: string }
  | { id: number; op: "report"; slots: LeaseRequest[] }
  | { id: number; op: "status" };

export type HostErrorCode = "busy" | "conflict" | "invalid" | "refused" | "unavailable" | "withdrawn";

export type HostError = { code: HostErrorCode; message: string };

export type WaitingStatus = { class: HostClass; hold: string | null; pool: string; since: string; slot: string };

export type HostStatus = {
  budget: { cpus: number; macosVmCap: number; memoryMiB: number };
  committed: Totals;
  disk: DiskState;
  fleet: {
    ceilings: Partial<Record<HostClass, ClassCeiling>>;
    id: string;
    maxPriority: number;
    reported: boolean;
    weight: number;
  };
  leases: Lease[];
  live: LiveReading;
  offers: PoolOffer[];
  others: Totals;
  waiting: WaitingStatus[];
};

export type LeaseReply = { lease: Lease };
export type OfferReply = { offers: PoolOffer[] };
export type ReleaseReply = { released: boolean; withdrawn: boolean };
export type ReportReply = { adopted: string[]; unlisted: string[] };
export type StatusReply = { status: HostStatus };
export type NetStatusReply = { net: NetStatus };

export type HostReplies = {
  lease: LeaseReply;
  "net.status": NetStatusReply;
  offer: OfferReply;
  release: ReleaseReply;
  report: ReportReply;
  status: StatusReply;
};

export type HostReply = ({ id: number | null; ok: true } & Record<string, unknown>) | FailedReply;

export type FailedReply = { error: HostError; id: number | null; ok: false };

export class HostProtocolError extends Error {
  readonly _tag = "HostProtocolError";

  constructor(
    readonly id: number | null,
    message: string,
  ) {
    super(message);
    this.name = "HostProtocolError";
  }
}

export const MAX_LINE_BYTES = 64 * 1024;
const MAX_REPORTED_SLOTS = 4096;
const requestId = wholeNumber(0);
const leaseFields = object(LEASE_REQUEST_FIELDS);
const reportedSlots = array(leaseFields);
const offeredPools = array(object(OFFER_REQUEST_FIELDS));
const LEASE_KEYS = ["id", "op", ...Object.keys(LEASE_REQUEST_FIELDS)];
const KEYS: Record<HostOperation, readonly string[]> = {
  lease: LEASE_KEYS,
  "net.status": ["id", "op"],
  offer: ["id", "op", "pools"],
  release: ["id", "op", "slot"],
  report: ["id", "op", "slots"],
  status: ["id", "op"],
};

export function parseRequest(line: string): HostRequest {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw new HostProtocolError(null, "a request must be one JSON object per line");
  }
  const fields = asFieldsOrRefuse(value);
  const id = attempt(() => requestId(fields.id), null, "id must be a whole number");
  const op = attempt(() => enums(HOST_OPERATIONS)(fields.op), id, `op must be one of ${HOST_OPERATIONS.join(", ")}`);
  attempt(() => onlyKeys(fields, KEYS[op], "the request", `a ${op} request`), id);
  switch (op) {
    case "lease":
      return {
        id,
        op,
        request: attempt(() => leaseFields(fields) as LeaseRequest, id, "the lease request is invalid"),
      };
    case "offer":
      return { id, op, pools: parseOfferPools(fields.pools, id) };
    case "release":
      return { id, op, slot: attempt(() => LEASE_REQUEST_FIELDS.slot(fields.slot), id, "slot is not a slot name") };
    case "report": {
      if (Array.isArray(fields.slots) && fields.slots.length > MAX_REPORTED_SLOTS) {
        throw new HostProtocolError(id, `a report lists at most ${MAX_REPORTED_SLOTS} slots`);
      }
      const slots = attempt(
        () => reportedSlots(fields.slots) as LeaseRequest[],
        id,
        "slots must list the fleet's slots",
      );
      if (new Set(slots.map((slot) => slot.slot)).size !== slots.length) {
        throw new HostProtocolError(id, "a report lists each slot once");
      }
      return { id, op, slots };
    }
    case "net.status":
    case "status":
      return { id, op };
  }
}

function parseOfferPools(value: unknown, id: number): OfferRequest[] {
  if (Array.isArray(value) && value.length > MAX_OFFER_POOLS) {
    throw new HostProtocolError(id, `an offer request lists at most ${MAX_OFFER_POOLS} pools`);
  }
  const pools = attempt(() => offeredPools(value) as OfferRequest[], id, "pools must list the fleet's scale-set pools");
  if (new Set(pools.map((pool) => pool.pool)).size !== pools.length) {
    throw new HostProtocolError(id, "an offer request lists each pool once");
  }
  return pools;
}

export function encodeLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

export function failed(id: number | null, code: HostErrorCode, message: string): FailedReply {
  return { error: { code, message }, id, ok: false };
}

function asFieldsOrRefuse(value: unknown): Record<string, unknown> {
  try {
    return asFields(value, "a request");
  } catch {
    throw new HostProtocolError(null, "a request must be a JSON object");
  }
}

function attempt<T>(run: () => T, id: number | null, message?: string): T {
  try {
    return run();
  } catch (error) {
    throw new HostProtocolError(id, message ?? errorMessage(error));
  }
}
