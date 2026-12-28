const LOOPBACK = "127.0.0.1";
const NOWHERE = "registry.invalid";
const PROXIES = ["http_proxy", "HTTP_PROXY", "all_proxy", "ALL_PROXY"];
const REACHED_OUT = 97;

type Target = Parameters<typeof fetch>[0];

const original = globalThis.fetch;
const addressOf = (target: Target): string => String(target instanceof Request ? target.url : target);
const hostOf = (address: string): string => new URL(address).hostname;

function replaceFetch(ask: (target: Target, init?: RequestInit) => Promise<Response>): void {
  globalThis.fetch = Object.assign(ask, { preconnect: () => undefined });
}

function staysHere(address: string): boolean {
  const proxies = PROXIES.map((name) => process.env[name] ?? "").filter((proxy) => proxy !== "");
  if (proxies.some((proxy) => hostOf(proxy) !== LOOPBACK)) return false;
  return hostOf(address) === LOOPBACK || (hostOf(address) === NOWHERE && proxies.length > 0);
}

export function allowLoopback(): void {
  replaceFetch((target, init) => {
    if (staysHere(addressOf(target))) return original(target, init);
    process.stderr.write(`The reference tried to reach ${addressOf(target)}\n`);
    process.exit(REACHED_OUT);
  });
}

replaceFetch((target) => {
  throw new Error(`The reference tried to reach ${addressOf(target)}`);
});
