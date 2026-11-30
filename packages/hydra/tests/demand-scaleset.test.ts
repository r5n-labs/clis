import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Alert } from "../src/alerts/types";
import { createGitHubClient } from "../src/github";
import { createScaleSetClient, type ScaleSetClient } from "../src/github/scaleset";
import {
  createScaleSetDemand,
  type DemandSource,
  missingSlots,
  openLedger,
  type ScaleSetDemandOptions,
  type SlotLedger,
} from "../src/supervisor";
import { type FakeScaleSetService, fakeScaleSetService, INSTALLATION_TOKEN, job } from "./helpers/fake-scaleset";

const LABELS = ["self-hosted", "Linux", "ARM64", "acme-linux"];
const POOL = "linux";
const OWNER = "acme-build1";
const WAIT_MS = 3_000;
const STEP_MS = 5;
const FAST_RETRY = { alertAfterMs: 60, retryMs: 5, slowRetryMs: 10 };

const fakes: FakeScaleSetService[] = [];
const sources: DemandSource[] = [];
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(sources.splice(0).map((source) => source.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

async function setup(options: Parameters<typeof fakeScaleSetService>[0] = {}) {
  const fake = fakeScaleSetService(options);
  fakes.push(fake);
  const client = createScaleSetClient({
    apiUrl: fake.url,
    github: createGitHubClient({ apiUrl: fake.url, auth: { token: async () => INSTALLATION_TOKEN } }),
    http: { maxRetries: 0, retryBaseMs: 1, retryMaxMs: 2 },
    url: "https://github.com/acme",
  });
  const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-build1", runnerGroupId: 1 });
  return { client, fake, scaleSetId: scaleSet.id };
}

function source(
  client: ScaleSetClient,
  scaleSetId: number,
  extra: Partial<ScaleSetDemandOptions> = {},
): { alerts: Alert[]; demand: DemandSource } {
  const alerts: Alert[] = [];
  const demand = createScaleSetDemand({
    alert: (alert) => alerts.push(alert),
    capacity: () => 4,
    client,
    labels: LABELS,
    ownerName: OWNER,
    pool: POOL,
    retry: FAST_RETRY,
    runnerGroupId: 1,
    scaleSetId,
    ...extra,
  });
  sources.push(demand);
  return { alerts, demand };
}

async function until(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(STEP_MS);
  }
}

function ledger(): SlotLedger {
  const root = mkdtempSync(join(tmpdir(), "hydra-demand-"));
  roots.push(root);
  return openLedger(root);
}

describe("scale set demand", () => {
  test("scales from zero to the assigned jobs, capped by the advertised capacity, and acquires available jobs", async () => {
    const { client, fake, scaleSetId } = await setup();
    const { demand } = source(client, scaleSetId, { capacity: () => 2 });
    await demand.start();
    expect(demand.desired()).toBe(0);

    const id = fake.enqueue(scaleSetId, [job("JobAvailable", 1), job("JobAvailable", 2), job("JobAvailable", 2)], {
      totalAssignedJobs: 3,
    });
    await until(() => fake.acks.includes(id), "the acknowledgement");

    expect(fake.acquireCalls).toEqual([[1, 2]]);
    expect(demand.status()).toMatchObject({ demand: 3, kind: "scaleset", pool: POOL, state: "listening" });
    expect(demand.desired()).toBe(2);
    expect(new Set(fake.capacities)).toEqual(new Set([2]));
  });

  test("holds at capacity 0: it still listens and advertises 0, and wants no slot", async () => {
    const { client, fake, scaleSetId } = await setup();
    const { demand } = source(client, scaleSetId, { capacity: () => 0 });
    await demand.start();
    const id = fake.enqueue(scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 3 });
    await until(() => fake.acks.includes(id), "the acknowledgement");

    expect(demand.desired()).toBe(0);
    expect(new Set(fake.capacities)).toEqual(new Set([0]));
  });

  test("a redelivered message mints nothing twice: demand is counted against the ledger's live slots", async () => {
    const { client, fake, scaleSetId } = await setup();
    const slots = ledger();
    let crashes = 1;
    let next = 0;
    const holder: { demand?: DemandSource } = {};
    const { demand } = source(client, scaleSetId, {
      async onDemand() {
        const current = holder.demand as DemandSource;
        for (let missing = missingSlots(current, slots.slots()); missing > 0; missing--) {
          const name = `linux-${(next++).toString(16).padStart(6, "0")}`;
          slots.request({ driver: "apple-container", name, pool: POOL });
          slots.record(name, { kind: "lease-granted", lease: `lease-${name}` });
          slots.record(name, { kind: "prepare" });
          slots.record(name, { kind: "ready" });
          const { runner } = await current.mint(name);
          slots.record(name, { kind: "minted", runnerId: runner.id, runnerName: runner.name });
        }
        if (slots.slots().length > 0 && crashes-- > 0) throw new Error("stopped before the acknowledgement");
      },
    });
    holder.demand = demand;
    await demand.start();

    const id = fake.enqueue(scaleSetId, [job("JobAssigned", 1), job("JobAssigned", 2)]);
    await until(() => fake.acks.includes(id), "the acknowledgement after the redelivery");

    const opened = fake.requests.filter((request) => request.method === "POST" && request.path.includes("/sessions"));
    expect(opened).toHaveLength(2);
    expect(fake.acks).toEqual([id]);
    expect(fake.runners.size).toBe(2);
    expect(slots.slots().map((slot) => slot.runner?.name)).toEqual(["linux-000000", "linux-000001"]);
    expect(missingSlots(demand, slots.slots())).toBe(0);
  });

  test("a mint repeated after a crash removes this scale set's leftover runner and mints again", async () => {
    const { client, fake, scaleSetId } = await setup();
    const { demand } = source(client, scaleSetId);

    const first = await demand.mint("linux-a1b2c3");
    const second = await demand.mint("linux-a1b2c3");

    expect(second.runner.id).not.toBe(first.runner.id);
    expect([...fake.runners.keys()]).toEqual([second.runner.id]);
    const config = fake.runners.get(second.runner.id)?.jitConfig as string;
    expect(second.jit.line()).toBe(`${config}\n`);
    expect(JSON.stringify(second)).not.toContain(config);
    expect(String(second.jit)).not.toContain(config);
  });

  test("refuses to remove a same-named runner of another scale set", async () => {
    const { client, fake, scaleSetId } = await setup();
    const { scaleSet: other } = await client.ensureScaleSet({
      labels: ["other"],
      name: "acme-other",
      runnerGroupId: 1,
    });
    const foreign = await client.generateJitConfig(other.id, { name: "linux-d4e5f6" });
    const { demand } = source(client, scaleSetId);

    await expect(demand.mint("linux-d4e5f6")).rejects.toMatchObject({ _tag: "DemandError", problem: "runner-exists" });
    expect(fake.runners.has(foreign.runner.id)).toBe(true);
  });

  test("refuses to remove a same-named runner of this scale set that is running a job", async () => {
    const { client, fake, scaleSetId } = await setup();
    const leftover = await client.generateJitConfig(scaleSetId, { name: "linux-0f0e0d" });
    const runner = fake.runners.get(leftover.runner.id);
    if (!runner) throw new Error("the fake recorded no runner");
    runner.busy = true;
    const { demand } = source(client, scaleSetId);

    await expect(demand.mint("linux-0f0e0d")).rejects.toMatchObject({ problem: "runner-exists" });
    expect([...fake.runners.keys()]).toEqual([leftover.runner.id]);
  });

  test("wants no slot once its session is lost, until a new session brings fresh statistics", async () => {
    let failing = false;
    const { client, fake, scaleSetId } = await setup({
      holdMs: 20,
      route: (request, url) =>
        failing && request.method === "GET" && url.pathname.startsWith("/queue/")
          ? Response.json({ message: "gone" }, { status: 404 })
          : undefined,
    });
    const { demand } = source(client, scaleSetId, { retry: { ...FAST_RETRY, retryMs: 60_000 } });
    await demand.start();
    const id = fake.enqueue(scaleSetId, [job("JobAssigned", 1)], { totalAssignedJobs: 3 });
    await until(() => fake.acks.includes(id), "the acknowledgement");
    expect(demand.desired()).toBe(3);

    failing = true;
    await until(() => demand.status().state === "retrying", "the lost session");

    expect(demand.desired()).toBe(0);
    expect(demand.status().demand).toBe(0);
  });

  test("backs off while another session holds the scale set, alerts once, and connects when it ends", async () => {
    const { client, fake, scaleSetId } = await setup();
    const old = await client.openSession(scaleSetId, "acme-old");
    const { alerts, demand } = source(client, scaleSetId);
    await demand.start();

    await until(() => alerts.length > 0, "the conflict alert");
    expect(demand.status().state).toBe("conflict");
    await Bun.sleep(FAST_RETRY.alertAfterMs);
    expect(alerts).toEqual([expect.objectContaining({ pool: POOL, reason: "session-conflict" })]);

    await old.close();
    await until(() => demand.status().state === "listening", "the new session");
    expect([...fake.sessions.values()].map((session) => session.ownerName)).toEqual([OWNER]);
  });

  test("an unknown message type stops the loop unacknowledged, degrades the pool and alerts", async () => {
    const unknown = Response.json({
      body: "",
      messageId: 7,
      messageType: "RunnerScaleSetSomethingNew",
      statistics: { totalAssignedJobs: 1 },
    });
    const { client, fake, scaleSetId } = await setup({
      route: (request, url) => (url.pathname.startsWith("/queue/") && request.method === "GET" ? unknown : undefined),
    });
    const { alerts, demand } = source(client, scaleSetId);
    await demand.start();

    await until(() => demand.status().state === "degraded", "the degraded pool");
    expect(alerts.map((alert) => alert.reason)).toEqual(["unknown-message"]);
    expect(fake.acks).toEqual([]);
    await until(() => fake.sessions.size === 0, "the closed session");
  });

  test("stop closes the session and keeps the scale set", async () => {
    const { client, fake, scaleSetId } = await setup();
    const { demand } = source(client, scaleSetId);
    await demand.start();
    await until(() => fake.sessions.size === 1, "the session");

    await demand.stop();

    expect(fake.sessions.size).toBe(0);
    expect(fake.scaleSets.has(scaleSetId)).toBe(true);
    expect(demand.status().state).toBe("stopped");
  });

  test("refuses to start on a scale set that is gone, carries other labels or sits in another runner group, and never creates one", async () => {
    const { client, fake, scaleSetId } = await setup();
    const gone = source(client, scaleSetId + 1).demand;
    await expect(gone.start()).rejects.toMatchObject({ problem: "scale-set-missing" });

    const relabelled = source(client, scaleSetId, { labels: ["self-hosted", "acme-linux"] }).demand;
    await expect(relabelled.start()).rejects.toMatchObject({ problem: "labels-changed" });

    const moved = source(client, scaleSetId, { runnerGroupId: 2 }).demand;
    await expect(moved.start()).rejects.toMatchObject({ problem: "runner-group-changed" });
    expect(fake.scaleSets.size).toBe(1);
    expect(fake.sessions.size).toBe(0);
  });
});
