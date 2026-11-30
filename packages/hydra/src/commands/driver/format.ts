import { color } from "@r5n/cli-core";
import {
  type DockerSupport,
  DRIVERS,
  type DriverId,
  type DriverReport,
  type ForeignArch,
  GUEST_OS_NAMES,
  HOST_OS_NAMES,
  type HostFilter,
  type HostFinding,
  type Isolation,
} from "../../drivers";

const DOCKER_TEXT: Record<DockerSupport, string> = { full: "Docker", limited: "limited Docker", none: "no Docker" };

const FOREIGN_ARCH_TEXT: Record<ForeignArch, string> = {
  none: "no other architectures",
  qemu: "other architectures through QEMU",
  rosetta: "other architectures through Rosetta",
};

const HOST_FILTER_TEXT: Record<HostFilter, string> = {
  "guest-side": "guest-side network filter",
  "host-side": "host-side network filter",
  none: "no network filter",
};

const ISOLATION_TEXT: Record<Isolation, string> = {
  "host-user": "a host user each",
  "user-space-kernel": "a user-space kernel each",
  vm: "a VM each",
};

export function capabilityLine(id: DriverId): string {
  const capabilities = DRIVERS[id].capabilities;
  const guests = capabilities.guestOs.map((os) => GUEST_OS_NAMES[os]).join(" and ");
  return [
    `${guests} guests on ${HOST_OS_NAMES[capabilities.hostOs]}, ${ISOLATION_TEXT[capabilities.isolation]}`,
    DOCKER_TEXT[capabilities.docker],
    FOREIGN_ARCH_TEXT[capabilities.foreignArch],
    capabilities.guiSession ? "desktop session" : "",
    HOST_FILTER_TEXT[capabilities.hostFilter],
    capabilities.secretBearing ? "secret-bearing pools" : "no secret-bearing pools",
    capabilities.maxMacosGuests === undefined ? "" : `at most ${capabilities.maxMacosGuests} macOS guests per host`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function reportLines(report: DriverReport): string[] {
  const mark = report.status === "available" ? color.green("✓") : color.red("✗");
  const status = report.status === "available" ? color.green(report.status) : color.red(report.status);
  return [`${mark} ${color.bold(report.driver)}  ${status}`, ...report.findings.flatMap(findingLines)];
}

function findingLines(finding: HostFinding): string[] {
  const level = finding.level === "error" ? color.red(finding.level) : color.yellow(finding.level);
  return [`    ${level} ${finding.code}: ${finding.detail}`, color.dim(`      Fix: ${finding.fix}`)];
}
