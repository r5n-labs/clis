import { networkInterfaces } from "node:os";
import type { HostBudget } from "../host/budget";
import { type Cidr, contains, parseCidr, parseIpv4 } from "./ipv4";

export const PF_ANCHOR = "com.apple/hydra";
export const PF_ANCHOR_POINT = 'anchor "com.apple/*"';
export const PF_TABLES = ["hydra_guests", "hydra_block4", "hydra_self"] as const;
export const BLOCKED_DESTINATIONS: readonly string[] = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "224.0.0.0/4",
  "240.0.0.0/4",
];

export type PfTable = (typeof PF_TABLES)[number];

export type InterfaceAddress = { address: string; family: string | number };

export type HostInterfaces = Record<string, readonly InterfaceAddress[] | undefined>;

export type AnchorInputs = {
  bridges: readonly string[];
  clashes: readonly string[];
  guestRanges: readonly string[];
  self: readonly string[];
};

export type AnchorState = { rules: string[]; tables: Record<PfTable, string[] | null> };

export type RenderedAnchor = { inputs: AnchorInputs; rules: string[]; tables: Record<PfTable, string[]>; text: string };

const [GUESTS, BLOCKED, SELF] = PF_TABLES;
const BRIDGE_NAME = /^bridge(\d+)$/;
const INTERFACE_NAME = /^[a-z][a-z0-9]{0,15}$/;
const IPV4_FAMILIES: readonly (string | number)[] = ["IPv4", 4];
const NOISE = /^(No ALTQ support in kernel|ALTQ related functions disabled)/;

export function guestRanges(budget: HostBudget): string[] {
  return Object.values(budget.fleets).flatMap((fleet) => (fleet.guestRange === undefined ? [] : [fleet.guestRange]));
}

export function anchorInputs(
  ranges: readonly string[],
  interfaces: HostInterfaces = networkInterfaces(),
): AnchorInputs {
  const cidrs = ranges.map((range) => parseCidr(range)).filter((cidr): cidr is Cidr => cidr !== undefined);
  const self = new Map<number, string>();
  const bridges = new Map<number, string>();
  const clashes: string[] = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const entry of addresses ?? []) {
      const address = IPV4_FAMILIES.includes(entry.family) ? parseIpv4(entry.address) : undefined;
      if (address === undefined) continue;
      self.set(address, entry.address);
      if (!cidrs.some((cidr) => contains(cidr, address))) continue;
      const bridge = BRIDGE_NAME.exec(name);
      if (bridge) bridges.set(Number(bridge[1]), name);
      else clashes.push(`${INTERFACE_NAME.test(name) ? name : "interface"} address ${entry.address}`);
    }
  }
  return { bridges: sortedValues(bridges), clashes, guestRanges: [...ranges], self: sortedValues(self) };
}

export function renderAnchor(inputs: AnchorInputs): RenderedAnchor {
  const rules = [
    `block drop in quick inet from <${GUESTS}> to <${SELF}>`,
    `block drop in quick inet from <${GUESTS}> to <${BLOCKED}>`,
    ...inputs.bridges.map((bridge) => `block drop in quick on ${bridge} inet6 all`),
    `pass in quick inet proto tcp from <${GUESTS}> to any flags S/SA keep state`,
    `pass in quick inet proto udp from <${GUESTS}> to any keep state`,
    `pass in quick inet proto icmp from <${GUESTS}> to any keep state`,
  ];
  const tables: Record<PfTable, string[]> = {
    hydra_block4: [...BLOCKED_DESTINATIONS],
    hydra_guests: [...inputs.guestRanges],
    hydra_self: [...inputs.self],
  };
  const text = [
    table(GUESTS, "const", tables.hydra_guests),
    table(BLOCKED, "const", tables.hydra_block4),
    table(SELF, "persist", tables.hydra_self),
    ...rules,
    "",
  ].join("\n");
  return { inputs, rules, tables, text };
}

export function ruleLines(output: string): string[] {
  return output
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line.length > 0 && !NOISE.test(line));
}

export function tableLines(output: string): string[] {
  return ruleLines(output).sort();
}

export function anchorDifferences(expected: AnchorState, loaded: AnchorState): string[] {
  const rules =
    expected.rules.join("\n") === loaded.rules.join("\n")
      ? []
      : [
          ...missing(expected.rules, loaded.rules).map((rule) => `rule missing: ${rule}`),
          ...missing(loaded.rules, expected.rules).map((rule) => `rule not rendered: ${rule}`),
          ...(sameSet(expected.rules, loaded.rules) ? ["rules in another order"] : []),
        ];
  const tables = PF_TABLES.flatMap((name) => {
    const want = expected.tables[name];
    const have = loaded.tables[name];
    if (want === null) return [];
    if (have === null) return [`table <${name}> is not loaded`];
    return [
      ...missing(want, have).map((entry) => `table <${name}> lacks ${entry}`),
      ...missing(have, want).map((entry) => `table <${name}> also holds ${entry}`),
    ];
  });
  return [...rules, ...tables];
}

function table(name: PfTable, kind: "const" | "persist", entries: readonly string[]): string {
  return entries.length === 0 ? `table <${name}> ${kind}` : `table <${name}> ${kind} { ${entries.join(", ")} }`;
}

function sortedValues(entries: ReadonlyMap<number, string>): string[] {
  return [...entries.entries()].sort(([a], [b]) => a - b).map(([, value]) => value);
}

function missing(from: readonly string[], within: readonly string[]): string[] {
  const present = new Set(within);
  return from.filter((entry) => !present.has(entry));
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return missing(a, b).length === 0 && missing(b, a).length === 0;
}
