import { isAbsolute } from "node:path";

export type Account = { home: string; name: string };

export class AccountLookupError extends Error {
  readonly _tag = "AccountLookupError";

  constructor(detail: string) {
    super(`Could not read this account's directory entry: ${detail}`);
    this.name = "AccountLookupError";
  }
}

const LOOKUP_TIMEOUT_MS = 10_000;
const ENTRY: Record<string, { argv: () => string[]; home: number }> = {
  darwin: { argv: () => ["/usr/bin/id", "-P"], home: 8 },
  linux: { argv: () => ["getent", "passwd", String(process.getuid?.())], home: 5 },
};

export function currentAccount(): Account {
  const entry = ENTRY[process.platform];
  if (!entry) throw new AccountLookupError(`no lookup for ${process.platform}`);
  const result = Bun.spawnSync(entry.argv(), { stderr: "pipe", stdin: "ignore", timeout: LOOKUP_TIMEOUT_MS });
  if (result.exitCode !== 0) throw new AccountLookupError(result.stderr.toString().trim() || "the lookup failed");
  const fields = result.stdout.toString().trim().split(":");
  const name = fields[0];
  const home = fields[entry.home];
  if (!name || !home || !isAbsolute(home)) throw new AccountLookupError("it names no user or no absolute home");
  return { home, name };
}
