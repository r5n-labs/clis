import { errorMessage } from "@r5n/cli-core";
import { AUTO_ORDER, DRIVERS, GUEST_OS_NAMES, HOST_OS_NAMES } from "./catalogue";
import { type HostFacts, KVM_DEVICE, majorVersion } from "./host";
import {
  AUTO_DRIVER,
  type DockerSupport,
  DRIVER_IDS,
  type DriverCapabilities,
  type DriverChoice,
  type DriverId,
  type DriverSet,
  type GuestOs,
  type HostFinding,
  type HostOs,
  type PoolNeeds,
  type SlotDriver,
} from "./types";

export type RefusalCode =
  | "docker"
  | "foreign-arch"
  | "gui-session"
  | "guest-os"
  | "host"
  | "host-os"
  | "secret-bearing";

export type Refusal = { code: RefusalCode; detail: string; driver?: DriverId };

export type Resolution =
  | { driver: DriverId; kind: "resolved"; passedOver: readonly Refusal[] }
  | { kind: "refused"; refusals: readonly Refusal[] };

export type MacosGuestCap = { driver: DriverId; guests: number };

export type DriverStatus = "available" | "unavailable";

export type DriverReport = { driver: DriverId; findings: readonly HostFinding[]; status: DriverStatus };

export const HOST_CHECK_TIMEOUT_MS = 60_000;

const MS_PER_SECOND = 1000;
const DOCKER_LEVELS: readonly DockerSupport[] = ["none", "limited", "full"];
const LIST_HINT = "pick another driver from hydra driver list";
const HOST_OSES = Object.keys(AUTO_ORDER) as HostOs[];

export function driversFor(os: HostOs): DriverId[] {
  return DRIVER_IDS.filter((id) => DRIVERS[id].capabilities.hostOs === os);
}

export function resolveDriver(choice: DriverChoice, needs: PoolNeeds, facts: HostFacts): Resolution {
  return choice === AUTO_DRIVER ? resolveAuto(needs, facts) : resolveNamed(choice, needs, facts);
}

export function needsRefusals(choice: DriverChoice, needs: PoolNeeds): Refusal[] {
  if (choice !== AUTO_DRIVER) return capabilityRefusals(DRIVERS[choice].capabilities, needs);
  const refusals = autoCandidates(needs.guestOs).map((id) => capabilityRefusals(DRIVERS[id].capabilities, needs));
  return refusals.some((list) => list.length === 0) ? [] : refusals.flat();
}

export function macosGuestCap(choice: DriverChoice, guestOs: GuestOs): MacosGuestCap | undefined {
  if (guestOs !== "macos") return undefined;
  const ids = choice === AUTO_DRIVER ? autoCandidates(guestOs) : [choice];
  const caps = ids.flatMap((driver) => {
    const guests = DRIVERS[driver].capabilities.maxMacosGuests;
    return guests === undefined ? [] : [{ driver, guests }];
  });
  return caps.sort((a, b) => a.guests - b.guests)[0];
}

export function platformFindings(id: DriverId, facts: HostFacts): HostFinding[] {
  const { capabilities, requires } = DRIVERS[id];
  if (facts.os !== capabilities.hostOs) {
    const hostName = HOST_OS_NAMES[capabilities.hostOs];
    return [error("host-os", wrongHostOs(id, facts), `Run ${id} on a ${hostName} host, or ${LIST_HINT}`)];
  }

  const findings: HostFinding[] = [];
  if (!(requires.arch as readonly string[]).includes(facts.arch)) {
    const arches = requires.arch.join(" or ");
    findings.push(
      error("host-arch", `${id} supports ${arches} hosts; this host is ${facts.arch}`, `Use an ${arches} host`),
    );
  }
  if (requires.minMacos !== undefined) findings.push(...macosFindings(id, requires.minMacos, facts.version));
  if (requires.kvm && facts.kvm !== "usable") findings.push(kvmFinding(id, facts.kvm));
  if (requires.cgroupV2 && !facts.cgroupV2) {
    findings.push({
      code: "cgroup-v2",
      detail:
        requires.cgroupV2 === "error"
          ? `${id} needs cgroup v2, the unified hierarchy at /sys/fs/cgroup`
          : `${id} cannot enforce CPU and memory limits without cgroup v2`,
      fix: "Boot the host with the unified cgroup hierarchy (systemd.unified_cgroup_hierarchy=1)",
      level: requires.cgroupV2,
    });
  }
  return findings;
}

export async function checkDriver(
  id: DriverId,
  facts: HostFacts,
  drivers: DriverSet,
  timeoutMs = HOST_CHECK_TIMEOUT_MS,
): Promise<DriverReport> {
  const platform = platformFindings(id, facts);
  const own = hasErrors(platform) ? [] : await driverFindings(id, drivers[id], timeoutMs);
  const findings = [...platform, ...own];
  return { driver: id, findings, status: hasErrors(findings) ? "unavailable" : "available" };
}

export function hasErrors(findings: readonly HostFinding[]): boolean {
  return findings.some((finding) => finding.level === "error");
}

function resolveNamed(id: DriverId, needs: PoolNeeds, facts: HostFacts): Resolution {
  const hostOs = DRIVERS[id].capabilities.hostOs;
  const wrongHost: Refusal[] =
    facts.os === hostOs ? [] : [{ code: "host-os", detail: wrongHostOs(id, facts), driver: id }];
  const refusals = [...wrongHost, ...capabilityRefusals(DRIVERS[id].capabilities, needs)];
  return refusals.length > 0 ? { kind: "refused", refusals } : { driver: id, kind: "resolved", passedOver: [] };
}

function resolveAuto(needs: PoolNeeds, facts: HostFacts): Resolution {
  if (!facts.os) {
    return {
      kind: "refused",
      refusals: [{ code: "host-os", detail: `Hydra has no slot driver for ${facts.osName} hosts` }],
    };
  }
  const candidates = AUTO_ORDER[facts.os][needs.guestOs];
  if (candidates.length === 0) {
    const detail = `No driver runs ${GUEST_OS_NAMES[needs.guestOs]} guests on ${HOST_OS_NAMES[facts.os]} hosts`;
    return { kind: "refused", refusals: [{ code: "guest-os", detail }] };
  }

  const passedOver: Refusal[] = [];
  for (const id of candidates) {
    const refusals = [...capabilityRefusals(DRIVERS[id].capabilities, needs), ...hostRefusals(id, facts)];
    if (refusals.length === 0) return { driver: id, kind: "resolved", passedOver };
    passedOver.push(...refusals);
  }
  return { kind: "refused", refusals: passedOver };
}

function autoCandidates(guestOs: GuestOs): DriverId[] {
  return [...new Set(HOST_OSES.flatMap((os) => AUTO_ORDER[os][guestOs]))];
}

function capabilityRefusals(capabilities: DriverCapabilities, needs: PoolNeeds): Refusal[] {
  const driver = capabilities.id;
  const checks: [boolean, RefusalCode, string][] = [
    [
      !capabilities.guestOs.includes(needs.guestOs),
      "guest-os",
      `${driver} runs no ${GUEST_OS_NAMES[needs.guestOs]} guests`,
    ],
    [
      DOCKER_LEVELS.indexOf(capabilities.docker) < DOCKER_LEVELS.indexOf(needs.docker),
      "docker",
      capabilities.docker === "none"
        ? `${driver} runs no Docker`
        : `${driver} offers only limited Docker, without iptables or binfmt emulation`,
    ],
    [
      needs.foreignArch && capabilities.foreignArch === "none",
      "foreign-arch",
      `${driver} cannot run binaries built for another architecture`,
    ],
    [needs.guiSession && !capabilities.guiSession, "gui-session", `${driver} gives the runner no desktop session`],
    [
      needs.secretBearing && !servesSecrets(capabilities, needs),
      "secret-bearing",
      capabilities.isolation === "host-user"
        ? `${driver} runs jobs as a host user and never serves a secret-bearing pool`
        : `${driver} isolates jobs with a user-space kernel, not a VM; a secret-bearing pool must allow weaker isolation to use it`,
    ],
  ];
  return checks.filter(([refused]) => refused).map(([, code, detail]) => ({ code, detail, driver }));
}

function servesSecrets(capabilities: DriverCapabilities, needs: PoolNeeds): boolean {
  return capabilities.secretBearing || (capabilities.isolation === "user-space-kernel" && needs.allowWeakerIsolation);
}

function hostRefusals(id: DriverId, facts: HostFacts): Refusal[] {
  return platformFindings(id, facts)
    .filter((finding) => finding.level === "error")
    .map((finding) => ({ code: "host", detail: finding.detail, driver: id }));
}

async function driverFindings(
  id: DriverId,
  driver: SlotDriver | undefined,
  timeoutMs: number,
): Promise<readonly HostFinding[]> {
  if (!driver) {
    return [
      error("not-included", `This version of Hydra does not include the ${id} driver`, `Update Hydra, or ${LIST_HINT}`),
    ];
  }
  const expired = Promise.withResolvers<undefined>();
  const timer = setTimeout(expired.resolve, timeoutMs);
  try {
    const check = await Promise.race([driver.checkHost(), expired.promise]);
    if (check) return check.findings;
    return [
      error(
        "check-timeout",
        `The ${id} host check did not finish within ${timeoutMs / MS_PER_SECOND} seconds`,
        "Check that the driver's tools and services respond, then run hydra driver check again",
      ),
    ];
  } catch (cause) {
    const reason = errorMessage(cause);
    return [
      error("check-failed", `The ${id} host check failed: ${reason}`, "Fix the cause and run hydra driver check again"),
    ];
  } finally {
    clearTimeout(timer);
  }
}

function macosFindings(id: DriverId, minimum: number, version: string | undefined): HostFinding[] {
  const major = majorVersion(version);
  if (major === undefined) {
    return [error("os-version", "Could not read the macOS version", "Check that sw_vers -productVersion prints it")];
  }
  if (major >= minimum) return [];
  return [
    error(
      "os-version",
      `${id} needs macOS ${minimum} or later; this host runs ${version}`,
      `Upgrade macOS to ${minimum} or later`,
    ),
  ];
}

function kvmFinding(id: DriverId, kvm: HostFacts["kvm"]): HostFinding {
  return kvm === "missing"
    ? error(
        "kvm",
        `${id} needs ${KVM_DEVICE}, which this host does not have`,
        "Run on bare metal or on a VM with nested virtualisation, with the kvm module loaded",
      )
    : error(
        "kvm",
        `${KVM_DEVICE} is not readable and writable by this user`,
        `Give this user read and write access to ${KVM_DEVICE}, for example through the kvm group`,
      );
}

function wrongHostOs(id: DriverId, facts: HostFacts): string {
  return `${id} runs on ${HOST_OS_NAMES[DRIVERS[id].capabilities.hostOs]} hosts; this host runs ${facts.osName}`;
}

function error(code: string, detail: string, fix: string): HostFinding {
  return { code, detail, fix, level: "error" };
}
