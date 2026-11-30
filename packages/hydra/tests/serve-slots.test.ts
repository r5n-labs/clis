import { afterEach, describe, expect, test } from "bun:test";
import { lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { PoolConfig } from "../src/config/pools";
import { BudgetUnavailableError } from "../src/drivers/budget";
import { stdinSecret } from "../src/drivers/secret";
import type { SlotDriver, SlotSpec } from "../src/drivers/types";
import { HostClientError } from "../src/host";
import type { Lease } from "../src/host/leases";
import {
  abortableSleep,
  type DemandClock,
  type DemandSource,
  type DemandState,
  type HostLink,
  leaseRequest,
  openLedger,
  type RunnerRelease,
  type SlotLedger,
  type SlotRunner,
  type Supervisor,
  startSupervisor,
} from "../src/supervisor";
import { fakeDriver } from "./helpers/fake-driver";
import { removeRoots, tempRoot } from "./helpers/host";

const POOL = "linux";
const WAIT_MS = 5_000;
const STEP_MS = 5;
const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const MINUTE_MS = 60_000;
const TIMING = { healthMs: 50, pollMs: 10, retryMs: 20, stopMs: 1_000, tickMs: 20, undestroyedRetryMs: 50 };
const CONFIG: PoolConfig = {
  ceiling: "none",
  demand: "scaleset",
  driver: "apple-container",
  guestOs: "linux",
  labels: ["self-hosted", "Linux", "ARM64", "acme-linux"],
  resources: { cpus: 2, diskGiB: 30, memoryMiB: 4096 },
  runnerGroup: "default",
  url: "https://github.com/acme",
};

const roots: string[] = [];
const supervisors: Supervisor[] = [];

afterEach(async () => {
  await Promise.all(supervisors.splice(0).map((supervisor) => supervisor.stop()));
  removeRoots(roots);
});

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(STEP_MS);
  }
}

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

function fakeHost(options: { unreachableFirst?: number } = {}) {
  const pending = new Map<string, { reject(error: Error): void; resolve(lease: Lease): void }>();
  const released: string[] = [];
  let unreachable = options.unreachableFirst ?? 0;
  const link: HostLink = {
    close: () => {
      for (const request of pending.values()) request.reject(new HostClientError("", "closed", "The link closed"));
      pending.clear();
    },
    connected: () => true,
    lease: (request) => {
      if (unreachable > 0) {
        unreachable--;
        return Promise.reject(new HostClientError("", "unreachable", "Cannot reach the host daemon"));
      }
      return new Promise((resolve, reject) => pending.set(request.slot, { reject, resolve }));
    },
    offer: async () => [],
    release: async (slot) => {
      released.push(slot);
      return { released: false, withdrawn: false };
    },
    status: () => Promise.reject(new HostClientError("", "unreachable", "This fake host has no status")),
  };
  const grant = (slot: string): void => {
    const request = pending.get(slot);
    if (!request) throw new Error(`No lease request waits for ${slot}`);
    pending.delete(slot);
    request.resolve({
      ...leaseRequest(POOL, CONFIG, slot),
      fleet: "acme",
      grantedAt: new Date().toISOString(),
      origin: "granted",
    });
  };
  return { grant, link, pending, released };
}

function fakeSource(desired: { count: number; release?: RunnerRelease; state?: DemandState }) {
  const mints: string[] = [];
  const releases: string[] = [];
  const source: DemandSource = {
    desired: () => desired.count,
    kind: "scaleset",
    mint: async (slot) => {
      mints.push(slot);
      return { jit: stdinSecret("not-a-real-configuration"), runner: { id: mints.length, name: slot } };
    },
    pool: POOL,
    release: async (runner) => {
      releases.push(runner.name);
      return desired.release ?? "removed";
    },
    start: async () => undefined,
    status: () => ({ demand: desired.count, kind: "scaleset", pool: POOL, state: desired.state ?? "listening" }),
    stop: async () => undefined,
  };
  return { mints, releases, source };
}

async function supervise(options: {
  clock?: DemandClock;
  driver: SlotDriver;
  host: HostLink;
  ledger: SlotLedger;
  logsDir?: string;
  runnerLeft?: (pool: string, runner: SlotRunner) => void;
  source: DemandSource;
}): Promise<Supervisor> {
  const supervisor = await startSupervisor({
    alert: () => undefined,
    clock: options.clock,
    drivers: { [POOL]: options.driver },
    fleet: "acme",
    host: options.host,
    ledger: options.ledger,
    log: () => undefined,
    logsDir: options.logsDir,
    pools: { [POOL]: CONFIG },
    runnerLeft: options.runnerLeft,
    sources: { [POOL]: options.source },
    spec,
    timing: TIMING,
  });
  supervisors.push(supervisor);
  return supervisor;
}

function home(): string {
  return join(tempRoot(roots, "hydra-serve-slots-"), "home");
}

describe("serve slots", () => {
  test("a slot withdrawn while its lease request waits withdraws it and returns a lease granted late", async () => {
    const ledger = openLedger(home());
    const host = fakeHost({ unreachableFirst: 1 });
    const desired = { count: 1 };
    const driver = fakeDriver();
    await supervise({ driver, host: host.link, ledger, source: fakeSource(desired).source });

    await until(() => ledger.slots()[0]?.phase === "waiting" && host.pending.size === 1, "a second lease request");
    const [slot] = ledger.slots();
    const name = slot?.name as string;
    desired.count = 0;
    await until(() => host.released.includes(name), "the waiting request to be withdrawn");

    host.grant(name);
    await until(() => ledger.get(name)?.phase === "withdrawn", "the slot to be withdrawn");
    await until(
      () => host.released.filter((released) => released === name).length === 2,
      "the late lease to be returned",
    );
    expect(driver.calls).toEqual([]);
  });

  test("a demand drop withdraws only as many slots as it has to", async () => {
    const ledger = openLedger(home());
    const host = fakeHost();
    const desired = { count: 3 };
    await supervise({ driver: fakeDriver(), host: host.link, ledger, source: fakeSource(desired).source });

    await until(() => host.pending.size === 3, "three lease requests");
    desired.count = 2;
    await until(() => host.released.length > 0, "one request to be withdrawn");
    await Bun.sleep(TIMING.tickMs * 5);

    expect(host.released).toHaveLength(1);
    expect(ledger.slots()).toHaveLength(3);
  });

  test("a slot whose guest state cannot be read is torn down by the online watchdog before any mint", async () => {
    const root = home();
    const name = "hydra-acme-linux-0stuck";
    const before = openLedger(root, { now: () => new Date(T0) });
    before.request({ driver: "apple-container", name, pool: POOL });
    before.record(name, { kind: "lease-granted", lease: new Date(T0).toISOString() });
    before.record(name, { kind: "prepare" });
    before.record(name, { kind: "ready" });
    const clock: DemandClock = { now: () => T0 + 3 * MINUTE_MS, sleep: abortableSleep };
    const driver: SlotDriver = {
      ...fakeDriver(),
      state: async () => {
        throw new Error("the container services do not answer");
      },
    };
    const ledger = openLedger(root);
    const host = fakeHost();
    const { mints, source } = fakeSource({ count: 0 });
    await supervise({ clock, driver, host: host.link, ledger, source });

    await until(() => ledger.get(name)?.phase === "verified", "the stuck slot to be destroyed");
    expect(ledger.get(name)?.teardown).toBe("not-online");
    expect(mints).toEqual([]);
    expect(host.released).toContain(name);
  });

  test("a start the host refuses for lack of room returns the lease without quarantining the slot", async () => {
    const root = home();
    const base = fakeDriver();
    const driver: SlotDriver = {
      ...base,
      start: async (slot) => {
        throw new BudgetUnavailableError("start", slot.name, "2 macOS VMs already run on this host");
      },
    };
    const ledger = openLedger(root);
    const host = fakeHost();
    const { mints, source } = fakeSource({ count: 1 });
    await supervise({ driver, host: host.link, ledger, source });

    await until(() => host.pending.size === 1, "the first lease request");
    const [name] = [...host.pending.keys()] as [string];
    host.grant(name);
    await until(() => ledger.get(name)?.phase === "verified", "the refused slot to end");
    expect(ledger.get(name)).toMatchObject({ phase: "verified", teardown: "budget-unavailable" });
    expect(ledger.get(name)?.fault).toBeUndefined();
    expect(host.released).toContain(name);
    expect(mints).toEqual([]);
  });

  test("a finished slot's runner log is copied without control characters, never through a link", async () => {
    const root = home();
    const logsDir = join(root, "slot-logs");
    const driver = fakeDriver();
    const before = openLedger(root);
    const names = ["hydra-acme-linux-0aaaaa", "hydra-acme-linux-0bbbbb"];
    for (const [index, name] of names.entries()) {
      before.request({ driver: "apple-container", name, pool: POOL });
      before.record(name, { kind: "lease-granted", lease: new Date().toISOString() });
      before.record(name, { kind: "prepare" });
      before.record(name, { kind: "ready" });
      before.record(name, { kind: "minted", runnerId: index + 1, runnerName: name });
      before.record(name, { code: 0, kind: "exited" });
      await driver.create(spec(POOL, name));
      driver.guests.get(name)?.logs.push("line one\u0007\nline two\n");
    }
    const outside = join(dirname(logsDir), "outside.txt");
    writeFileSync(outside, "untouched");
    mkdirSync(logsDir, { mode: 0o700 });
    symlinkSync(outside, join(logsDir, `${names[1]}.log`));
    const ledger = openLedger(root);
    await supervise({ driver, host: fakeHost().link, ledger, logsDir, source: fakeSource({ count: 0 }).source });

    await until(() => names.every((name) => ledger.get(name)?.phase === "verified"), "both slots to be destroyed");
    const copied = join(logsDir, `${names[0]}.log`);
    expect(readFileSync(copied, "utf8")).toBe("line one\nline two\n");
    expect(lstatSync(copied).mode & 0o777).toBe(0o600);
    expect(readFileSync(outside, "utf8")).toBe("untouched");
  });

  test("an idle runner is kept while the demand source does not yet know the demand", async () => {
    const root = home();
    const name = "hydra-acme-linux-0idle0";
    const driver = fakeDriver();
    const before = openLedger(root);
    before.request({ driver: "apple-container", name, pool: POOL });
    before.record(name, { kind: "lease-granted", lease: new Date().toISOString() });
    before.record(name, { kind: "prepare" });
    before.record(name, { kind: "ready" });
    before.record(name, { kind: "minted", runnerId: 1, runnerName: name });
    before.record(name, { kind: "online" });
    const handle = await driver.create(spec(POOL, name));
    await driver.start(handle);
    await driver.runJit(handle, stdinSecret("not-a-real-configuration"));
    const ledger = openLedger(root);
    const demand: { count: number; state: DemandState } = { count: 0, state: "connecting" };
    const { releases, source } = fakeSource(demand);
    await supervise({ driver, host: fakeHost().link, ledger, source });

    await Bun.sleep(TIMING.tickMs * 5);
    expect(releases).toEqual([]);
    expect(ledger.get(name)?.phase).toBe("online");

    demand.state = "listening";
    await until(() => ledger.get(name)?.phase === "verified", "the idle runner to be retired");
    expect(releases[0]).toBe(name);
    expect(ledger.get(name)?.teardown).toBe("drained");
  });

  test("slots whose guests did not survive a host restart are quarantined without degrading the pool", async () => {
    const root = home();
    const names = ["hydra-acme-linux-0lost1", "hydra-acme-linux-0lost2", "hydra-acme-linux-0lost3"];
    const before = openLedger(root);
    for (const [index, name] of names.entries()) {
      before.request({ driver: "apple-container", name, pool: POOL });
      before.record(name, { kind: "lease-granted", lease: new Date().toISOString() });
      before.record(name, { kind: "prepare" });
      before.record(name, { kind: "ready" });
      before.record(name, { kind: "minted", runnerId: index + 1, runnerName: name });
      before.record(name, { kind: "job-started" });
    }
    const ledger = openLedger(root);
    const host = fakeHost();
    const supervisor = await supervise({
      driver: fakeDriver(),
      host: host.link,
      ledger,
      source: fakeSource({ count: 0 }).source,
    });

    await until(() => names.every((name) => ledger.get(name)?.phase === "quarantined"), "the lost slots to end");
    expect(supervisor.status().pools.map((pool) => pool.health)).toEqual(["serving"]);
    await until(() => names.every((name) => host.released.includes(name)), "their leases to be returned");
  });

  test("reconcile can retire an online slot and degrade every pool", async () => {
    const ledger = openLedger(home());
    const host = fakeHost();
    const desired = { count: 1 };
    const supervisor = await supervise({
      driver: fakeDriver(),
      host: host.link,
      ledger,
      source: fakeSource(desired).source,
    });
    await until(() => host.pending.size === 1, "a lease request");
    const name = ledger.slots()[0]?.name as string;
    host.grant(name);
    await until(() => ledger.get(name)?.phase === "online", "the runner to come online");

    supervisor.retire(name);
    await until(() => ledger.get(name)?.phase === "verified", "the retired slot to be destroyed");
    supervisor.degrade("found guest hydra-acme-linux-zzz999, which Hydra did not create");

    expect(ledger.get(name)?.teardown).toBe("drained");
    expect(supervisor.status().pools).toEqual([
      expect.objectContaining({
        detail: "found guest hydra-acme-linux-zzz999, which Hydra did not create",
        health: "degraded",
        pool: POOL,
      }),
    ]);
  });

  test("a registration GitHub still reports busy after the destroy is handed to reconcile", async () => {
    const ledger = openLedger(home());
    const host = fakeHost();
    const desired: { count: number; release?: RunnerRelease } = { count: 1, release: "busy" };
    const driver = fakeDriver();
    const left: string[] = [];
    await supervise({
      driver,
      host: host.link,
      ledger,
      runnerLeft: (pool, runner) => left.push(`${pool} ${runner.name}`),
      source: fakeSource(desired).source,
    });
    await until(() => host.pending.size === 1, "a lease request");
    const name = ledger.slots()[0]?.name as string;
    host.grant(name);
    await until(() => ledger.get(name)?.phase === "online", "the runner to come online");
    desired.count = 0;

    driver.exit({ driver: "apple-container", name, pool: POOL }, 0);
    await until(() => ledger.get(name)?.phase === "verified", "the slot to end");

    expect(left).toEqual([`${POOL} ${name}`]);
  });
});
