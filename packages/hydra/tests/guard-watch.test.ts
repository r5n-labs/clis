import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Alert } from "../src/alerts/types";
import type { PoolConfig } from "../src/config/pools";
import { stdinSecret } from "../src/drivers/secret";
import type { SlotSpec } from "../src/drivers/types";
import { createGitHubClient } from "../src/github";
import {
  baselineOf,
  createGuardReader,
  createGuardWatch,
  type GuardRecord,
  type GuardWatch,
  mintedRunners,
  type PoolSnapshot,
} from "../src/guard";
import { HostClientError } from "../src/host";
import type { Lease } from "../src/host/leases";
import {
  type DemandSource,
  type HostLink,
  leaseRequest,
  openLedger,
  type Supervisor,
  startSupervisor,
} from "../src/supervisor";
import { fakeDriver } from "./helpers/fake-driver";
import { closedForks, type FakePolicyGitHub, fakeGroup, fakePolicyGitHub } from "./helpers/fake-policy";
import { removeRoots, tempRoot } from "./helpers/host";

const POOL = "linux";
const TOKEN = `ghs_${"w".repeat(36)}`;
const WAIT_MS = 5_000;
const STEP_MS = 5;
const TIMING = { healthMs: 50, pollMs: 10, retryMs: 20, stopMs: 1_000, tickMs: 20, undestroyedRetryMs: 50 };
const CONFIG: PoolConfig = {
  ceiling: "none",
  demand: "scaleset",
  driver: "apple-container",
  guestOs: "linux",
  labels: ["self-hosted", "Linux", "ARM64", "acme-linux"],
  resources: { cpus: 2, diskGiB: 30, memoryMiB: 4096 },
  runnerGroup: "ci",
  url: "https://github.com/acme",
};

const fakes: FakePolicyGitHub[] = [];
const watches: GuardWatch[] = [];
const supervisors: Supervisor[] = [];
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(watches.splice(0).map((watch) => watch.stop()));
  await Promise.all(supervisors.splice(0).map((supervisor) => supervisor.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  removeRoots(roots);
});

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(STEP_MS);
  }
}

async function guarded(options: { intervalMs?: number; retryMs?: number } = {}) {
  const fake = fakePolicyGitHub({
    groups: [fakeGroup({ id: 7, name: "ci", runners: [{ id: 102, name: "old-runner-1" }] })],
  });
  fakes.push(fake);
  const reader = createGuardReader(createGitHubClient({ apiUrl: fake.url, auth: { token: async () => TOKEN } }));
  const minted = mintedRunners([]);
  const first = await reader.snapshots({ [POOL]: CONFIG });
  const holder: { record?: GuardRecord; unreadable?: Error } = {
    record: {
      pools: { [POOL]: baselineOf(first[POOL] as PoolSnapshot, minted) },
      recordedAt: new Date().toISOString(),
    },
  };
  const alerts: Alert[] = [];
  const lines: string[] = [];
  const watch = createGuardWatch({
    alert: (alert) => alerts.push(alert),
    intervalMs: options.intervalMs,
    log: (line) => lines.push(line),
    minted: () => minted,
    pools: { [POOL]: CONFIG },
    reader,
    record: () => {
      if (holder.unreadable) throw holder.unreadable;
      return holder.record;
    },
    retryMs: options.retryMs,
  });
  watches.push(watch);
  return { alerts, fake, holder, lines, minted, watch };
}

describe("guard watch", () => {
  test("holds a pool while it differs, alerts each finding once and lets it go when it is as recorded again", async () => {
    const { alerts, fake, lines, watch } = await guarded();
    await watch.round();
    expect(watch.held(POOL)).toBeUndefined();

    fake.state.privateFork = { ...closedForks(), send_write_tokens_to_workflows: true };
    fake.state.groups[0]?.runners.push({ id: 103, name: "stranger" });
    await watch.round();
    await watch.round();

    expect(watch.held(POOL)).toBe(
      "acme now sends write tokens to fork pull request workflows; runner 103 in runner group ci of acme was not minted by this fleet",
    );
    expect(alerts).toEqual([
      { detail: "acme now sends write tokens to fork pull request workflows", pool: POOL, reason: "guard-drift" },
      {
        detail: "runner 103 in runner group ci of acme was not minted by this fleet",
        pool: POOL,
        reason: "foreign-runner",
      },
    ]);

    fake.state.privateFork = closedForks();
    fake.state.groups[0]?.runners.pop();
    await watch.round();

    expect(watch.held(POOL)).toBeUndefined();
    expect(lines.filter((line) => line.includes("takes jobs again"))).toHaveLength(1);
  });

  test("a new record that accepts the change lets the pool go without a restart", async () => {
    const { fake, holder, minted, watch } = await guarded();
    fake.state.approval = "first_time_contributors";
    await watch.round();
    expect(watch.held(POOL)).toContain("now asks approval");

    const reader = createGuardReader(createGitHubClient({ apiUrl: fake.url, auth: { token: async () => TOKEN } }));
    const current = await reader.snapshots({ [POOL]: CONFIG });
    holder.record = {
      pools: { [POOL]: baselineOf(current[POOL] as PoolSnapshot, minted) },
      recordedAt: new Date().toISOString(),
    };
    await watch.round();

    expect(watch.held(POOL)).toBeUndefined();
  });

  test("failed reads change nothing and alert once after three rounds in a row", async () => {
    const { alerts, fake, watch } = await guarded();
    fake.state.groups[0]?.runners.push({ id: 103, name: "stranger" });
    await watch.round();
    expect(watch.held(POOL)).toBeDefined();
    alerts.length = 0;

    fake.state.failures = Number.POSITIVE_INFINITY;
    for (let round = 0; round < 4; round++) await watch.round();

    expect(watch.held(POOL)).toBeDefined();
    expect(alerts).toEqual([
      {
        detail:
          "3 rounds in a row failed; the last: Read the fork pull request settings for private repositories of acme returned 403",
        reason: "guard-failed",
      },
    ]);
  });

  test("a guard record that cannot be read or is gone holds every pool", async () => {
    const { alerts, holder, watch } = await guarded();
    holder.unreadable = new Error("Guard record /home/ledger/guard.json can be written by other users");
    await watch.round();

    expect(watch.held(POOL)).toContain("the guard record cannot be read");
    expect(alerts.map((alert) => alert.reason)).toEqual(["guard-drift"]);

    holder.unreadable = undefined;
    holder.record = undefined;
    await watch.round();

    expect(watch.held(POOL)).toBe("the guard record holds no baseline for this pool");
  });

  test("the loop checks again every interval", async () => {
    const { fake, watch } = await guarded({ intervalMs: 10 });
    await watch.round();
    expect(watch.held(POOL)).toBeUndefined();
    watch.start();
    fake.state.groups[0]?.runners.push({ id: 103, name: "stranger" });

    await until(() => watch.held(POOL) !== undefined, "the loop to hold the pool");
  });

  test("every pool is held until a round reads GitHub, and the loop retries sooner while reads fail", async () => {
    const { alerts, fake, watch } = await guarded({ intervalMs: 60_000, retryMs: 10 });
    expect(watch.held(POOL)).toBe("the guard has not yet compared the pool with its record");

    fake.state.failures = 2;
    await watch.round();
    expect(watch.held(POOL)).toBe("the guard has not yet compared the pool with its record");

    watch.start();
    await until(() => watch.held(POOL) === undefined, "a retried round to let the pool go");
    expect(alerts).toEqual([]);
  });
});

function spec(pool: string, name: string): SlotSpec {
  return {
    ...CONFIG.resources,
    docker: false,
    foreignArch: false,
    guestOs: "linux",
    image: "",
    name,
    pool,
    secretBearing: false,
  };
}

function grantingHost(): HostLink {
  return {
    close: () => undefined,
    connected: () => true,
    lease: async (request): Promise<Lease> => ({
      ...leaseRequest(POOL, CONFIG, request.slot),
      fleet: "acme",
      grantedAt: new Date().toISOString(),
      origin: "granted",
    }),
    offer: async () => [],
    release: async () => ({ released: true, withdrawn: false }),
    status: () => Promise.reject(new HostClientError("", "unreachable", "This fake host has no status")),
  };
}

describe("a held pool in the supervisor", () => {
  test("starts no slot, retires its idle runner and serves again once let go", async () => {
    const ledger = openLedger(join(tempRoot(roots, "hydra-guard-serve-"), "home"));
    const desired = { count: 1 };
    const releases: string[] = [];
    const source: DemandSource = {
      desired: () => desired.count,
      kind: "scaleset",
      mint: async (slot) => ({ jit: stdinSecret("not-a-real-configuration"), runner: { id: 1, name: slot } }),
      pool: POOL,
      release: async (runner) => {
        releases.push(runner.name);
        return "removed";
      },
      start: async () => undefined,
      status: () => ({ demand: desired.count, kind: "scaleset", pool: POOL, state: "listening" }),
      stop: async () => undefined,
    };
    const held: { detail?: string } = {};
    const supervisor = await startSupervisor({
      alert: () => undefined,
      drivers: { [POOL]: fakeDriver() },
      fleet: "acme",
      held: () => held.detail,
      host: grantingHost(),
      ledger,
      log: () => undefined,
      pools: { [POOL]: CONFIG },
      sources: { [POOL]: source },
      spec,
      timing: TIMING,
    });
    supervisors.push(supervisor);
    await until(() => ledger.slots()[0]?.phase === "online", "the first slot to come online");
    const first = ledger.slots()[0]?.name as string;

    held.detail = "runner 103 in runner group ci of acme was not minted by this fleet";
    await until(() => ledger.get(first)?.phase === "verified", "the idle slot to be retired");
    await Bun.sleep(TIMING.tickMs * 5);

    expect([...new Set(releases)]).toEqual([first]);
    expect(ledger.slots()).toHaveLength(1);
    expect(supervisor.status().pools[0]).toMatchObject({ detail: held.detail, health: "drained" });

    held.detail = undefined;
    await until(() => ledger.slots().length === 2, "a new slot once the pool is let go");
    expect(supervisor.status().pools[0]?.health).toBe("serving");
  });
});
