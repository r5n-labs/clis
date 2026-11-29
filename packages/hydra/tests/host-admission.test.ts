import { describe, expect, test } from "bun:test";
import { type AdmissionState, admit, LIVE_SETTLE_MS, refusal, type Waiting } from "../src/host/admission";
import type { Lease, LeaseRequest } from "../src/host/leases";
import { budgetFor, CALM, linuxRequest, macosRequest } from "./helpers/host";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const LONG_AGO = new Date(NOW - 10 * LIVE_SETTLE_MS).toISOString();

const budget = budgetFor("/srv/hydra");

function state(overrides: Partial<AdmissionState> = {}): AdmissionState {
  return { budget, leases: [], live: CALM, now: NOW, ...overrides };
}

function waiting(entries: readonly [string, LeaseRequest][]): Waiting[] {
  return entries.map(([fleet, request], seq) => ({ fleet, request, seq }));
}

function held(fleet: string, request: LeaseRequest): Lease {
  return { ...request, fleet, grantedAt: LONG_AGO, origin: "granted" };
}

function grantedSlots(entries: Waiting[], current: AdmissionState = state()): string[] {
  return admit(entries, current).granted.map((grant) => grant.lease.slot);
}

describe("admission", () => {
  test("grants requests while committed memory fits the budget and holds the rest", () => {
    const entries = waiting([1, 2, 3, 4, 5].map((n) => ["acme", linuxRequest(`linux-${n}`)] as [string, LeaseRequest]));

    const pass = admit(entries, state());

    expect(pass.granted.map((grant) => grant.lease.slot)).toEqual(["linux-1", "linux-2", "linux-3", "linux-4"]);
    expect(pass.held.get(4)).toEqual({ reason: "committed memory 16.0 GiB of 16.0 GiB", scope: "shared" });
  });

  test("holds a request beyond the committed vCPU the host's cores allow", () => {
    const current = state({ budget: { ...budget, cpuCommitRatio: 0.5 }, live: { ...CALM, cores: 8 } });
    const entries = waiting([
      ["acme", linuxRequest("linux-1", { cpus: 3 })],
      ["acme", linuxRequest("linux-2", { cpus: 2 })],
    ]);

    const pass = admit(entries, current);

    expect(pass.granted.map((grant) => grant.lease.slot)).toEqual(["linux-1"]);
    expect(pass.held.get(1)?.reason).toBe("committed vCPU 3 of 4");
  });

  test("holds a fleet at its class ceiling without holding other fleets back", () => {
    const leases = Array.from({ length: 8 }, (_, n) => held("zeta", linuxRequest(`zeta-${n}`, { memoryMiB: 512 })));
    const entries = waiting([
      ["zeta", linuxRequest("zeta-9", { memoryMiB: 512 })],
      ["acme", linuxRequest("acme-1", { memoryMiB: 512 })],
    ]);

    const pass = admit(entries, state({ leases }));

    expect(pass.granted.map((grant) => grant.lease.slot)).toEqual(["acme-1"]);
    expect(pass.held.get(0)).toEqual({ reason: "the fleet holds its linux ceiling of 8", scope: "own" });
  });

  test("keeps macOS VMs within the host's cap across fleets and within each fleet's share", () => {
    const shares = budgetFor("/srv/hydra", {
      fleets: {
        acme: { account: "acme-ci", ceilings: { "macos-vm": 2 } },
        zeta: { account: "zeta-ci", ceilings: { linux: 4, "macos-vm": 1 }, guestRange: "10.80.0.0/20" },
      },
      memoryMiB: 65_536,
    });
    const leases = [held("zeta", macosRequest("zeta-vm-1"))];
    const entries = waiting([
      ["zeta", macosRequest("zeta-vm-2")],
      ["acme", macosRequest("acme-vm-1")],
      ["acme", macosRequest("acme-vm-2")],
    ]);

    const pass = admit(entries, state({ budget: shares, leases }));

    expect(pass.granted.map((grant) => grant.lease.slot)).toEqual(["acme-vm-1"]);
    expect(pass.held.get(0)?.reason).toBe("the fleet holds its macos-vm ceiling of 1");
    expect(pass.held.get(2)?.reason).toBe("the host runs its 2 macOS VMs");
  });

  test("serves higher priorities first, whatever the order of arrival", () => {
    const entries = waiting([
      ["acme", linuxRequest("linux-1", { memoryMiB: 6144 })],
      ["acme", macosRequest("macos-1", { memoryMiB: 6144 })],
      ["acme", macosRequest("release-1", { memoryMiB: 6144, pool: "release", priority: 100 })],
    ]);

    expect(grantedSlots(entries)).toEqual(["release-1", "macos-1"]);
  });

  test("caps a fleet's priority at the budget's highest priority for it", () => {
    const capped = budgetFor("/srv/hydra", {
      fleets: {
        acme: { account: "acme-ci", ceilings: { linux: "none" }, guestRange: "10.64.0.0/18" },
        zeta: { account: "zeta-ci", ceilings: { linux: "none" }, guestRange: "10.80.0.0/20", maxPriority: 40 },
      },
    });
    const entries = waiting([
      ["zeta", linuxRequest("zeta-1", { memoryMiB: 10_240, priority: 100 })],
      ["acme", linuxRequest("acme-1", { memoryMiB: 10_240, priority: 50 })],
    ]);

    expect(grantedSlots(entries, state({ budget: capped }))).toEqual(["acme-1"]);
  });

  test("shares equal priorities between fleets by weight, first come first served within a fleet", () => {
    const entries = waiting([
      ...Array.from({ length: 6 }, (_, n) => ["zeta", linuxRequest(`zeta-${n}`, { memoryMiB: 2048 })] as const),
      ...Array.from({ length: 6 }, (_, n) => ["acme", linuxRequest(`acme-${n}`, { memoryMiB: 2048 })] as const),
    ] as [string, LeaseRequest][]);

    const slots = grantedSlots(entries);

    expect(slots).toHaveLength(8);
    expect(slots.filter((slot) => slot.startsWith("acme"))).toEqual([
      "acme-0",
      "acme-1",
      "acme-2",
      "acme-3",
      "acme-4",
      "acme-5",
    ]);
    expect(slots.filter((slot) => slot.startsWith("zeta"))).toEqual(["zeta-0", "zeta-1"]);
  });

  test("lets a request held by memory hold back the smaller requests behind it", () => {
    const leases = [held("acme", linuxRequest("linux-0", { memoryMiB: 10_240 }))];
    const entries = waiting([
      ["acme", macosRequest("release-1", { memoryMiB: 8192, priority: 100 })],
      ["acme", linuxRequest("linux-1", { memoryMiB: 1024 })],
      ["zeta", linuxRequest("linux-2", { memoryMiB: 1024 })],
    ]);

    const pass = admit(entries, state({ leases }));

    expect(pass.granted).toEqual([]);
    expect(pass.held.get(1)?.reason).toBe("behind release-1, which waits for committed memory 10.0 GiB of 16.0 GiB");
    expect(pass.held.get(2)?.reason).toBe(
      "behind another fleet's request, which waits for committed memory 10.0 GiB of 16.0 GiB",
    );
  });

  test("holds every request under memory pressure, high load or too little free memory", () => {
    const entries = waiting([["acme", linuxRequest("linux-1")]]);

    expect(admit(entries, state({ live: { ...CALM, pressure: "warn" } })).held.get(0)?.reason).toBe(
      "the kernel reports warn memory pressure",
    );
    expect(admit(entries, state({ live: { ...CALM, load1: 20 } })).held.get(0)?.reason).toBe(
      "load average 20.00 of 20.00",
    );
    expect(admit(entries, state({ live: { ...CALM, freeMemoryMiB: 5120 } })).held.get(0)?.reason).toBe(
      "free memory 3.0 GiB after the reserve",
    );
  });

  test("counts the memory of guests granted in the last minute against the free memory it reads", () => {
    const fresh: Lease = {
      ...linuxRequest("linux-0"),
      fleet: "acme",
      grantedAt: new Date(NOW).toISOString(),
      origin: "granted",
    };
    const entries = waiting([["acme", linuxRequest("linux-1")]]);
    const live = { ...CALM, freeMemoryMiB: 9216 };

    expect(admit(entries, state({ leases: [held("acme", linuxRequest("linux-0"))], live })).granted).toHaveLength(1);
    expect(admit(entries, state({ leases: [fresh], live })).granted).toHaveLength(0);
  });

  test("stops macOS VMs and halves the budget on low disk, and stops everything on critical disk", () => {
    const low = { ...CALM, diskFreeGiB: 90 };
    const entries = waiting([
      ["acme", macosRequest("macos-1", { diskGiB: 10 })],
      ["acme", linuxRequest("linux-1", { diskGiB: 10 })],
      ["acme", linuxRequest("linux-2", { diskGiB: 10 })],
      ["acme", linuxRequest("linux-3", { diskGiB: 10 })],
    ]);

    const pass = admit(entries, state({ live: low }));

    expect(pass.granted.map((grant) => grant.lease.slot)).toEqual(["linux-1", "linux-2"]);
    expect(pass.held.get(0)?.reason).toBe("free disk space is low (90 GiB), which stops new macOS VMs");
    expect(pass.held.get(3)?.reason).toBe("committed memory 8.0 GiB of 8.0 GiB, halved while free disk space is low");
    expect(admit(entries, state({ live: { ...CALM, diskFreeGiB: 40 } })).granted).toEqual([]);
  });

  test("refuses at once what can never fit: a class the fleet may not lease or more than the whole budget", () => {
    expect(refusal("zeta", { ...linuxRequest("n-1"), class: "native" }, budget, 16)).toBe(
      "the host budget lets fleet zeta lease no native guests",
    );
    expect(refusal("acme", linuxRequest("linux-1", { memoryMiB: 20_480 }), budget, 16)).toBe(
      "20.0 GiB of memory is more than the host's whole budget of 16.0 GiB",
    );
    expect(refusal("acme", linuxRequest("linux-1", { cpus: 40 }), budget, 16)).toBe(
      "40 vCPU is more than the 32 vCPU the host commits in all",
    );
    expect(refusal("acme", linuxRequest("linux-1"), budget, 16)).toBeUndefined();
  });
});
