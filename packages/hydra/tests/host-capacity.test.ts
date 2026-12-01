import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Alert } from "../src/alerts/types";
import type { PoolConfig } from "../src/config/pools";
import type { OfferRequest, PoolOffer } from "../src/host/offers";
import {
  createHostOffers,
  type DemandClock,
  type HostOffers,
  HostOffersError,
  type HostOffersOptions,
  openLedger,
  type SlotLedger,
} from "../src/supervisor";
import { removeRoots } from "./helpers/host";

const LABELS = ["self-hosted", "Linux", "ARM64", "acme-linux"];
const MINUTE_MS = 60_000;
const SECOND_MS = 1000;
const WAIT_MS = 3_000;
const STEP_MS = 5;
const roots: string[] = [];
const trackers: HostOffers[] = [];

afterEach(async () => {
  await Promise.all(trackers.splice(0).map((tracker) => tracker.stop()));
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
});
