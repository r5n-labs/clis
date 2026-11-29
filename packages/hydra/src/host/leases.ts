import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { array, enums, fail, number, object, string } from "banditypes";
import { isFleetId, isPoolName } from "../config/pool-schema";
import { HOST_CLASSES, type HostClass, MAX_PRIORITY } from "./budget";

export type LeaseRequest = {
  class: HostClass;
  cpus: number;
  diskGiB: number;
  memoryMiB: number;
  pool: string;
  priority: number;
  slot: string;
};

export type LeaseOrigin = "adopted" | "granted";

export type Lease = LeaseRequest & { fleet: string; grantedAt: string; origin: LeaseOrigin };

export class LeaseFileError extends Error {
  readonly _tag = "LeaseFileError";

  constructor(
    readonly path: string,
    readonly operation: "read" | "write",
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`Could not ${operation} the lease file ${path}: ${detail}`, options);
    this.name = "LeaseFileError";
  }
}

const LEASE_FILE = "leases.json";
const FILE_VERSION = 1;
const PRIVATE_FILE = 0o600;
const MAX_SLOT_LENGTH = 64;
const SLOT_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const wholeNumber = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  number().map((value) => (Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : fail()));

export const LEASE_REQUEST_FIELDS = {
  class: enums(HOST_CLASSES),
  cpus: wholeNumber(1),
  diskGiB: wholeNumber(1),
  memoryMiB: wholeNumber(1),
  pool: string().map((value) => (isPoolName(value) ? value : fail())),
  priority: wholeNumber(0, MAX_PRIORITY),
  slot: string().map((value) => (isSlotName(value) ? value : fail())),
};

const leaseSchema = object({
  ...LEASE_REQUEST_FIELDS,
  fleet: string().map((value) => (isFleetId(value) ? value : fail())),
  grantedAt: string().map((value) => (Number.isNaN(Date.parse(value)) ? fail() : value)),
  origin: enums(["adopted", "granted"] as const),
});
const fileSchema = object({ leases: array(leaseSchema), version: enums([FILE_VERSION] as const) });

export function isSlotName(value: string): boolean {
  return value.length <= MAX_SLOT_LENGTH && SLOT_PATTERN.test(value);
}

export function leaseFilePath(stateDir: string): string {
  return join(stateDir, LEASE_FILE);
}

export function loadLeases(path: string): Lease[] {
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new LeaseFileError(path, "read", message(error), { cause: error });
  }
  try {
    return fileSchema(JSON.parse(text)).leases;
  } catch (error) {
    throw new LeaseFileError(path, "read", `it is not a valid lease file (${message(error)})`, { cause: error });
  }
}

export function saveLeases(path: string, leases: readonly Lease[]): void {
  const staged = `${path}.${process.pid}.tmp`;
  try {
    const descriptor = openSync(staged, "w", PRIVATE_FILE);
    try {
      writeFileSync(descriptor, `${JSON.stringify({ leases, version: FILE_VERSION }, null, 2)}\n`);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(staged, path);
    syncDirectory(dirname(path));
  } catch (error) {
    throw new LeaseFileError(path, "write", message(error), { cause: error });
  } finally {
    rmSync(staged, { force: true });
  }
}

export function sameRequest(lease: LeaseRequest, request: LeaseRequest): boolean {
  return (
    lease.class === request.class &&
    lease.cpus === request.cpus &&
    lease.diskGiB === request.diskGiB &&
    lease.memoryMiB === request.memoryMiB &&
    lease.pool === request.pool &&
    lease.slot === request.slot
  );
}

function syncDirectory(path: string): void {
  const descriptor = openSync(path, "r");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
