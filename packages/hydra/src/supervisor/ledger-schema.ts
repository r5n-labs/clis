import { attempt } from "@r5n/cli-core";
import { type Cast, enums, fail, number, string, unknown } from "banditypes";
import { MAX_POOL_NAME_LENGTH } from "../config/pool-schema";
import { DRIVER_IDS, type DriverId } from "../drivers/types";
import { fieldPath, looksLikeSecret, secretShapedPath } from "./secret-shape";
import { SLOT_EVENT_KINDS, type SlotEvent } from "./slot-machine";

export const LEDGER_VERSION = 1;

export const MAX_SLOT_NAME_LENGTH = 63;
export const MAX_DETAIL_LENGTH = 200;

export type RequestedEvent = { driver: DriverId; kind: "requested"; pool: string };

export type LedgerEvent = RequestedEvent | SlotEvent;

export type LedgerEntry = { at: string; event: LedgerEvent; slot: string; v: typeof LEDGER_VERSION };

export type EntryProblem = { field: string; reason: "invalid" | "secret-shaped" };

type Fields = Record<string, Cast<unknown>>;

const ENTRY = "entry";
const EVENT = "event";

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LEASE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const RUNNER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]/u;

const name = (maximum: number) =>
  string().map((value) => (value.length <= maximum && NAME_PATTERN.test(value) ? value : fail()));
const matching = (pattern: RegExp) => string().map((value) => (pattern.test(value) ? value : fail()));
const isoTime = matching(ISO_TIME).map((value) => (Number.isNaN(Date.parse(value)) ? fail() : value));
const runnerId = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const exitCode = number().map((value) => (Number.isSafeInteger(value) ? value : fail()));
const detail = string().map((value) =>
  value.trim().length > 0 && value.length <= MAX_DETAIL_LENGTH && !CONTROL_CHARACTERS.test(value) ? value : fail(),
);

const slotName = name(MAX_SLOT_NAME_LENGTH);

const ENTRY_FIELDS: Fields = { at: isoTime, event: unknown(), slot: slotName, v: enums([LEDGER_VERSION] as const) };

const NO_FIELDS: Fields = {};

const EVENT_FIELDS: Record<LedgerEvent["kind"], Fields> = {
  "budget-unavailable": NO_FIELDS,
  "canary-failed": { detail },
  collected: NO_FIELDS,
  drain: NO_FIELDS,
  exited: { code: exitCode },
  failed: { detail },
  "job-started": NO_FIELDS,
  "lease-granted": { lease: matching(LEASE_PATTERN) },
  "lease-refused": NO_FIELDS,
  minted: { runnerId, runnerName: matching(RUNNER_NAME_PATTERN) },
  online: NO_FIELDS,
  prepare: NO_FIELDS,
  ready: NO_FIELDS,
  requested: { driver: enums(DRIVER_IDS), pool: name(MAX_POOL_NAME_LENGTH) },
  "timed-out": NO_FIELDS,
  verified: NO_FIELDS,
};

export function entryProblem(value: unknown): EntryProblem | undefined {
  const secret = secretShapedPath(value, "");
  if (secret !== undefined) return { field: secret || ENTRY, reason: "secret-shaped" };
  if (!isRecord(value)) return { field: ENTRY, reason: "invalid" };
  const problem = fieldsProblem(value, ENTRY_FIELDS, "");
  if (problem) return problem;

  const event = value.event;
  if (!isRecord(event)) return { field: EVENT, reason: "invalid" };
  const kind = event.kind;
  if (!isLedgerEventKind(kind)) return { field: fieldPath(EVENT, "kind"), reason: "invalid" };
  return fieldsProblem(event, { ...EVENT_FIELDS[kind], kind: unknown() }, EVENT);
}

export function nameableSlot(value: unknown): string | undefined {
  const slot = attempt(() => slotName(value));
  return slot === undefined || looksLikeSecret(slot) ? undefined : slot;
}

export function isLedgerEventKind(kind: unknown): kind is LedgerEvent["kind"] {
  return kind === "requested" || (SLOT_EVENT_KINDS as readonly unknown[]).includes(kind);
}

function fieldsProblem(value: Record<string, unknown>, fields: Fields, path: string): EntryProblem | undefined {
  const extra = Object.keys(value).find((key) => !Object.hasOwn(fields, key));
  if (extra !== undefined) return { field: fieldPath(path, extra) || ENTRY, reason: "invalid" };
  for (const [key, cast] of Object.entries(fields)) {
    try {
      cast(value[key]);
    } catch {
      return { field: fieldPath(path, key), reason: "invalid" };
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
