import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type HostBudget, parseHostBudget } from "../../src/host/budget";
import { connectHost, type HostClient } from "../../src/host/client";
import { type HostDaemon, startHostDaemon } from "../../src/host/daemon";
import type { LeaseRequest } from "../../src/host/leases";
import type { LiveReading } from "../../src/host/live";

export type Json = Record<string, unknown>;

export const CALM: LiveReading = {
  cores: 16,
  diskFreeGiB: 500,
  freeMemoryMiB: 64 * 1024,
  load1: 1,
  pressure: "normal",
  readAt: 0,
};

export function budgetJson(root: string, overrides: Json = {}): Json {
  return {
    fleets: {
      acme: { account: "acme-ci", ceilings: { linux: "none", "macos-vm": 2 }, weight: 3 },
      zeta: { account: "zeta-ci", ceilings: { linux: 8, "macos-vm": 2 }, weight: 1 },
    },
    memoryMiB: 16_384,
    socketDir: join(root, "run"),
    stateDir: join(root, "state"),
    ...overrides,
  };
}

export function budgetFor(root: string, overrides: Json = {}): HostBudget {
  return parseHostBudget(budgetJson(root, overrides));
}

export function linuxRequest(slot: string, overrides: Partial<LeaseRequest> = {}): LeaseRequest {
  return { class: "linux", cpus: 2, diskGiB: 30, memoryMiB: 4096, pool: "linux", priority: 50, slot, ...overrides };
}

export function macosRequest(slot: string, overrides: Partial<LeaseRequest> = {}): LeaseRequest {
  return { class: "macos-vm", cpus: 4, diskGiB: 60, memoryMiB: 8192, pool: "macos", priority: 90, slot, ...overrides };
}

export function tempRoot(roots: string[], prefix = "hydra-host-"): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  roots.push(root);
  return root;
}

export function removeRoots(roots: string[]): void {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
}

export type HostFixture = {
  budget: HostBudget;
  connect(fleet: string): Promise<HostClient>;
  daemon: HostDaemon;
  lines: string[];
  live: { reading: LiveReading };
};

export async function startFixture(budget: HostBudget, reading: LiveReading = CALM): Promise<HostFixture> {
  const live = { reading };
  const lines: string[] = [];
  const uid = process.getuid?.() ?? 0;
  const daemon = await startHostDaemon({
    budget,
    live: async () => ({ ...live.reading, readAt: Date.now() }),
    log: (line) => lines.push(line),
    tickMs: 50,
    uidOf: async () => uid,
  });
  const clients: HostClient[] = [];
  return {
    budget,
    connect: async (fleet) => {
      const client = await connectHost(daemon.socketPath(fleet));
      clients.push(client);
      return client;
    },
    daemon: {
      ...daemon,
      stop: async () => {
        for (const client of clients.splice(0)) client.close();
        await daemon.stop();
      },
    },
    lines,
    live,
  };
}

export function settled<T>(promise: Promise<T>, waitMs = 150): Promise<T | "pending"> {
  return Promise.race([promise, Bun.sleep(waitMs).then(() => "pending" as const)]);
}
