import { afterEach, describe, expect, test } from "bun:test";
import type { Alert } from "../src/alerts/types";
import type { NetworkPoolStatus } from "../src/drivers/apple-container";
import type { SlotDriver } from "../src/drivers/types";
import { createGitHubClient } from "../src/github";
import { createScaleSetClient, type ScaleSetClient } from "../src/github/scaleset";
import type { ScaleSetRecord } from "../src/pools/scale-sets";
import { parseGitHubUrl } from "../src/providers/github-url";
import {
  createReconciler,
  type DemandClock,
  openLedger,
  type PoolRegistrations,
  type ReconcileOptions,
  restRegistrations,
  type SlotLedger,
  scaleSetRegistrations,
} from "../src/supervisor";
import { fakeDriver } from "./helpers/fake-driver";
import {
  type FakeRunner,
  type FakeScaleSetService,
  fakeScaleSetService,
  INSTALLATION_TOKEN,
} from "./helpers/fake-scaleset";
import { removeRoots, tempRoot } from "./helpers/host";

const FLEET = "acme";
const POOL = "linux";
const LABELS = ["self-hosted", "Linux", "ARM64", "acme-linux"];
const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const MINUTE_MS = 60_000;
const URL_OF_ORG = "https://github.com/acme";
const RUNNERS_PATH = "/orgs/acme/actions/runners";
const RUNNER_PATH = /^\/orgs\/acme\/actions\/runners\/(\d+)$/;

const roots: string[] = [];
const fakes: FakeScaleSetService[] = [];

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  removeRoots(roots);
});

type Harness = {
  alerts: Alert[];
  clock: { now: number };
  client: ScaleSetClient;
  degraded: string[];
  fake: FakeScaleSetService;
  ledger: SlotLedger;
  lines: string[];
  record: ScaleSetRecord;
  retired: string[];
  options: ReconcileOptions;
};

function restRunners(runners: Map<number, FakeRunner>, request: Request, url: URL): Response | undefined {
  const shown = (runner: FakeRunner) => ({ busy: runner.busy, id: runner.id, name: runner.name, status: "offline" });
  if (url.pathname === RUNNERS_PATH && request.method === "GET") {
    const listed = [...runners.values()].map(shown);
    return Response.json({ runners: listed, total_count: listed.length });
  }
  const id = RUNNER_PATH.exec(url.pathname)?.[1];
  if (!id) return undefined;
  const runner = runners.get(Number(id));
  if (!runner) return Response.json({ message: "Not Found" }, { status: 404 });
  if (request.method === "GET") return Response.json(shown(runner));
  if (request.method !== "DELETE") return undefined;
  if (runner.busy) return Response.json({ message: "Runner is still running a job" }, { status: 422 });
  runners.delete(runner.id);
  return new Response(null, { status: 204 });
}

async function harness(overrides: Partial<ReconcileOptions> = {}): Promise<Harness> {
  const listing: { fake?: FakeScaleSetService } = {};
  const fake = fakeScaleSetService({
    route: (request, url) => (listing.fake ? restRunners(listing.fake.runners, request, url) : undefined),
  });
  listing.fake = fake;
  fakes.push(fake);
  const github = createGitHubClient({ apiUrl: fake.url, auth: { token: async () => INSTALLATION_TOKEN } });
  const client = createScaleSetClient({
    apiUrl: fake.url,
    github,
    http: { maxRetries: 0, retryBaseMs: 1, retryMaxMs: 2 },
    url: URL_OF_ORG,
  });
  const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-build1", runnerGroupId: 1 });
  const record: ScaleSetRecord = { id: scaleSet.id, labels: LABELS, name: scaleSet.name, runnerGroupId: 1 };
  const root = tempRoot(roots, "hydra-reconcile-");
  const ledger = openLedger(root);
  const clock = { now: T0 };
  const manual: DemandClock = { now: () => clock.now, sleep: async () => undefined };
  const alerts: Alert[] = [];
  const degraded: string[] = [];
  const lines: string[] = [];
  const retired: string[] = [];
  const options: ReconcileOptions = {
    alert: (alert) => alerts.push(alert),
    clock: manual,
    degrade: (detail) => degraded.push(detail),
    drivers: { [POOL]: fakeDriver() },
    fleet: FLEET,
    github,
    ledger,
    log: (line) => lines.push(line),
    records: () => ({ [POOL]: record }),
    registrations: { [POOL]: scaleSetRegistrations(client, record, parseGitHubUrl(URL_OF_ORG)) },
    retire: (slot) => retired.push(slot),
    ...overrides,
  };
  return { alerts, client, clock, degraded, fake, ledger, lines, options, record, retired };
}

async function onlineSlot(setup: Harness, name: string): Promise<number> {
  const { ledger } = setup;
  const { runner } = await setup.client.generateJitConfig(setup.record.id, { name });
  ledger.request({ driver: "apple-container", name, pool: POOL });
  ledger.record(name, { kind: "lease-granted", lease: "2026-01-01T00:00:00.000Z" });
  ledger.record(name, { kind: "prepare" });
  ledger.record(name, { kind: "ready" });
  ledger.record(name, { kind: "minted", runnerId: runner.id, runnerName: runner.name });
  ledger.record(name, { kind: "online" });
  return runner.id;
}

async function endedSlot(setup: Harness, name: string): Promise<number> {
  const id = await onlineSlot(setup, name);
  setup.ledger.record(name, { kind: "drain" });
  setup.ledger.record(name, { kind: "verified" });
  return id;
}

describe("reconcile of scale-set pools", () => {
  test("removes the registration an ended slot left behind and leaves a live slot's runner", async () => {
    const setup = await harness();
    const ended = await endedSlot(setup, "hydra-acme-linux-aaa111");
    const live = await onlineSlot(setup, "hydra-acme-linux-bbb222");
    const reconciler = createReconciler(setup.options);

    const round = await reconciler.round();

    expect(round.removed).toEqual(["hydra-acme-linux-aaa111"]);
    expect(setup.fake.runners.has(ended)).toBe(false);
    expect(setup.fake.runners.has(live)).toBe(true);
    expect(round.failures).toEqual([]);
  });

  test("retries a busy registration and alerts once when it stays refused", async () => {
    const setup = await harness();
    const id = await endedSlot(setup, "hydra-acme-linux-ccc333");
    const runner = setup.fake.runners.get(id);
    if (!runner) throw new Error("the fake lost the runner");
    runner.busy = true;
    const reconciler = createReconciler(setup.options);

    expect((await reconciler.round()).removed).toEqual([]);
    await reconciler.retry();
    setup.clock.now += 16 * MINUTE_MS;
    await reconciler.retry();
    await reconciler.retry();
    expect(setup.alerts.map((alert) => alert.reason)).toEqual(["registration-refused"]);

    runner.busy = false;
    await reconciler.retry();
    expect(setup.fake.runners.has(id)).toBe(false);
  });

  test("retries a registration the slot steps handed over until the service answers", async () => {
    const setup = await harness();
    const { runner } = await setup.client.generateJitConfig(setup.record.id, { name: "hydra-acme-linux-ddd444" });
    const working = setup.options.registrations[POOL];
    if (!working) throw new Error("the harness has no registrations");
    let outages = 2;
    const remove: PoolRegistrations["remove"] = async (target) => {
      if (outages-- > 0) throw new Error("the service did not answer");
      return working.remove(target);
    };
    const reconciler = createReconciler({ ...setup.options, registrations: { [POOL]: { ...working, remove } } });

    reconciler.left(POOL, { id: runner.id, name: runner.name });
    for (let attempt = 0; attempt < 3; attempt++) await reconciler.retry();

    expect(setup.fake.runners.has(runner.id)).toBe(false);
    expect(setup.lines.filter((line) => line.includes("the service did not answer"))).toHaveLength(1);
  });

  test("removes an unheld registration in its own scale set only on its second sighting", async () => {
    const setup = await harness();
    const own = await setup.client.generateJitConfig(setup.record.id, { name: "hydra-acme-linux-eee555" });
    const other = await setup.client.createScaleSet({ labels: LABELS, name: "acme-linux-build2", runnerGroupId: 1 });
    const elsewhere = await setup.client.generateJitConfig(other.id, { name: "hydra-acme-linux-fff666" });
    const foreign = await setup.client.generateJitConfig(setup.record.id, { name: "builder-1" });
    const reconciler = createReconciler(setup.options);

    expect((await reconciler.round()).removed).toEqual([]);
    expect((await reconciler.round()).removed).toEqual(["hydra-acme-linux-eee555"]);
    await reconciler.round();

    expect(setup.fake.runners.has(own.runner.id)).toBe(false);
    expect(setup.fake.runners.has(elsewhere.runner.id)).toBe(true);
    expect(setup.fake.runners.has(foreign.runner.id)).toBe(true);
    expect(setup.alerts).toEqual([]);
  });

  test("retires an online slot only after two lookups at least 3 minutes apart find its runner gone", async () => {
    const setup = await harness();
    const id = await onlineSlot(setup, "hydra-acme-linux-ggg777");
    setup.fake.runners.delete(id);
    const reconciler = createReconciler(setup.options);

    await reconciler.round();
    setup.clock.now += MINUTE_MS;
    await reconciler.round();
    expect(setup.retired).toEqual([]);
    setup.clock.now += 3 * MINUTE_MS;
    expect((await reconciler.round()).retired).toEqual(["hydra-acme-linux-ggg777"]);
    expect(setup.retired).toEqual(["hydra-acme-linux-ggg777"]);
  });

  test("keeps an online slot while GitHub cannot be asked about its runner", async () => {
    const setup = await harness();
    const id = await onlineSlot(setup, "hydra-acme-linux-hhh888");
    setup.fake.runners.delete(id);
    const working = setup.options.registrations[POOL];
    if (!working) throw new Error("the harness has no registrations");
    const locate = async (): Promise<never> => {
      throw new Error("the service did not answer");
    };
    const reconciler = createReconciler({
      ...setup.options,
      registrations: { [POOL]: { ...working, locate } },
      timing: { goneGapMs: 0 },
    });

    for (let round = 0; round < 3; round++) await reconciler.round();

    expect(setup.retired).toEqual([]);
    expect(setup.alerts.map((alert) => alert.reason)).toEqual(["reconcile-failed"]);
  });

  test("reports a guest, network and scale set it did not create on their second sighting", async () => {
    const driver = fakeDriver();
    const status: NetworkPoolStatus = {
      findings: [],
      free: [],
      inUse: [],
      missing: [],
      unplanned: ["hydra-acme-net-99"],
    };
    const setup = await harness({ drivers: { [POOL]: driver }, networks: [{ status: async () => status }] });
    await driver.create({
      cpus: 2,
      diskGiB: 30,
      docker: false,
      foreignArch: false,
      guestOs: "linux",
      image: "",
      memoryMiB: 4096,
      name: "hydra-acme-linux-iii999",
      pool: POOL,
      secretBearing: false,
    });
    await setup.client.createScaleSet({ labels: LABELS, name: "acme-linux2-build1", runnerGroupId: 1 });
    await setup.client.createScaleSet({ labels: LABELS, name: "acme-linux-build9", runnerGroupId: 1 });
    const reconciler = createReconciler(setup.options);

    expect((await reconciler.round()).foreign).toEqual([]);
    const second = await reconciler.round();
    await reconciler.round();

    expect(second.foreign).toHaveLength(3);
    expect(setup.alerts.map((alert) => alert.reason).sort()).toEqual([
      "foreign-guest",
      "foreign-network",
      "foreign-scale-set",
    ]);
    expect(setup.degraded).toEqual([
      expect.stringContaining("scale set acme-linux2-build1"),
      expect.stringContaining("guest hydra-acme-linux-iii999"),
      expect.stringContaining("network hydra-acme-net-99"),
    ]);
    expect(driver.guests.has("hydra-acme-linux-iii999")).toBe(true);
  });

  test("does not report the guest of a slot the ledger holds", async () => {
    const driver = fakeDriver();
    const setup = await harness({ drivers: { [POOL]: driver } });
    await onlineSlot(setup, "hydra-acme-linux-jjj000");
    await driver.create({
      cpus: 2,
      diskGiB: 30,
      docker: false,
      foreignArch: false,
      guestOs: "linux",
      image: "",
      memoryMiB: 4096,
      name: "hydra-acme-linux-jjj000",
      pool: POOL,
      secretBearing: false,
    });
    const reconciler = createReconciler(setup.options);

    await reconciler.round();
    await reconciler.round();

    expect(setup.alerts).toEqual([]);
    expect(setup.degraded).toEqual([]);
  });

  test("alerts once after three rounds in a row fail", async () => {
    const setup = await harness();
    const failing: SlotDriver = {
      ...fakeDriver(),
      list: async () => {
        throw new Error("container list did not answer");
      },
    };
    const reconciler = createReconciler({ ...setup.options, drivers: { [POOL]: failing } });

    for (let round = 0; round < 4; round++) await reconciler.round();

    expect(setup.alerts).toEqual([
      { detail: expect.stringContaining("container list did not answer"), reason: "reconcile-failed" },
    ]);
    expect(setup.lines.some((line) => line.includes("reconcile could not list the apple-container guests"))).toBe(true);
  });
});

describe("reconcile of poll pools", () => {
  test("removes ended slots' registrations through the REST API and notes every other name once", async () => {
    const setup = await harness();
    const reconciler = createReconciler({
      ...setup.options,
      records: () => ({}),
      registrations: { [POOL]: restRegistrations(setup.options.github, parseGitHubUrl(URL_OF_ORG)) },
    });
    await endedSlot(setup, "hydra-acme-linux-kkk111");
    const busy = await endedSlot(setup, "hydra-acme-linux-lll222");
    const runner = setup.fake.runners.get(busy);
    if (!runner) throw new Error("the fake lost the runner");
    runner.busy = true;
    const unheld = await setup.client.generateJitConfig(setup.record.id, { name: "hydra-acme-linux-mmm333" });
    const foreign = await setup.client.generateJitConfig(setup.record.id, { name: "builder-2" });

    expect((await reconciler.round()).removed).toEqual(["hydra-acme-linux-kkk111"]);
    await reconciler.round();
    runner.busy = false;
    await reconciler.retry();

    expect([...setup.fake.runners.keys()].sort()).toEqual([unheld.runner.id, foreign.runner.id].sort());
    expect(setup.lines.filter((line) => line.includes("hydra-acme-linux-mmm333"))).toHaveLength(1);
    expect(setup.lines.filter((line) => line.includes("builder-2"))).toHaveLength(1);
    expect(setup.alerts).toEqual([]);
  });
});
