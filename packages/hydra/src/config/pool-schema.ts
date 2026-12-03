import { attempt, errorMessage } from "@r5n/cli-core";
import { array, boolean, enums, fail, number, string } from "banditypes";
import { planNetworks } from "../drivers/apple-container/networks";
import { macosGuestCap, needsRefusals } from "../drivers/select";
import { AUTO_DRIVER, DRIVER_IDS, type DriverChoice, type GuestOs } from "../drivers/types";
import { isPublicIpv4 } from "../net/ipv4";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import { asFields, onlyKeys, optional, required } from "./fields";
import {
  type Ceiling,
  DEMAND_SOURCES,
  type FleetConfig,
  type FleetNetworks,
  NO_CEILING,
  type PoolConfig,
  poolNeeds,
} from "./pools";

export const MAX_FLEET_ID_LENGTH = 16;
export const MAX_POOL_NAME_LENGTH = 24;
const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FLEET_ID_PATTERN = /^[a-z0-9]+$/;

const MAX_JOB_MINUTES = 7200;
const MAX_PRIORITY = 100;
const GUEST_OSES: readonly GuestOs[] = ["linux", "macos"];
const DRIVER_CHOICES: readonly DriverChoice[] = [AUTO_DRIVER, ...DRIVER_IDS];
const DOCKER_LEVELS = ["none", "limited", "full"] as const;
const FLEET_KEYS = ["dns", "id", "networks"];
const NETWORK_KEYS = ["range", "subnetPrefix"];
const RESOURCE_KEYS = ["cpus", "diskGiB", "memoryMiB"];
const POOL_KEYS = [
  "allowWeakerIsolation",
  "ceiling",
  "demand",
  "docker",
  "driver",
  "foreignArch",
  "guestOs",
  "guiSession",
  "labels",
  "maxJobMinutes",
  "priority",
  "resources",
  "runnerGroup",
  "secretBearing",
  "url",
];
const LABEL_SEPARATOR = ",";
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]/u;
const GITHUB_ORIGIN = "https://github.com";
const OWNER_PATTERN = /^[A-Za-z0-9_-]+$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9._-]+$/;
const URL_EXPECTED = `${GITHUB_ORIGIN}/<org> or ${GITHUB_ORIGIN}/<owner>/<repo>, with nothing else`;

const wholeNumber = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  number().map((value) => (Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : fail()));
const groupSchema = string().map((value) =>
  value.trim().length > 0 && !CONTROL_CHARACTERS.test(value) ? value : fail(),
);
const labelSchema = string().map((value) =>
  value.length > 0 && value === value.trim() && !value.includes(LABEL_SEPARATOR) && !CONTROL_CHARACTERS.test(value)
    ? value
    : fail(),
);
const ceilingSchema = wholeNumber(1).or(enums([NO_CEILING] as const));
const dnsSchema = string().map((value) => (isPublicIpv4(value) ? value : fail()));
const urlSchema = string().map((value) => (githubTarget(value) ? value : fail()));

export function isPoolName(name: string): boolean {
  return name.length <= MAX_POOL_NAME_LENGTH && NAME_PATTERN.test(name);
}

export function isFleetId(text: string): boolean {
  return text.length <= MAX_FLEET_ID_LENGTH && FLEET_ID_PATTERN.test(text);
}

export function parseFleet(value: unknown): FleetConfig | undefined {
  if (value === undefined) return undefined;
  const fleet = asFields(value, "fleet");
  onlyKeys(fleet, FLEET_KEYS, "fleet", "the fleet");
  const id = string().map((text) => (isFleetId(text) ? text : fail()));
  required(
    fleet.id,
    id,
    "fleet.id",
    `lowercase letters and digits without hyphens, at most ${MAX_FLEET_ID_LENGTH} characters, so no fleet's name prefix starts another's`,
  );
  optional(fleet.dns, array(dnsSchema), "fleet.dns", "a list of public IPv4 addresses");
  if (Array.isArray(fleet.dns) && fleet.dns.length === 0) throw new Error("fleet.dns must name at least one server");
  parseNetworks(fleet.networks, fleet.id as string);
  return fleet as FleetConfig;
}

function parseNetworks(value: unknown, fleet: string): void {
  if (value === undefined) return;
  const networks = asFields(value, "fleet.networks");
  onlyKeys(networks, NETWORK_KEYS, "fleet.networks", "the fleet's networks");
  required(networks.range, string(), "fleet.networks.range", "a private IPv4 CIDR block");
  required(networks.subnetPrefix, wholeNumber(0), "fleet.networks.subnetPrefix", "a whole number");
  try {
    planNetworks(fleet, networks as FleetNetworks);
  } catch (error) {
    throw new Error(`fleet.networks: ${errorMessage(error)}`);
  }
}

export function parsePools(value: unknown, fleet: FleetConfig | undefined): void {
  if (value === undefined) return;
  const pools = asFields(value, "pools");
  const names = Object.keys(pools);
  if (names.length > 0 && !fleet) throw new Error("pools need a fleet: add fleet.id, which names the fleet's guests");
  for (const name of names) parsePool(name, pools[name]);
}

export function parsePool(name: string, value: unknown): PoolConfig {
  if (!isPoolName(name)) {
    throw new Error(
      `Pool name "${name}" must be lowercase letters and digits in hyphen-separated words, at most ${MAX_POOL_NAME_LENGTH} characters`,
    );
  }
  const label = `pools.${name}`;
  const fields = asFields(value, label);
  onlyKeys(fields, POOL_KEYS, label, "a pool");

  required(fields.url, urlSchema, `${label}.url`, URL_EXPECTED);
  required(fields.guestOs, enums(GUEST_OSES), `${label}.guestOs`, "linux or macos");
  required(fields.driver, enums(DRIVER_CHOICES), `${label}.driver`, `one of ${DRIVER_CHOICES.join(", ")}`);
  required(fields.demand, enums(DEMAND_SOURCES), `${label}.demand`, "scaleset or poll");
  required(fields.ceiling, ceilingSchema, `${label}.ceiling`, `a positive whole number or "${NO_CEILING}"`);
  parseLabels(fields.labels, `${label}.labels`);
  parseRunnerGroup(fields.runnerGroup, githubTarget(fields.url as string) as GitHubTarget, `${label}.runnerGroup`);
  parseResources(fields.resources, `${label}.resources`);
  optional(fields.docker, enums(DOCKER_LEVELS), `${label}.docker`, "none, limited or full");
  for (const key of ["foreignArch", "guiSession", "secretBearing", "allowWeakerIsolation"] as const) {
    optional(fields[key], boolean(), `${label}.${key}`, "a boolean");
  }
  optional(
    fields.maxJobMinutes,
    wholeNumber(1, MAX_JOB_MINUTES),
    `${label}.maxJobMinutes`,
    `whole minutes from 1 to ${MAX_JOB_MINUTES}`,
  );
  optional(
    fields.priority,
    wholeNumber(0, MAX_PRIORITY),
    `${label}.priority`,
    `a whole number from 0 to ${MAX_PRIORITY}`,
  );

  const pool = fields as PoolConfig;
  checkDriver(pool, label);
  return pool;
}

function ceilingProblem(driver: DriverChoice, guestOs: GuestOs, ceiling: Ceiling): string | undefined {
  const cap = macosGuestCap(driver, guestOs);
  if (cap === undefined || (ceiling !== NO_CEILING && ceiling <= cap.guests)) return undefined;
  const picks = driver === AUTO_DRIVER ? `auto picks ${cap.driver} for macOS guests, and ${cap.driver}` : cap.driver;
  return `must be at most ${cap.guests}: ${picks} runs at most ${cap.guests} macOS guests per host`;
}

function checkDriver(pool: PoolConfig, label: string): void {
  const needs = poolNeeds(pool);
  if (needs.allowWeakerIsolation && !needs.secretBearing) {
    throw new Error(`${label}.allowWeakerIsolation applies only to a secret-bearing pool`);
  }
  const refusals = needsRefusals(pool.driver, needs);
  if (refusals.length > 0) throw new Error(`${label}: ${refusals.map((refusal) => refusal.detail).join("; ")}`);
  const problem = ceilingProblem(pool.driver, pool.guestOs, pool.ceiling);
  if (problem) throw new Error(`${label}.ceiling ${problem}`);
}

function parseLabels(value: unknown, label: string): void {
  required(
    value,
    array(labelSchema),
    label,
    "a list of labels without commas, control characters or surrounding spaces",
  );
  const labels = value as string[];
  if (labels.length === 0) throw new Error(`${label} must name at least one label`);
  const seen = new Set<string>();
  for (const text of labels) {
    const key = text.toLowerCase();
    if (seen.has(key)) throw new Error(`${label} lists "${text}" twice; GitHub compares labels without case`);
    seen.add(key);
  }
}

function parseRunnerGroup(value: unknown, target: GitHubTarget, label: string): void {
  if (target.kind === "org") {
    required(value, groupSchema, label, "the name of the organisation's runner group that the pool's runners join");
    return;
  }
  if (value !== undefined) throw new Error(`${label} does not apply: repository runners belong to no runner group`);
}

function parseResources(value: unknown, label: string): void {
  if (value === undefined) throw new Error(`${label} is missing; expected cpus, memoryMiB and diskGiB per guest`);
  const resources = asFields(value, label);
  onlyKeys(resources, RESOURCE_KEYS, label, "pool resources");
  required(resources.cpus, wholeNumber(1), `${label}.cpus`, "a positive whole number of virtual CPUs");
  required(resources.memoryMiB, wholeNumber(1), `${label}.memoryMiB`, "a positive whole number of MiB");
  required(resources.diskGiB, wholeNumber(1), `${label}.diskGiB`, "a positive whole number of GiB");
}

export function poolUrl(target: GitHubTarget): string {
  return target.kind === "org" ? `${GITHUB_ORIGIN}/${target.org}` : `${GITHUB_ORIGIN}/${target.owner}/${target.repo}`;
}

function githubTarget(value: string): GitHubTarget | undefined {
  const target = attempt(() => parseGitHubUrl(value));
  return target && poolUrl(target) === value && validNames(target) ? target : undefined;
}

function validNames(target: GitHubTarget): boolean {
  return target.kind === "org"
    ? OWNER_PATTERN.test(target.org)
    : OWNER_PATTERN.test(target.owner) && REPOSITORY_PATTERN.test(target.repo);
}
