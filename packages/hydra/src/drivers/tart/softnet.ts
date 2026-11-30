import { networkInterfaces } from "node:os";
import { type Cidr, contains, parseCidr, parseIpv4 } from "../../net/ipv4";

export type InterfaceAddresses = ReturnType<typeof networkInterfaces>;

export const SOFTNET_BLOCKS: readonly string[] = [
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

const HOST_PREFIX = 32;
const FIXED = SOFTNET_BLOCKS.map((text) => parseCidr(text) as Cidr);

export function softnetBlockList(interfaces: InterfaceAddresses = networkInterfaces()): readonly string[] {
  const hostAddresses = Object.values(interfaces)
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === "IPv4")
    .map((entry) => entry.address)
    .filter((address) => {
      const parsed = parseIpv4(address);
      return parsed !== undefined && !FIXED.some((range) => contains(range, parsed));
    });
  return [...SOFTNET_BLOCKS, ...[...new Set(hostAddresses)].sort().map((address) => `${address}/${HOST_PREFIX}`)];
}
