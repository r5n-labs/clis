import { readFile } from "node:fs/promises";
import { hasErrorCode } from "@r5n/cli-core";

export type HostLookup = { addresses: string[]; durationMs: number; host: string; timedOut: boolean };

const LOOKUP_TIMEOUT_MS = 10_000;
const RESOLV_CONF = "/etc/resolv.conf";
const SCUTIL_NAMESERVER = /^\s*nameserver\[\d+\]\s*:\s*(\S+)/gm;
const RESOLV_CONF_NAMESERVER = /^\s*nameserver\s+(\S+)/gm;
const DSCACHEUTIL_ADDRESS = /^(?:ip|ipv6)_address:\s*(\S+)/gm;
const GETENT_ADDRESS = /^(\S+)\s/gm;

export async function listDnsServers(): Promise<string[]> {
  const [output, pattern] = Bun.which("scutil")
    ? [(await capture(["scutil", "--dns"])).output, SCUTIL_NAMESERVER]
    : [await readResolvConf(), RESOLV_CONF_NAMESERVER];
  return unique(matches(output, pattern));
}

export function hostLookupAvailable(): boolean {
  return Bun.which("dscacheutil") !== null || Bun.which("getent") !== null;
}

export async function lookupHost(host: string): Promise<HostLookup> {
  const [command, pattern] = Bun.which("dscacheutil")
    ? [["dscacheutil", "-q", "host", "-a", "name", host], DSCACHEUTIL_ADDRESS]
    : [["getent", "hosts", host], GETENT_ADDRESS];
  const started = performance.now();
  const { output, timedOut } = await capture(command);
  const durationMs = Math.round(performance.now() - started);
  return { addresses: unique(matches(output, pattern)), durationMs, host, timedOut };
}

export async function lookupHosts(hosts: Iterable<string>): Promise<Map<string, HostLookup>> {
  const lookups = await Promise.all(unique([...hosts]).map(lookupHost));
  return new Map(lookups.map((lookup) => [lookup.host, lookup]));
}

async function capture(command: string[]): Promise<{ output: string; timedOut: boolean }> {
  const proc = Bun.spawn(command, { stderr: "ignore", stdin: "ignore", stdout: "pipe", timeout: LOOKUP_TIMEOUT_MS });
  const [output] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return { output, timedOut: proc.signalCode !== null };
}

async function readResolvConf(): Promise<string> {
  try {
    return await readFile(RESOLV_CONF, "utf-8");
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return "";
    throw error;
  }
}

function matches(output: string, pattern: RegExp): string[] {
  return [...output.matchAll(pattern)].flatMap((match) => (match[1] ? [match[1]] : []));
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
