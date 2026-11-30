import type { HostFinding } from "../types";
import { type ContainerEntry, type NetworkEntry, readContainers, readNetworks } from "./inventory";
import { AppleContainerError, type ContainerTool } from "./tool";

export type NetworkRange = { range: string; subnetPrefix: number };

export type PlannedNetwork = { name: string; subnet: string };

export type NetworkPoolStatus = {
  findings: readonly HostFinding[];
  free: readonly string[];
  inUse: readonly string[];
  missing: readonly string[];
};

export type NetworkPrepareReport = { created: readonly string[]; findings: readonly HostFinding[] };

export type NetworkPool = {
  networkOf(slot: string): string | undefined;
  plan: readonly PlannedNetwork[];
  prepare(): Promise<NetworkPrepareReport>;
  release(slot: string): void;
  status(): Promise<NetworkPoolStatus>;
  take(slot: string): Promise<string>;
};

type Cidr = { base: number; prefix: number };

type Survey = { containers: readonly ContainerEntry[]; networks: ReadonlyMap<string, NetworkEntry> };

export const FLEET_LABEL = "org.r5nlabs.hydra.fleet";

const IPV4_BITS = 32;
const OCTET_MAX = 255;
const OCTET_BITS = 8;
const OCTETS = 4;
const MIN_SUBNET_PREFIX = 16;
const MAX_SUBNET_PREFIX = 28;
const MAX_NETWORKS = 256;
const UNKNOWN_NETWORKS = "network-unknown";
const FULL_MASK = 0xffffffff;
const DECIMAL = /^(0|[1-9]\d{0,2})$/;
const PREFIX_LENGTH = /^(0|[1-9]\d?)$/;
const PRIVATE_RANGES = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"].map((text) => parseCidr(text) as Cidr);
const NON_PUBLIC_RANGES = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
].map((text) => parseCidr(text) as Cidr);

export function parseIpv4(text: string): number | undefined {
  const parts = text.split(".");
  if (parts.length !== OCTETS || !parts.every((part) => DECIMAL.test(part) && Number(part) <= OCTET_MAX)) {
    return undefined;
  }
  return parts.reduce((address, part) => address * (OCTET_MAX + 1) + Number(part), 0);
}

export function parseCidr(text: string): Cidr | undefined {
  const [address, prefixText, extra] = text.split("/");
  const base = address === undefined ? undefined : parseIpv4(address);
  const prefix = Number(prefixText);
  if (base === undefined || extra !== undefined || !PREFIX_LENGTH.test(prefixText ?? "")) {
    return undefined;
  }
  if (prefix < 0 || prefix > IPV4_BITS || (base & ~mask(prefix)) >>> 0 !== 0) return undefined;
  return { base, prefix };
}

export function isPublicIpv4(text: string): boolean {
  const address = parseIpv4(text);
  return address !== undefined && !NON_PUBLIC_RANGES.some((range) => contains(range, address));
}

export function planNetworks(fleet: string, range: NetworkRange): PlannedNetwork[] {
  const cidr = parseCidr(range.range);
  if (!cidr) throw new Error(`The network range "${range.range}" is not an IPv4 CIDR block without host bits`);
  if (!PRIVATE_RANGES.some((block) => block.prefix <= cidr.prefix && contains(block, cidr.base))) {
    throw new Error(`The network range ${range.range} must lie inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16`);
  }
  const { subnetPrefix } = range;
  if (!Number.isInteger(subnetPrefix) || subnetPrefix < MIN_SUBNET_PREFIX || subnetPrefix > MAX_SUBNET_PREFIX) {
    throw new Error(`The subnet prefix must be a whole number from ${MIN_SUBNET_PREFIX} to ${MAX_SUBNET_PREFIX}`);
  }
  if (subnetPrefix < cidr.prefix) throw new Error(`A /${subnetPrefix} subnet does not fit in ${range.range}`);
  const count = 2 ** (subnetPrefix - cidr.prefix);
  if (count > MAX_NETWORKS) {
    throw new Error(`${range.range} holds ${count} /${subnetPrefix} subnets; a fleet has at most ${MAX_NETWORKS}`);
  }
  const size = 2 ** (IPV4_BITS - subnetPrefix);
  return Array.from({ length: count }, (_, index) => ({
    name: `hydra-${fleet}-net-${index + 1}`,
    subnet: `${formatIpv4(cidr.base + index * size)}/${subnetPrefix}`,
  }));
}

export function networkPool(tool: ContainerTool, fleet: string, range: NetworkRange): NetworkPool {
  const plan = planNetworks(fleet, range);
  const reserved = new Map<string, string>();
  let queue: Promise<unknown> = Promise.resolve();

  const survey = async (): Promise<Survey> => {
    const [networks, containers] = await Promise.all([readNetworks(tool), readContainers(tool)]);
    return { containers, networks: new Map(networks.map((network) => [network.name, network])) };
  };

  const classify = (found: Survey): NetworkPoolStatus => {
    const attached = new Set(found.containers.flatMap((container) => container.networks));
    const held = new Set(reserved.values());
    const unreadable = found.containers.filter((container) => container.unread.includes("networks"));
    const findings = [
      ...subnetFindings(plan, found.networks),
      ...strayFindings(fleet, plan, found.networks),
      ...unreadableFindings(unreadable),
    ];
    const usable = plan.filter((network) => found.networks.get(network.name)?.subnet === network.subnet);
    const free = unreadable.length > 0 ? [] : usable.filter((network) => !attached.has(network.name));
    return {
      findings,
      free: free.filter((network) => !held.has(network.name)).map(nameOf),
      inUse: usable.filter((network) => attached.has(network.name) || held.has(network.name)).map(nameOf),
      missing: plan.filter((network) => !found.networks.has(network.name)).map(nameOf),
    };
  };

  const take = async (slot: string): Promise<string> => {
    const status = classify(await survey());
    const network = status.free[0];
    if (!network) {
      const unknown = status.findings.find((finding) => finding.code === UNKNOWN_NETWORKS)?.detail;
      throw new AppleContainerError(
        "no-network",
        "find a free network for",
        slot,
        unknown ??
          `all ${status.inUse.length} usable networks of the fleet are in use${status.missing.length > 0 ? `, and ${status.missing.length} are not created yet` : ""}`,
      );
    }
    reserved.set(slot, network);
    return network;
  };

  const prepare = async (): Promise<NetworkPrepareReport> => {
    const found = await survey();
    const created: string[] = [];
    const findings: HostFinding[] = [
      ...subnetFindings(plan, found.networks),
      ...strayFindings(fleet, plan, found.networks),
    ];
    for (const network of plan) {
      if (found.networks.has(network.name)) continue;
      const clash = overlapping(network, found.networks);
      if (clash) {
        findings.push(overlapFinding(network, clash));
        continue;
      }
      await tool.run("create", `network ${network.name}`, [
        "network",
        "create",
        "--subnet",
        network.subnet,
        "--label",
        `${FLEET_LABEL}=${fleet}`,
        network.name,
      ]);
      created.push(network.name);
    }
    return { created, findings };
  };

  const serialised = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    networkOf: (slot) => reserved.get(slot),
    plan,
    prepare: () => serialised(prepare),
    release: (slot) => {
      reserved.delete(slot);
    },
    status: async () => classify(await survey()),
    take: (slot) => serialised(() => take(slot)),
  };
}

function subnetFindings(plan: readonly PlannedNetwork[], networks: ReadonlyMap<string, NetworkEntry>): HostFinding[] {
  return plan.flatMap((network) => {
    const found = networks.get(network.name);
    if (!found || found.subnet === network.subnet) return [];
    return [
      {
        code: "network-subnet",
        detail: `Network ${network.name} has subnet ${found.subnet ?? "(none)"}, not ${network.subnet}; Hydra leaves it alone and starts no guest on it`,
        fix: `Delete ${network.name} once no container uses it, so Hydra can create it again, or change the fleet's network range`,
        level: "error",
      },
    ];
  });
}

function strayFindings(
  fleet: string,
  plan: readonly PlannedNetwork[],
  networks: ReadonlyMap<string, NetworkEntry>,
): HostFinding[] {
  const planned = new Set(plan.map(nameOf));
  const prefix = `hydra-${fleet}-net-`;
  return [...networks.keys()]
    .filter((name) => name.startsWith(prefix) && !planned.has(name))
    .map((name) => ({
      code: "network-unplanned",
      detail: `Network ${name} carries the fleet's prefix but lies outside its network range; Hydra leaves it alone`,
      fix: `Delete ${name} if nothing uses it`,
      level: "warning",
    }));
}

function unreadableFindings(containers: readonly ContainerEntry[]): HostFinding[] {
  if (containers.length === 0) return [];
  return [
    {
      code: UNKNOWN_NETWORKS,
      detail: `container list does not show the networks of ${containers.map((container) => container.id).join(", ")}, so Hydra cannot tell which networks are free and starts no guest`,
      fix: "Check that the installed Apple container version is the one Hydra is pinned to",
      level: "error",
    },
  ];
}

function overlapping(network: PlannedNetwork, networks: ReadonlyMap<string, NetworkEntry>): NetworkEntry | undefined {
  const planned = parseCidr(network.subnet) as Cidr;
  return [...networks.values()].find((other) => {
    const cidr = other.subnet === undefined ? undefined : parseCidr(other.subnet);
    return cidr !== undefined && overlaps(planned, cidr);
  });
}

function overlapFinding(network: PlannedNetwork, clash: NetworkEntry): HostFinding {
  return {
    code: "network-overlap",
    detail: `Network ${network.name} would use ${network.subnet}, which overlaps ${clash.name} (${clash.subnet}); Hydra did not create it`,
    fix: "Choose a fleet network range that no other container network uses",
    level: "error",
  };
}

function nameOf(network: PlannedNetwork): string {
  return network.name;
}

function mask(prefix: number): number {
  return prefix === 0 ? 0 : (FULL_MASK << (IPV4_BITS - prefix)) >>> 0;
}

function contains(range: Cidr, address: number): boolean {
  return (address & mask(range.prefix)) >>> 0 === range.base;
}

function overlaps(a: Cidr, b: Cidr): boolean {
  const prefix = Math.min(a.prefix, b.prefix);
  return (a.base & mask(prefix)) >>> 0 === (b.base & mask(prefix)) >>> 0;
}

function formatIpv4(address: number): string {
  return Array.from(
    { length: OCTETS },
    (_, index) => (address >>> (OCTET_BITS * (OCTETS - 1 - index))) & OCTET_MAX,
  ).join(".");
}
