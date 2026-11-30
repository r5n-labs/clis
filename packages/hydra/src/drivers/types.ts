import type { StdinSecret } from "./secret";

export const DRIVER_IDS = ["apple-container", "tart", "firecracker", "podman-gvisor", "native"] as const;

export type DriverId = (typeof DRIVER_IDS)[number];

export const AUTO_DRIVER = "auto";

export type DriverChoice = DriverId | typeof AUTO_DRIVER;

export type HostOs = "darwin" | "linux";

export type GuestOs = "linux" | "macos";

export type Arch = "arm64" | "x86_64";

export type Isolation = "vm" | "user-space-kernel" | "host-user";

export type DockerSupport = "none" | "limited" | "full";

export type ForeignArch = "rosetta" | "qemu" | "none";

export type HostFilter = "host-side" | "guest-side" | "none";

export type DriverCapabilities = {
  docker: DockerSupport;
  foreignArch: ForeignArch;
  guestOs: readonly GuestOs[];
  guiSession: boolean;
  hostFilter: HostFilter;
  hostOs: HostOs;
  id: DriverId;
  isolation: Isolation;
  maxMacosGuests?: number;
  secretBearing: boolean;
};

export type PoolNeeds = {
  allowWeakerIsolation: boolean;
  docker: DockerSupport;
  foreignArch: boolean;
  guestOs: GuestOs;
  guiSession: boolean;
  secretBearing: boolean;
};

export type FindingLevel = "error" | "warning";

export type HostFinding = { code: string; detail: string; fix: string; level: FindingLevel };

export type HostCheck = { findings: readonly HostFinding[] };

export type DriverHealth = { findings: readonly HostFinding[] };

export type Capacity = { cpus: number; diskGiB: number; guests?: number; memoryMiB: number };

export type SlotSpec = {
  cpus: number;
  diskGiB: number;
  docker: boolean;
  foreignArch: boolean;
  guestOs: GuestOs;
  image: string;
  memoryMiB: number;
  name: string;
  pool: string;
  secretBearing: boolean;
};

export type SlotHandle = { driver: DriverId; name: string; pool: string };

export type SlotState =
  | { kind: "preparing" }
  | { kind: "running" }
  | { busy: boolean; kind: "runner-alive" }
  | { code: number; kind: "exited" }
  | { kind: "gone" };

export type GoneProof = { checked: readonly string[]; leftovers: readonly string[] };

export type LogLimit = { bytes: number };

export type LogChunk = { file: string; text: string };

export type SlotDriver = {
  capabilities(): DriverCapabilities;
  capacity(): Promise<Capacity>;
  checkHost(): Promise<HostCheck>;
  create(spec: SlotSpec): Promise<SlotHandle>;
  destroy(slot: SlotHandle): Promise<void>;
  health(): Promise<DriverHealth>;
  list(): Promise<readonly SlotHandle[]>;
  logs(slot: SlotHandle, limit: LogLimit): AsyncIterable<LogChunk>;
  runJit(slot: SlotHandle, jit: StdinSecret): Promise<void>;
  start(slot: SlotHandle): Promise<void>;
  state(slot: SlotHandle): Promise<SlotState>;
  verifyGone(slot: SlotHandle): Promise<GoneProof>;
};

export type DriverSet = Partial<Record<DriverId, SlotDriver>>;

export function isDriverId(value: string): value is DriverId {
  return (DRIVER_IDS as readonly string[]).includes(value);
}
