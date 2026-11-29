import { closeSync, constants, fstatSync, openSync, readFileSync, type Stats } from "node:fs";
import { isAbsolute } from "node:path";
import { enums, fail, number, string } from "banditypes";
import { asFields, type Fields, onlyKeys, optional, required } from "../config/fields";
import { isFleetId, MAX_FLEET_ID_LENGTH } from "../config/pool-schema";
import { NO_CEILING } from "../config/pools";
import { MACOS_GUESTS_PER_HOST } from "../drivers/catalogue";
import { type Cidr, isPrivateBlock, overlaps, parseCidr } from "../net/ipv4";

export const HOST_CLASSES = ["linux", "macos-vm", "native"] as const;

export type HostClass = (typeof HOST_CLASSES)[number];

export type ClassCeiling = number | typeof NO_CEILING;

export type FleetBudget = {
  account: string;
  ceilings: Partial<Record<HostClass, ClassCeiling>>;
  guestRange?: string;
  maxPriority: number;
  weight: number;
};

export type DiskThresholds = { criticalGiB: number; lowGiB: number; path: string; warnGiB: number };

export type HostBudget = {
  cpuCommitRatio: number;
  disk: DiskThresholds;
  fleets: Record<string, FleetBudget>;
  freeMemoryReserveMiB: number;
  loadFactor: number;
  macosVmCap: number;
  memoryMiB: number;
  socketDir: string;
  stateDir: string;
};

export class HostBudgetError extends Error {
  readonly _tag = "HostBudgetError";

  constructor(
    readonly path: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`The host budget ${path} ${detail}`, options);
    this.name = "HostBudgetError";
  }
}

export const DEFAULT_BUDGET_PATH = "/etc/hydra/host.json";
export const DEFAULT_SOCKET_DIR = "/var/run/hydra";
export const DEFAULT_STATE_DIR = "/var/db/hydra";
export const MAX_PRIORITY = 100;

const DEFAULT_CPU_COMMIT_RATIO = 2;
const DEFAULT_FREE_MEMORY_RESERVE_MIB = 2048;
const DEFAULT_LOAD_FACTOR = 1.25;
const DEFAULT_WEIGHT = 1;
const MAX_WEIGHT = 100;
const MAX_RATIO = 16;
const DEFAULT_DISK: DiskThresholds = { criticalGiB: 50, lowGiB: 100, path: "/", warnGiB: 150 };
const GROUP_OR_OTHER_WRITABLE = 0o022;
const ROOT_UID = 0;
const ACCOUNT_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/;
const BUDGET_KEYS = [
  "cpuCommitRatio",
  "disk",
  "fleets",
  "freeMemoryReserveMiB",
  "loadFactor",
  "macosVmCap",
  "memoryMiB",
  "socketDir",
  "stateDir",
];
const GUEST_RANGE_EXPECTED =
  "the IPv4 block, without host bits, inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16, that the fleet's Linux guest networks use";
const DISK_KEYS = ["criticalGiB", "lowGiB", "path", "warnGiB"];
const FLEET_KEYS = ["account", "ceilings", "guestRange", "maxPriority", "weight"];

export const wholeNumber = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  number().map((value) => (Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : fail()));
const ratio = number().map((value) => (Number.isFinite(value) && value > 0 && value <= MAX_RATIO ? value : fail()));
const absolutePath = string().map((value) => (isAbsolute(value) ? value : fail()));
const ceilingSchema = wholeNumber(1).or(enums([NO_CEILING] as const));
const guestRangeSchema = string().map((text) => {
  const cidr = parseCidr(text);
  return cidr && isPrivateBlock(cidr) ? text : fail();
});

export function readHostBudget(path: string): HostBudget {
  let text: string;
  try {
    text = readOwnedFile(path);
  } catch (error) {
    if (error instanceof HostBudgetError) throw error;
    throw new HostBudgetError(path, `cannot be read (${reason(error)})`, { cause: error });
  }
  try {
    return parseHostBudget(JSON.parse(text));
  } catch (error) {
    throw new HostBudgetError(path, `is not valid: ${reason(error)}`, { cause: error });
  }
}

function readOwnedFile(path: string): string {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const problem = ownershipProblem(fstatSync(descriptor), "file");
    if (problem) throw new HostBudgetError(path, problem);
    return readFileSync(descriptor, "utf-8");
  } finally {
    closeSync(descriptor);
  }
}

export function ownershipProblem(stats: Stats, kind: "directory" | "file"): string | undefined {
  if (kind === "directory" ? !stats.isDirectory() : !stats.isFile()) return `must be a ${kind}`;
  const owner = process.geteuid?.() ?? ROOT_UID;
  if (stats.uid !== owner && stats.uid !== ROOT_UID) {
    return `must be owned by root or by the user running the host daemon (uid ${owner})`;
  }
  return (stats.mode & GROUP_OR_OTHER_WRITABLE) === 0
    ? undefined
    : "must not be writable by its group or by other users";
}

export function parseHostBudget(value: unknown): HostBudget {
  const fields = asFields(value, "the budget");
  onlyKeys(fields, BUDGET_KEYS, "budget", "the host budget");
  required(fields.memoryMiB, wholeNumber(1), "memoryMiB", "the memory guests may commit, in whole MiB");
  optional(fields.cpuCommitRatio, ratio, "cpuCommitRatio", `a number above 0 and at most ${MAX_RATIO}`);
  optional(fields.loadFactor, ratio, "loadFactor", `a number above 0 and at most ${MAX_RATIO}`);
  optional(fields.freeMemoryReserveMiB, wholeNumber(0), "freeMemoryReserveMiB", "whole MiB");
  optional(
    fields.macosVmCap,
    wholeNumber(0, MACOS_GUESTS_PER_HOST),
    "macosVmCap",
    `a whole number from 0 to ${MACOS_GUESTS_PER_HOST}, the macOS VMs a host may run at once`,
  );
  optional(fields.socketDir, absolutePath, "socketDir", "an absolute path");
  optional(fields.stateDir, absolutePath, "stateDir", "an absolute path");

  const macosVmCap = (fields.macosVmCap as number | undefined) ?? MACOS_GUESTS_PER_HOST;
  const fleets = parseFleets(fields.fleets, macosVmCap);
  return {
    cpuCommitRatio: (fields.cpuCommitRatio as number | undefined) ?? DEFAULT_CPU_COMMIT_RATIO,
    disk: parseDisk(fields.disk),
    fleets,
    freeMemoryReserveMiB: (fields.freeMemoryReserveMiB as number | undefined) ?? DEFAULT_FREE_MEMORY_RESERVE_MIB,
    loadFactor: (fields.loadFactor as number | undefined) ?? DEFAULT_LOAD_FACTOR,
    macosVmCap,
    memoryMiB: fields.memoryMiB as number,
    socketDir: (fields.socketDir as string | undefined) ?? DEFAULT_SOCKET_DIR,
    stateDir: (fields.stateDir as string | undefined) ?? DEFAULT_STATE_DIR,
  };
}

function parseDisk(value: unknown): DiskThresholds {
  if (value === undefined) return DEFAULT_DISK;
  const disk = asFields(value, "disk");
  onlyKeys(disk, DISK_KEYS, "disk", "the disk thresholds");
  optional(disk.path, absolutePath, "disk.path", "an absolute path on the volume that holds the guests");
  for (const key of ["warnGiB", "lowGiB", "criticalGiB"] as const) {
    optional(disk[key], wholeNumber(0), `disk.${key}`, "whole GiB");
  }
  const thresholds = { ...DEFAULT_DISK, ...(disk as Partial<DiskThresholds>) };
  if (thresholds.warnGiB > thresholds.lowGiB && thresholds.lowGiB > thresholds.criticalGiB) return thresholds;
  throw new Error("disk.warnGiB must be above disk.lowGiB, and disk.lowGiB above disk.criticalGiB");
}

function parseFleets(value: unknown, macosVmCap: number): Record<string, FleetBudget> {
  if (value === undefined) throw new Error("fleets is missing; expected one entry per fleet that may lease guests");
  const fleets = asFields(value, "fleets");
  const ids = Object.keys(fleets);
  if (ids.length === 0) throw new Error("fleets must name at least one fleet");
  const parsed = Object.fromEntries(ids.map((id) => [id, parseFleet(id, fleets[id], macosVmCap)]));
  const accounts = new Map<string, string>();
  for (const [id, fleet] of Object.entries(parsed)) {
    const other = accounts.get(fleet.account);
    if (other)
      throw new Error(`fleets.${other} and fleets.${id} share the account ${fleet.account}; give each its own`);
    accounts.set(fleet.account, id);
  }
  refuseOverlappingRanges(parsed);
  return parsed;
}

function refuseOverlappingRanges(fleets: Record<string, FleetBudget>): void {
  const ranged = Object.entries(fleets).flatMap(([id, fleet]) =>
    fleet.guestRange === undefined ? [] : [{ cidr: parseCidr(fleet.guestRange) as Cidr, id, range: fleet.guestRange }],
  );
  for (const [index, first] of ranged.entries()) {
    const clash = ranged.slice(index + 1).find((second) => overlaps(first.cidr, second.cidr));
    if (clash) {
      throw new Error(
        `fleets.${first.id}.guestRange (${first.range}) overlaps fleets.${clash.id}.guestRange (${clash.range}); give each fleet its own range`,
      );
    }
  }
}

function parseFleet(id: string, value: unknown, macosVmCap: number): FleetBudget {
  if (!isFleetId(id)) {
    throw new Error(
      `Fleet "${id}" must be lowercase letters and digits without hyphens, at most ${MAX_FLEET_ID_LENGTH} characters`,
    );
  }
  const label = `fleets.${id}`;
  const fleet = asFields(value, label);
  onlyKeys(fleet, FLEET_KEYS, label, "a fleet's budget");
  required(
    fleet.account,
    string().map((text) => (ACCOUNT_PATTERN.test(text) ? text : fail())),
    `${label}.account`,
    "the user name the fleet runs as, which owns its socket",
  );
  optional(fleet.weight, wholeNumber(1, MAX_WEIGHT), `${label}.weight`, `a whole number from 1 to ${MAX_WEIGHT}`);
  optional(
    fleet.maxPriority,
    wholeNumber(0, MAX_PRIORITY),
    `${label}.maxPriority`,
    `a whole number from 0 to ${MAX_PRIORITY}`,
  );
  const ceilings = parseCeilings(fleet.ceilings, `${label}.ceilings`, macosVmCap);
  const check = ceilings.linux === undefined ? optional : required;
  check(fleet.guestRange, guestRangeSchema, `${label}.guestRange`, GUEST_RANGE_EXPECTED);
  return {
    account: fleet.account as string,
    ceilings,
    ...(fleet.guestRange === undefined ? {} : { guestRange: fleet.guestRange as string }),
    maxPriority: (fleet.maxPriority as number | undefined) ?? MAX_PRIORITY,
    weight: (fleet.weight as number | undefined) ?? DEFAULT_WEIGHT,
  };
}

function parseCeilings(value: unknown, label: string, macosVmCap: number): FleetBudget["ceilings"] {
  if (value === undefined)
    throw new Error(`${label} is missing; expected a ceiling for each class the fleet may lease`);
  const ceilings: Fields = asFields(value, label);
  onlyKeys(ceilings, HOST_CLASSES, label, "a fleet's ceilings");
  if (Object.keys(ceilings).length === 0) throw new Error(`${label} must allow at least one class`);
  for (const hostClass of HOST_CLASSES) {
    optional(ceilings[hostClass], ceilingSchema, `${label}.${hostClass}`, `a positive whole number or "${NO_CEILING}"`);
  }
  const vms = ceilings["macos-vm"];
  if (vms !== undefined && (vms === NO_CEILING || (vms as number) > macosVmCap)) {
    throw new Error(`${label}.macos-vm must be at most macosVmCap (${macosVmCap})`);
  }
  return ceilings as FleetBudget["ceilings"];
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
