import { networkInterfaces } from "node:os";
import { type Cidr, contains, NON_ROUTABLE_BLOCKS, parseCidr, parseIpv4 } from "../../net/ipv4";

export type InterfaceAddresses = ReturnType<typeof networkInterfaces>;

const HOST_PREFIX = 32;
const FIXED = NON_ROUTABLE_BLOCKS.map((text) => parseCidr(text) as Cidr);

export function softnetBlockList(interfaces: InterfaceAddresses = networkInterfaces()): readonly string[] {
  const hostAddresses = Object.values(interfaces)
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === "IPv4")
    .map((entry) => entry.address)
    .filter((address) => {
      const parsed = parseIpv4(address);
      return parsed !== undefined && !FIXED.some((range) => contains(range, parsed));
    });
  return [...NON_ROUTABLE_BLOCKS, ...[...new Set(hostAddresses)].sort().map((address) => `${address}/${HOST_PREFIX}`)];
}
