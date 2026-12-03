export type Cidr = { base: number; prefix: number };

export const IPV4_BITS = 32;
export const PRIVATE_BLOCKS: readonly string[] = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];
export const NON_ROUTABLE_BLOCKS: readonly string[] = [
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

const OCTET_MAX = 255;
const OCTET_BITS = 8;
const OCTETS = 4;
const FULL_MASK = 0xffffffff;
const DECIMAL = /^(0|[1-9]\d{0,2})$/;
const PREFIX_LENGTH = /^(0|[1-9]\d?)$/;
const PRIVATE_RANGES = PRIVATE_BLOCKS.map((text) => parseCidr(text) as Cidr);
const NON_PUBLIC_RANGES = [...NON_ROUTABLE_BLOCKS, "192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24"].map(
  (text) => parseCidr(text) as Cidr,
);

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

export function isPrivateBlock(cidr: Cidr): boolean {
  return PRIVATE_RANGES.some((block) => block.prefix <= cidr.prefix && contains(block, cidr.base));
}

export function contains(range: Cidr, address: number): boolean {
  return (address & mask(range.prefix)) >>> 0 === range.base;
}

export function overlaps(a: Cidr, b: Cidr): boolean {
  const prefix = Math.min(a.prefix, b.prefix);
  return (a.base & mask(prefix)) >>> 0 === (b.base & mask(prefix)) >>> 0;
}

export function formatIpv4(address: number): string {
  return Array.from(
    { length: OCTETS },
    (_, index) => (address >>> (OCTET_BITS * (OCTETS - 1 - index))) & OCTET_MAX,
  ).join(".");
}

function mask(prefix: number): number {
  return prefix === 0 ? 0 : (FULL_MASK << (IPV4_BITS - prefix)) >>> 0;
}
