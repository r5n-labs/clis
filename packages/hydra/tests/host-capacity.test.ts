import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Alert } from "../src/alerts/types";
import type { PoolConfig } from "../src/config/pools";
import { createGitHubClient } from "../src/github";
import { createScaleSetClient } from "../src/github/scaleset";
import type { OfferRequest, PoolOffer } from "../src/host/offers";
import {
  createHostOffers,
  createScaleSetDemand,
  type DemandClock,
  type DemandSource,
  type HostOffers,
  HostOffersError,
  type HostOffersOptions,
  missingSlots,
  openLedger,
  type SlotLedger,
} from "../src/supervisor";
import { type FakeScaleSetService, fakeScaleSetService, INSTALLATION_TOKEN, job } from "./helpers/fake-scaleset";
import { budgetFor, CALM, type HostFixture, linuxRequest, removeRoots, startFixture, tempRoot } from "./helpers/host";

const LABELS = ["self-hosted", "Linux", "ARM64", "acme-linux"];
const MINUTE_MS = 60_000;
const SECOND_MS = 1000;
const WAIT_MS = 3_000;
const STEP_MS = 5;
const roots: string[] = [];
const trackers: HostOffers[] = [];
const sources: DemandSource[] = [];
const fakes: FakeScaleSetService[] = [];
const fixtures: HostFixture[] = [];

afterEach(async () => {
  await Promise.all(sources.splice(0).map((source) => source.stop()));
  await Promise.all(trackers.splice(0).map((tracker) => tracker.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const fixture of fixtures.splice(0)) await fixture.daemon.stop();
  removeRoots(roots);
});

function poolConfig(overrides: Partial<PoolConfig> = {}): PoolConfig {
  return {
    ceiling: "none",
    demand: "scaleset",
    driver: "apple-container",
    guestOs: "linux",
    labels: LABELS,
    resources: { cpus: 2, diskGiB: 30, memoryMiB: 4096 },
    runnerGroup: "Default",
    url: "https://github.com/acme",
    ...overrides,
  };
}

function ledger(): SlotLedger {
  const root = mkdtempSync(join(tmpdir(), "hydra-capacity-"));
  roots.push(root);
  return openLedger(root);
}

function pending(slots: SlotLedger, name: string, pool = "linux"): void {
  slots.request({ driver: "apple-container", name, pool });
}

function busy(slots: SlotLedger, name: string, runnerId: number, pool = "linux"): void {
  pending(slots, name, pool);
  slots.record(name, { kind: "lease-granted", lease: name });
  slots.record(name, { kind: "prepare" });
  slots.record(name, { kind: "ready" });
  slots.record(name, { kind: "minted", runnerId, runnerName: name });
  slots.record(name, { kind: "job-started" });
}

function manualClock(): DemandClock & { at: number } {
  const clock = { at: 0, now: () => clock.at, sleep: async () => undefined };
  return clock;
}

function tracker(options: Partial<HostOffersOptions> & Pick<HostOffersOptions, "offer" | "slots">): HostOffers {
  const offers = createHostOffers({ assigned: () => 0, pools: { linux: poolConfig() }, ...options });
  trackers.push(offers);
  return offers;
}

function answer(entries: Record<string, number>): PoolOffer[] {
  return Object.entries(entries).map(([pool, offer]) => ({ active: true, offer, pool }));
}

async function until(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(STEP_MS);
  }
}

describe("advertised capacity from host offers", () => {
  test("advertises a scale-set pool's running and pending slots plus the host's offer, within its ceiling", async () => {
    const slots = ledger();
    pending(slots, "linux-000001");
    busy(slots, "linux-000002", 101);
    busy(slots, "linux-000003", 102);
    slots.record("linux-000003", { code: 0, kind: "exited" });
    const asked: OfferRequest[][] = [];
    const offers = tracker({
      assigned: (pool) => (pool === "linux" ? 2 : 0),
      offer: async (pools) => {
        asked.push([...pools]);
        return answer({ capped: 5, linux: 3 });
      },
      pools: {
        capped: poolConfig({ ceiling: 4, priority: 70, resources: { cpus: 1, diskGiB: 10, memoryMiB: 1024 } }),
        linux: poolConfig(),
        macos: poolConfig({ ceiling: 2, demand: "poll", driver: "tart", guestOs: "macos" }),
      },
      slots: () => slots.slots(),
    });

    expect(offers.capacity("linux")).toBe(2);
    await offers.refresh();

    expect(offers.capacity("linux")).toBe(5);
    expect(offers.capacity("capped")).toBe(4);
    expect(offers.capacity("macos")).toBe(0);
    expect(offers.capacity("unknown")).toBe(0);
    expect(asked).toEqual([
      [
        {
          assigned: 0,
          ceiling: 4,
          class: "linux",
          cpus: 1,
          diskGiB: 10,
          memoryMiB: 1024,
          pool: "capped",
          priority: 70,
        },
        {
          assigned: 2,
          ceiling: "none",
          class: "linux",
          cpus: 2,
          diskGiB: 30,
          memoryMiB: 4096,
          pool: "linux",
          priority: 50,
        },
      ],
    ]);
  });

  test("counts slots requested after an offer against it until the next answer", async () => {
    const slots = ledger();
    let offer = 3;
    const offers = tracker({ offer: async () => answer({ linux: offer }), slots: () => slots.slots() });
    await offers.refresh();
    expect(offers.capacity("linux")).toBe(3);

    pending(slots, "linux-000001");
    pending(slots, "linux-000002");
    expect(offers.capacity("linux")).toBe(3);
    pending(slots, "linux-000003");
    pending(slots, "linux-000004");
    expect(offers.capacity("linux")).toBe(4);

    offer = 1;
    await offers.refresh();
    expect(offers.capacity("linux")).toBe(5);
  });

  test("admits nothing new while the host daemon does not answer, alerts once after two minutes and recovers", async () => {
    const slots = ledger();
    busy(slots, "linux-000001", 101);
    const clock = manualClock();
    const alerts: Alert[] = [];
    let failing = false;
    const offers = tracker({
      alert: (alert) => alerts.push(alert),
      clock,
      offer: async () => {
        if (failing) throw new Error("Cannot reach the host daemon on /var/run/hydra/acme.sock (ENOENT)");
        return answer({ linux: 2 });
      },
      slots: () => slots.slots(),
    });
    await offers.refresh();
    expect(offers.capacity("linux")).toBe(3);

    failing = true;
    await offers.refresh();
    expect(offers.capacity("linux")).toBe(1);
    clock.at += 2 * MINUTE_MS - SECOND_MS;
    await offers.refresh();
    expect(alerts).toEqual([]);
    clock.at += SECOND_MS;
    await offers.refresh();
    clock.at += MINUTE_MS;
    await offers.refresh();
    expect(alerts).toEqual([
      {
        detail:
          "the host daemon has offered no capacity for 120 s, so no new guest starts: Cannot reach the host daemon on /var/run/hydra/acme.sock (ENOENT)",
        reason: "host-daemon-unreachable",
      },
    ]);

    failing = false;
    await offers.refresh();
    expect(offers.capacity("linux")).toBe(3);
    expect(alerts).toHaveLength(1);
  });

  test("refuses a fleet with more scale-set pools than the host daemon makes offers to", () => {
    const pools = Object.fromEntries(Array.from({ length: 33 }, (_, n) => [`linux-${n}`, poolConfig()]));
    const offer = async () => [];
    const slots = () => [];

    expect(() => createHostOffers({ assigned: () => 0, offer, pools, slots })).toThrow(
      new HostOffersError(Object.keys(pools)),
    );
    const polled = { ...pools, "linux-32": poolConfig({ demand: "poll" }) };
    expect(() => createHostOffers({ assigned: () => 0, offer, pools: polled, slots })).not.toThrow();
  });

  test("a refresh asked for while another is in flight waits for a fresh answer, and several share it", async () => {
    const slots = ledger();
    const answers: ((offers: PoolOffer[]) => void)[] = [];
    const offers = tracker({
      offer: () => new Promise<PoolOffer[]>((resolve) => answers.push(resolve)),
      slots: () => slots.slots(),
    });

    const first = offers.refresh();
    const second = offers.refresh();
    const third = offers.refresh();
    expect(answers).toHaveLength(1);
    answers[0]?.(answer({ linux: 1 }));
    await first;
    expect(offers.capacity("linux")).toBe(1);
    await until(() => answers.length === 2, "the second request");
    answers[1]?.(answer({ linux: 2 }));
    await Promise.all([second, third]);

    expect(answers).toHaveLength(2);
    expect(offers.capacity("linux")).toBe(2);
  });

  test("jobs beyond the host's headroom stay queued at GitHub: the scale set advertises what the host offers", async () => {
    const host = await startFixture(budgetFor(tempRoot(roots), { memoryMiB: 8192 }), CALM);
    fixtures.push(host);
    const acme = await host.connect("acme");
    const fake = fakeScaleSetService();
    fakes.push(fake);
    const client = createScaleSetClient({
      apiUrl: fake.url,
      github: createGitHubClient({ apiUrl: fake.url, auth: { token: async () => INSTALLATION_TOKEN } }),
      http: { maxRetries: 0, retryBaseMs: 1, retryMaxMs: 2 },
      url: "https://github.com/acme",
    });
    const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-build1", runnerGroupId: 1 });
    const slots = ledger();
    const holder: { demand?: DemandSource } = {};
    const offers = tracker({
      assigned: () => holder.demand?.status().demand ?? 0,
      offer: (pools) => acme.offer(pools),
      slots: () => slots.slots(),
    });
    let next = 0;
    const demand = createScaleSetDemand({
      capacity: () => offers.capacity("linux"),
      client,
      labels: LABELS,
      async onDemand() {
        const current = holder.demand as DemandSource;
        for (let missing = missingSlots(current, slots.slots()); missing > 0; missing--) {
          const name = `linux-${(next++).toString(16).padStart(6, "0")}`;
          pending(slots, name);
          const lease = await acme.lease(linuxRequest(name));
          slots.record(name, { kind: "lease-granted", lease: lease.slot });
          slots.record(name, { kind: "prepare" });
          slots.record(name, { kind: "ready" });
          const { runner } = await current.mint(name);
          slots.record(name, { kind: "minted", runnerId: runner.id, runnerName: runner.name });
        }
        await offers.refresh();
      },
      ownerName: "acme-build1",
      pool: "linux",
      runnerGroupId: 1,
      scaleSetId: scaleSet.id,
    });
    holder.demand = demand;
    sources.push(demand);
    await offers.refresh();
    expect(offers.capacity("linux")).toBe(1);

    await demand.start();
    await until(() => fake.capacities.length > 0, "the first poll");
    const first = fake.enqueue(scaleSet.id, [job("JobAssigned", 1)], { totalAssignedJobs: 5 });
    await until(() => fake.acks.includes(first) && fake.capacities.includes(2), "a capacity of 2");
    const second = fake.enqueue(scaleSet.id, [job("JobAssigned", 2)], { totalAssignedJobs: 5 });
    await until(() => fake.acks.includes(second), "the second acknowledgement");
    const polls = fake.capacities.length;
    await until(() => fake.capacities.length > polls, "the next poll");

    expect(fake.capacities[0]).toBe(1);
    expect(fake.capacities.at(-1)).toBe(2);
    expect(Math.max(...fake.capacities)).toBe(2);
    expect(host.daemon.leases().map((lease) => lease.slot)).toEqual(["linux-000000", "linux-000001"]);
    expect(fake.runners.size).toBe(2);
    expect(demand.desired()).toBe(2);
    expect(missingSlots(demand, slots.slots())).toBe(0);
  });
});
