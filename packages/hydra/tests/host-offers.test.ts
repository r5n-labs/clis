import { afterEach, describe, expect, test } from "bun:test";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { type AdmissionState, LIVE_SETTLE_MS, type Waiting } from "../src/host/admission";
import type { Lease, LeaseRequest } from "../src/host/leases";
import { createOfferBook, type OfferBook, type OfferRequest, UNUSED_OFFER_MS } from "../src/host/offers";
import { type HostFirewall, type NetStatus, offNetStatus } from "../src/net/pf-firewall";
import { budgetFor, CALM, type HostFixture, linuxRequest, macosRequest, startFixture } from "./helpers/host";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const LONG_AGO = new Date(NOW - 10 * LIVE_SETTLE_MS).toISOString();
const SECOND_MS = 1000;
const fixtures: HostFixture[] = [];

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.daemon.stop();
});
const tempRoot = tempDirectoryFactory("hydra-host-");

function pool(name: string, overrides: Partial<OfferRequest> = {}): OfferRequest {
  return {
    assigned: 1,
    ceiling: "none",
    class: "linux",
    cpus: 2,
    diskGiB: 30,
    memoryMiB: 4096,
    pool: name,
    priority: 50,
    ...overrides,
  };
}

function state(overrides: Partial<AdmissionState> = {}): AdmissionState {
  return { budget: budgetFor("/srv/hydra"), leases: [], live: CALM, now: NOW, ...overrides };
}

function held(fleet: string, request: LeaseRequest): Lease {
  return { ...request, fleet, grantedAt: LONG_AGO, origin: "granted" };
}

function offered(
  book: OfferBook,
  fleet: string,
  current: AdmissionState = state(),
  waiting: Waiting[] = [],
  open?: (request: LeaseRequest) => boolean,
): Record<string, number> {
  return Object.fromEntries(
    book.offers({ fleet, open, state: current, waiting }).map((entry) => [entry.pool, entry.offer]),
  );
}

describe("host offers", () => {
  test("offers an active pool every guest the host could grant at once, within the pool's ceiling", () => {
    const book = createOfferBook();
    book.report("acme", [pool("linux", { assigned: 3 }), pool("capped", { ceiling: 2 })], NOW);

    expect(book.offers({ fleet: "acme", state: state(), waiting: [] })).toEqual([
      { active: true, offer: 2, pool: "linux" },
      { active: true, offer: 2, pool: "capped" },
    ]);

    const leases = [held("acme", linuxRequest("linux-1")), held("acme", linuxRequest("capped-1", { pool: "capped" }))];
    expect(offered(book, "acme", state({ leases }))).toEqual({ capped: 1, linux: 1 });
  });

  test("splits the headroom between the active pools of two fleets by weight", () => {
    const book = createOfferBook();
    const current = state({ budget: budgetFor("/srv/hydra", { memoryMiB: 32_768 }) });
    book.report("acme", [pool("linux")], NOW);
    book.report("zeta", [pool("linux")], NOW);

    expect(offered(book, "acme", current)).toEqual({ linux: 6 });
    expect(offered(book, "zeta", current)).toEqual({ linux: 2 });
  });

  test("offers a pool without recent demand one slot, which overlaps the active pools' shares", () => {
    const book = createOfferBook();
    book.report("acme", [pool("linux", { assigned: 3 }), pool("docker", { assigned: 0 })], NOW);

    expect(book.offers({ fleet: "acme", state: state(), waiting: [] })).toEqual([
      { active: true, offer: 4, pool: "linux" },
      { active: false, offer: 1, pool: "docker" },
    ]);
  });

  test("gives an offer unused for 60 s back to the other pools until its pool leases or its demand grows", () => {
    const book = createOfferBook();
    const later = (ms: number) => state({ budget: budgetFor("/srv/hydra", { memoryMiB: 32_768 }), now: NOW + ms });
    book.report("acme", [pool("a", { assigned: 2 }), pool("b", { assigned: 2 })], NOW);
    expect(offered(book, "acme", later(0))).toEqual({ a: 4, b: 4 });

    book.claim("acme", "b", NOW + 30 * SECOND_MS);
    book.report("acme", [pool("a", { assigned: 2 }), pool("b", { assigned: 2 })], NOW + UNUSED_OFFER_MS);
    expect(offered(book, "acme", later(UNUSED_OFFER_MS))).toEqual({ a: 1, b: 8 });

    book.claim("acme", "a", NOW + UNUSED_OFFER_MS + SECOND_MS);
    expect(offered(book, "acme", later(UNUSED_OFFER_MS + SECOND_MS))).toEqual({ a: 4, b: 4 });

    book.report("acme", [pool("a", { assigned: 2 }), pool("b", { assigned: 3 })], NOW + 3 * UNUSED_OFFER_MS);
    expect(offered(book, "acme", later(3 * UNUSED_OFFER_MS))).toEqual({ a: 1, b: 8 });
  });

  test("offers only what could be granted at once: a request ahead that waits for memory holds every offer", () => {
    const book = createOfferBook();
    const leases = [1, 2, 3].map((n) => held("zeta", linuxRequest(`zeta-${n}`)));
    book.report("acme", [pool("small", { cpus: 1, memoryMiB: 1024 })], NOW);
    const ahead: Waiting[] = [{ fleet: "acme", request: macosRequest("vm-1"), seq: 0 }];

    expect(offered(book, "acme", state({ leases }))).toEqual({ small: 4 });
    expect(offered(book, "acme", state({ leases }), ahead)).toEqual({ small: 0 });
  });

  test("never offers beyond the fleet's class ceiling", () => {
    const book = createOfferBook();
    const roomy = budgetFor("/srv/hydra", { memoryMiB: 65_536 });
    book.report("zeta", [pool("linux", { memoryMiB: 1024 })], NOW);

    expect(offered(book, "zeta", state({ budget: roomy }))).toEqual({ linux: 8 });
    const leases = [1, 2, 3, 4, 5, 6].map((n) => held("zeta", linuxRequest(`zeta-${n}`, { memoryMiB: 1024 })));
    expect(offered(book, "zeta", state({ budget: roomy, leases }))).toEqual({ linux: 2 });
  });

  test("offers nothing to a class the fleet may not lease, a guest larger than the budget, or a fenced class", () => {
    const book = createOfferBook();
    book.report("zeta", [pool("native", { class: "native" }), pool("huge", { memoryMiB: 32_768 }), pool("linux")], NOW);

    expect(offered(book, "zeta")).toEqual({ huge: 0, linux: 4, native: 0 });
    expect(offered(book, "zeta", state(), [], (request) => request.class !== "linux")).toEqual({
      huge: 0,
      linux: 0,
      native: 0,
    });
  });

  test("forgets the pools a fleet no longer reports", () => {
    const book = createOfferBook();
    book.report("acme", [pool("linux"), pool("docker")], NOW);
    book.report("acme", [pool("linux")], NOW + SECOND_MS);

    expect(offered(book, "acme")).toEqual({ linux: 4 });
  });
});

describe("host daemon offers", () => {
  async function fixture(overrides: Record<string, unknown> = {}, firewall?: HostFirewall, now?: () => number) {
    const started = await startFixture(budgetFor(tempRoot(), overrides), CALM, firewall, now);
    fixtures.push(started);
    return started;
  }

  test("answers offer on each fleet's own socket from the fleets' leases and demand, and shows it in status", async () => {
    const host = await fixture();
    const acme = await host.connect("acme");
    const zeta = await host.connect("zeta");

    expect(await acme.offer([pool("linux", { assigned: 2 })])).toEqual([{ active: true, offer: 4, pool: "linux" }]);
    await acme.lease(linuxRequest("linux-1"));
    expect(await zeta.offer([pool("linux")])).toEqual([{ active: true, offer: 1, pool: "linux" }]);
    expect(await acme.offer([pool("linux", { assigned: 2 })])).toEqual([{ active: true, offer: 2, pool: "linux" }]);

    const status = await acme.status();
    expect(status.offers).toEqual([{ active: true, offer: 2, pool: "linux" }]);
    expect(status.committed.leases).toBe(1);
  });

  test("keeps a pool's share while it leases and gives it back once its offer goes unused for 60 s", async () => {
    const clock = { at: NOW };
    const host = await fixture({}, undefined, () => clock.at);
    const acme = await host.connect("acme");
    const pools = [pool("a", { assigned: 2 }), pool("b", { assigned: 2 })];
    expect(await acme.offer(pools)).toEqual([
      { active: true, offer: 2, pool: "a" },
      { active: true, offer: 2, pool: "b" },
    ]);

    clock.at += UNUSED_OFFER_MS;
    await acme.lease(linuxRequest("b-1", { pool: "b" }));

    expect(await acme.offer(pools)).toEqual([
      { active: false, offer: 1, pool: "a" },
      { active: true, offer: 3, pool: "b" },
    ]);
  });

  test("offers linux pools nothing while the pf anchor does not hold", async () => {
    const failing: NetStatus = { ...offNetStatus("unused"), findings: [], state: "failing" };
    const firewall: HostFirewall = { check: async () => failing, status: () => failing };
    const host = await fixture({}, firewall);
    const acme = await host.connect("acme");

    expect(await acme.offer([pool("linux"), pool("macos", { class: "macos-vm", memoryMiB: 8192 })])).toEqual([
      { active: true, offer: 0, pool: "linux" },
      { active: true, offer: 2, pool: "macos" },
    ]);
  });

  test("answers unavailable rather than an offer while the host's live state cannot be read", async () => {
    const host = await fixture();
    const acme = await host.connect("acme");
    expect(await acme.offer([pool("linux")])).toEqual([{ active: true, offer: 4, pool: "linux" }]);

    Object.defineProperty(host.live, "reading", {
      get: () => {
        throw new Error("vm_stat exited with code 1");
      },
    });
    await expect(acme.offer([pool("linux")])).rejects.toMatchObject({
      code: "unavailable",
      message: "the host's live state cannot be read (vm_stat exited with code 1)",
    });
  });

  test("refuses an offer request that lists a pool twice, too many pools or a pool without its shape", async () => {
    const host = await fixture();
    const acme = await host.connect("acme");

    await expect(acme.offer([pool("linux"), pool("linux")])).rejects.toMatchObject({
      code: "invalid",
      message: "an offer request lists each pool once",
    });
    const many = Array.from({ length: 33 }, (_, n) => pool(`linux-${n}`));
    await expect(acme.offer(many)).rejects.toMatchObject({
      code: "invalid",
      message: "an offer request lists at most 32 pools",
    });
    const { assigned: _assigned, ...shapeless } = pool("linux");
    await expect(acme.offer([shapeless as OfferRequest])).rejects.toMatchObject({ code: "invalid" });
    expect(await acme.offer([])).toEqual([]);
  });
});
