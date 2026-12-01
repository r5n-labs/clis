import type { Arch, DriverCapabilities, DriverId, FindingLevel, GuestOs, HostOs } from "./types";

export type HostRequirements = { arch: readonly Arch[]; cgroupV2?: FindingLevel; kvm?: boolean; minMacos?: number };

export type DriverEntry<Id extends DriverId = DriverId> = {
  capabilities: DriverCapabilities & { id: Id };
  requires: HostRequirements;
};

const APPLE_SILICON: readonly Arch[] = ["arm64"];
const LINUX_ARCHES: readonly Arch[] = ["arm64", "x86_64"];
const APPLE_CONTAINER_MIN_MACOS = 26;
const VIRTUALIZATION_MIN_MACOS = 13;
export const MACOS_GUESTS_PER_HOST = 2;

export const DRIVERS: { readonly [Id in DriverId]: DriverEntry<Id> } = {
  "apple-container": {
    capabilities: {
      docker: "full",
      foreignArch: "rosetta",
      guestOs: ["linux"],
      guiSession: false,
      hostFilter: "host-side",
      hostOs: "darwin",
      id: "apple-container",
      isolation: "vm",
      secretBearing: true,
    },
    requires: { arch: APPLE_SILICON, minMacos: APPLE_CONTAINER_MIN_MACOS },
  },
  firecracker: {
    capabilities: {
      docker: "full",
      foreignArch: "qemu",
      guestOs: ["linux"],
      guiSession: false,
      hostFilter: "host-side",
      hostOs: "linux",
      id: "firecracker",
      isolation: "vm",
      secretBearing: true,
    },
    requires: { arch: LINUX_ARCHES, cgroupV2: "error", kvm: true },
  },
  native: {
    capabilities: {
      docker: "none",
      foreignArch: "rosetta",
      guestOs: ["macos"],
      guiSession: false,
      hostFilter: "host-side",
      hostOs: "darwin",
      id: "native",
      isolation: "host-user",
      secretBearing: false,
    },
    requires: { arch: APPLE_SILICON, minMacos: VIRTUALIZATION_MIN_MACOS },
  },
  "podman-gvisor": {
    capabilities: {
      docker: "limited",
      foreignArch: "none",
      guestOs: ["linux"],
      guiSession: false,
      hostFilter: "host-side",
      hostOs: "linux",
      id: "podman-gvisor",
      isolation: "user-space-kernel",
      secretBearing: false,
    },
    requires: { arch: LINUX_ARCHES, cgroupV2: "warning" },
  },
  tart: {
    capabilities: {
      docker: "full",
      foreignArch: "rosetta",
      guestOs: ["macos", "linux"],
      guiSession: true,
      hostFilter: "host-side",
      hostOs: "darwin",
      id: "tart",
      isolation: "vm",
      maxMacosGuests: MACOS_GUESTS_PER_HOST,
      secretBearing: true,
    },
    requires: { arch: APPLE_SILICON, minMacos: VIRTUALIZATION_MIN_MACOS },
  },
};

export const AUTO_ORDER: { readonly [Os in HostOs]: { readonly [Guest in GuestOs]: readonly DriverId[] } } = {
  darwin: { linux: ["apple-container", "tart"], macos: ["tart"] },
  linux: { linux: ["firecracker", "podman-gvisor"], macos: [] },
};

export const HOST_OS_NAMES: Record<HostOs, string> = { darwin: "macOS", linux: "Linux" };

export const GUEST_OS_NAMES: Record<GuestOs, string> = { linux: "Linux", macos: "macOS" };
