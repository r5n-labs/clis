import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Alert } from "../src/alerts/types";
import type { PoolConfig } from "../src/config/pools";
import type { SlotSpec } from "../src/drivers/types";
import { createGitHubClient } from "../src/github";
import { createScaleSetClient, type ScaleSetClient } from "../src/github/scaleset";
import { connectHost } from "../src/host";
import {
  createHostLink,
  createHostOffers,
  createScaleSetDemand,
  type DemandSource,
  ledgerPath,
  OFFER_INTERVAL_MS,
  openLedger,
  type SlotLedger,
  type Supervisor,
  slotRequests,
  startSupervisor,
} from "../src/supervisor";
import { type FakeDriver, fakeDriver } from "./helpers/fake-driver";
import { type FakeScaleSetService, fakeScaleSetService, INSTALLATION_TOKEN, job } from "./helpers/fake-scaleset";
import { budgetFor, type HostFixture, type Json, removeRoots, startFixture, tempRoot } from "./helpers/host";

const LABELS = ["self-hosted", "Linux", "ARM64", "acme-linux"];
const POOL = "linux";
const IMAGE = `localhost/hydra/runner-linux@sha256:${"a".repeat(64)}`;
const WAIT_MS = 5_000;
const STEP_MS = 5;
const TIMING = { healthMs: 50, pollMs: 10, retryMs: 20, stopMs: 1_000, tickMs: 20, undestroyedRetryMs: 50 };
const CONFIG: PoolConfig = {
  ceiling: "none",
  demand: "scaleset",
  driver: "apple-container",
  guestOs: "linux",
  labels: LABELS,
  resources: { cpus: 2, diskGiB: 30, memoryMiB: 4096 },
  runnerGroup: "default",
  url: "https://github.com/acme",
};

type Fleet = { alerts: Alert[]; lines: string[]; source: DemandSource; supervisor: Supervisor };

const roots: string[] = [];
const fixtures: HostFixture[] = [];
const fakes: FakeScaleSetService[] = [];
const fleets: Fleet[] = [];

afterEach(async () => {
  await Promise.all(fleets.splice(0).map((fleet) => fleet.supervisor.stop()));
  await Promise.all(fixtures.splice(0).map((fixture) => fixture.daemon.stop()));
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

function spec(pool: string, name: string): SlotSpec {
  return {
    ...CONFIG.resources,
    docker: false,
    foreignArch: false,
    guestOs: "linux",
    image: IMAGE,
    name,
    pool,
    secretBearing: false,
  };
}

async function world(budget: Json = {}) {
  const root = tempRoot(roots, "hydra-serve-");
  const host = await startFixture(budgetFor(root, budget));
  fixtures.push(host);
  const fake = fakeScaleSetService();
  fakes.push(fake);
  const client = createScaleSetClient({
    apiUrl: fake.url,
    github: createGitHubClient({ apiUrl: fake.url, auth: { token: async () => INSTALLATION_TOKEN } }),
    http: { maxRetries: 0, retryBaseMs: 1, retryMaxMs: 2 },
    url: "https://github.com/acme",
  });
  const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-build1", runnerGroupId: 1 });
  return { client, driver: fakeDriver(), fake, home: join(root, "home"), host, scaleSetId: scaleSet.id };
}

type World = Awaited<ReturnType<typeof world>>;

async function serve(scene: World, ledger: SlotLedger, offerIntervalMs = TIMING.tickMs): Promise<Fleet> {
  const alerts: Alert[] = [];
  const lines: string[] = [];
  const pools = { [POOL]: CONFIG };
  const holder: { supervisor?: Supervisor } = {};
  const link = createHostLink({
    connect: () => connectHost(scene.host.daemon.socketPath("acme")),
    reported: (reply) => holder.supervisor?.reported(reply),
    slots: () => slotRequests(ledger, pools),
  });
  const offers = createHostOffers({
    assigned: () => source.status().demand,
    intervalMs: offerIntervalMs,
    offer: (list) => link.offer(list),
    pools,
    slots: () => ledger.slots(),
  });
  const source = createScaleSetDemand({
    alert: (alert) => alerts.push(alert),
    capacity: () => offers.capacity(POOL),
    client: scene.client as ScaleSetClient,
    labels: LABELS,
    onDemand: async () => holder.supervisor?.tick(),
    ownerName: "acme-linux-build1",
    pool: POOL,
    runnerGroupId: 1,
    scaleSetId: scene.scaleSetId,
  });
  const supervisor = await startSupervisor({
    alert: (alert) => alerts.push(alert),
    drivers: { [POOL]: scene.driver },
    fleet: "acme",
    host: link,
    ledger,
    log: (line) => lines.push(line),
    offers,
    pools,
    sources: { [POOL]: source },
    spec,
    timing: TIMING,
  });
  holder.supervisor = supervisor;
  const fleet = { alerts, lines, source, supervisor };
  fleets.push(fleet);
  return fleet;
}

function only(ledger: SlotLedger) {
  const [slot, ...rest] = ledger.slots();
  expect(rest).toEqual([]);
  if (!slot) throw new Error("The ledger holds no slot");
  return slot;
}

function busy(driver: FakeDriver, name: string): void {
  const guest = driver.guests.get(name);
  if (guest) guest.state = { busy: true, kind: "runner-alive" };
}

async function complete(scene: World, fleet: Fleet): Promise<void> {
  scene.fake.enqueue(scene.scaleSetId, [job("JobCompleted", 1)], { totalAssignedJobs: 0 });
  await until(() => fleet.source.status().demand === 0, "the completed job to leave the demand");
}

async function stopFleet(fleet: Fleet): Promise<void> {
  fleets.splice(fleets.indexOf(fleet), 1);
  await fleet.supervisor.stop();
}

describe("hydra serve", () => {
  test("a job assigned to the scale set gets one fresh guest, which is destroyed after the job", async () => {
    const scene = await world();
    const ledger = openLedger(scene.home);
    const fleet = await serve(scene, ledger);

    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => ledger.slots()[0]?.phase === "online", "the runner to come online");
    const slot = only(ledger);
    expect(slot.name).toMatch(/^hydra-acme-linux-[a-z0-9]{6}$/);
    expect(scene.host.daemon.leases().map((lease) => lease.slot)).toEqual([slot.name]);
    const runner = [...scene.fake.runners.values()][0];
    expect(runner?.name).toBe(slot.name);
    expect(slot.runner).toEqual({ id: runner?.id as number, name: slot.name });
    expect(scene.driver.guests.get(slot.name)?.jit?.contains(runner?.jitConfig as string)).toBe(true);

    busy(scene.driver, slot.name);
    await until(() => ledger.get(slot.name)?.phase === "busy", "the job to start");
    await complete(scene, fleet);
    scene.driver.exit(slot, 0);
    await until(() => ledger.get(slot.name)?.phase === "verified", "the guest to be verified gone");
    await until(() => scene.host.daemon.leases().length === 0, "the lease to be returned");

    expect(ledger.get(slot.name)).toMatchObject({ exitCode: 0, teardown: "job-done" });
    expect(scene.driver.calls).toEqual([
      `create ${slot.name}`,
      `start ${slot.name}`,
      `runJit ${slot.name}`,
      `destroy ${slot.name}`,
    ]);
    expect(scene.fake.runners.size).toBe(0);
    expect(readFileSync(ledgerPath(scene.home), "utf8")).not.toContain(runner?.jitConfig as string);
  });

  test("jobs beyond the host's headroom stay queued at GitHub: a granted lease advertises what the host then offers", async () => {
    const scene = await world({ memoryMiB: 8192 });
    const ledger = openLedger(scene.home);
    const fleet = await serve(scene, ledger, OFFER_INTERVAL_MS);
    await until(() => scene.fake.capacities.includes(1), "the host's first offer");

    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 5 });
    await until(
      () => ledger.slots().filter((slot) => slot.phase === "online").length === 2,
      "two runners to come online",
    );
    const second = scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 2)], { totalAssignedJobs: 5 });
    await until(() => scene.fake.acks.includes(second), "the second acknowledgement");
    const polls = scene.fake.capacities.length;
    await until(() => scene.fake.capacities.length > polls, "the next poll");

    expect([...new Set(scene.fake.capacities)].filter((capacity) => capacity > 0)).toEqual([1, 2]);
    expect(scene.fake.capacities.at(-1)).toBe(2);
    expect(fleet.source.desired()).toBe(2);
    expect(ledger.slots()).toHaveLength(2);
    expect(scene.host.daemon.leases().map((lease) => lease.slot)).toEqual(ledger.slots().map((slot) => slot.name));
    expect(scene.fake.runners.size).toBe(2);
  });

  test("a message delivered again mints nothing twice", async () => {
    const scene = await world();
    const ledger = openLedger(scene.home);
    await serve(scene, ledger);

    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => ledger.slots()[0]?.phase === "online", "the runner to come online");
    const again = scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => scene.fake.acks.includes(again), "the repeated message to be handled");
    await Bun.sleep(TIMING.tickMs * 5);

    expect(ledger.slots()).toHaveLength(1);
    expect(scene.fake.runners.size).toBe(1);
    expect(scene.driver.calls.filter((call) => call.startsWith("create"))).toHaveLength(1);
  });

  test("an idle runner whose job went elsewhere is removed before its guest is destroyed", async () => {
    const scene = await world();
    const ledger = openLedger(scene.home);
    await serve(scene, ledger);

    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => ledger.slots()[0]?.phase === "online", "the runner to come online");
    scene.fake.enqueue(scene.scaleSetId, [job("JobCompleted", 1)], { totalAssignedJobs: 0 });
    const slot = only(ledger);
    await until(() => ledger.get(slot.name)?.phase === "verified", "the idle slot to be destroyed");

    expect(ledger.get(slot.name)?.teardown).toBe("drained");
    expect(scene.fake.runners.size).toBe(0);
    await until(() => scene.host.daemon.leases().length === 0, "the lease to be returned");
  });

  test("a restart adopts the live slot instead of starting another guest", async () => {
    const scene = await world();
    const first = await serve(scene, openLedger(scene.home));
    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => scene.driver.guests.size === 1 && scene.fake.runners.size === 1, "the first guest");
    await until(() => openLedger(scene.home).slots()[0]?.phase === "online", "the runner to come online");
    await stopFleet(first);
    const [name] = [...scene.driver.guests.keys()];
    busy(scene.driver, name as string);

    const ledger = openLedger(scene.home);
    const second = await serve(scene, ledger);
    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => ledger.get(name as string)?.phase === "busy", "the adopted slot to run its job");
    await complete(scene, second);
    scene.driver.exit({ driver: "apple-container", name: name as string, pool: POOL }, 0);
    await until(() => ledger.get(name as string)?.phase === "verified", "the adopted guest to be destroyed");

    expect(scene.driver.calls.filter((call) => call.startsWith("create"))).toHaveLength(1);
    expect(ledger.slots()).toHaveLength(1);
  });

  test("a crash between minting and recording the runner is recovered by its name", async () => {
    const scene = await world();
    const name = "hydra-acme-linux-0crash";
    const before = openLedger(scene.home);
    before.request({ driver: "apple-container", name, pool: POOL });
    before.record(name, { kind: "lease-granted", lease: "before-the-crash" });
    before.record(name, { kind: "prepare" });
    before.record(name, { kind: "ready" });
    const handle = await scene.driver.create(spec(POOL, name));
    await scene.driver.start(handle);
    const orphan = await scene.client.generateJitConfig(scene.scaleSetId, { name });

    const ledger = openLedger(scene.home);
    await serve(scene, ledger);
    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => ledger.get(name)?.phase === "online", "the recovered runner to come online");

    const runners = [...scene.fake.runners.values()];
    expect(runners.map((runner) => runner.name)).toEqual([name]);
    expect(runners[0]?.id).not.toBe(orphan.runner.id);
    expect(ledger.get(name)?.runner?.id).toBe(runners[0]?.id as number);
    expect(scene.host.daemon.leases().map((lease) => [lease.slot, lease.origin])).toEqual([[name, "adopted"]]);
    expect(ledger.slots()).toHaveLength(1);
  });

  test("a guest that cannot be destroyed is quarantined, keeps its lease and alerts", async () => {
    const scene = await world();
    const ledger = openLedger(scene.home);
    const fleet = await serve(scene, ledger);

    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => ledger.slots()[0]?.phase === "online", "the runner to come online");
    const slot = only(ledger);
    scene.driver.leaveBehind(slot, "storage");
    busy(scene.driver, slot.name);
    await until(() => ledger.get(slot.name)?.phase === "busy", "the job to start");
    await complete(scene, fleet);
    scene.driver.exit(slot, 0);
    await until(() => ledger.get(slot.name)?.phase === "quarantined", "the quarantine");

    expect(ledger.get(slot.name)).toMatchObject({ undestroyed: true });
    expect(fleet.alerts.map((alert) => alert.reason)).toContain("slot-undestroyed");
    expect(scene.host.daemon.leases().map((lease) => lease.slot)).toEqual([slot.name]);
  });

  test("a pool whose host daemon is down starts nothing and wants no slots", async () => {
    const scene = await world();
    await scene.host.daemon.stop();
    fixtures.splice(0);
    const ledger = openLedger(scene.home);
    const fleet = await serve(scene, ledger);

    scene.fake.enqueue(scene.scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 1 });
    await until(() => scene.fake.acks.length > 0, "the message to be handled");
    await Bun.sleep(TIMING.tickMs * 5);

    expect(fleet.source.desired()).toBe(0);
    expect(ledger.slots()).toEqual([]);
    expect(scene.driver.calls).toEqual([]);
    expect(fleet.supervisor.status().host).toBe("disconnected");
  });
});
