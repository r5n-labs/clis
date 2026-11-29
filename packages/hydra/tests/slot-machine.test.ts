import { describe, expect, test } from "bun:test";
import {
  deadline,
  type FaultKind,
  holdsLease,
  isTerminal,
  requestedSlot,
  SLOT_EVENT_KINDS,
  type SlotEvent,
  type SlotEventKind,
  type SlotPhase,
  type SlotRecord,
  SlotTransitionError,
  transition,
} from "../src/supervisor/slot-machine";

const SLOT = { driver: "apple-container", name: "hydra-acme-linux-1a2b3c", pool: "linux" } as const;
const START = Date.parse("2026-01-05T10:00:00.000Z");
const MINUTE_MS = 60_000;

const LEASE: SlotEvent = { kind: "lease-granted", lease: "lease-1" };
const MINTED: SlotEvent = { kind: "minted", runnerId: 42, runnerName: "hydra-acme-linux-1a2b3c" };
const TO_REGISTERING: readonly SlotEvent[] = [LEASE, { kind: "prepare" }, { kind: "ready" }];
const TO_ONLINE: readonly SlotEvent[] = [...TO_REGISTERING, MINTED, { kind: "online" }];
const TO_BUSY: readonly SlotEvent[] = [...TO_ONLINE, { kind: "job-started" }];
const TO_FINISHING: readonly SlotEvent[] = [...TO_BUSY, { code: 0, kind: "exited" }];
const TO_DESTROYING: readonly SlotEvent[] = [...TO_FINISHING, { kind: "collected" }];

type PathPhase = "admitted" | "preparing" | "registering" | "online" | "busy" | "finishing";

const PATH_TO: Record<PathPhase, readonly SlotEvent[]> = {
  admitted: [LEASE],
  busy: TO_BUSY,
  finishing: TO_FINISHING,
  online: TO_ONLINE,
  preparing: [LEASE, { kind: "prepare" }],
  registering: [...TO_REGISTERING, MINTED],
};

function at(minutes: number): string {
  return new Date(START + minutes * MINUTE_MS).toISOString();
}

function run(events: readonly SlotEvent[], from: SlotRecord = requestedSlot(SLOT, at(0))): SlotRecord {
  return events.reduce((record, event, index) => transition(record, event, at(index + 1)), from);
}

function sample(kind: SlotEventKind): SlotEvent {
  switch (kind) {
    case "lease-granted":
      return LEASE;
    case "minted":
      return MINTED;
    case "exited":
      return { code: 0, kind };
    case "failed":
    case "canary-failed":
      return { detail: "sample", kind };
    default:
      return { kind };
  }
}

describe("slot life cycle", () => {
  test("a job's slot runs from its request to verified gone, holding a lease only while it can use the host", () => {
    const steps: [SlotEvent, SlotPhase, boolean][] = [
      [{ kind: "lease-refused" }, "waiting", false],
      [LEASE, "admitted", true],
      [{ kind: "prepare" }, "preparing", true],
      [{ kind: "ready" }, "registering", true],
      [MINTED, "registering", true],
      [{ kind: "online" }, "online", true],
      [{ kind: "job-started" }, "busy", true],
      [{ code: 0, kind: "exited" }, "finishing", true],
      [{ kind: "collected" }, "destroying", true],
      [{ kind: "verified" }, "verified", false],
    ];
    let record = requestedSlot(SLOT, at(0));
    expect(holdsLease(record)).toBe(false);

    for (const [index, [event, phase, leased]] of steps.entries()) {
      record = transition(record, event, at(index + 1));
      expect({ leased: holdsLease(record), phase: record.phase }).toEqual({ leased, phase });
    }
    expect(record).toMatchObject({
      exitCode: 0,
      lease: "lease-1",
      requestedAt: at(0),
      runner: { id: 42, name: "hydra-acme-linux-1a2b3c" },
      since: at(steps.length),
      teardown: "job-done",
    });
    expect(record.fault).toBeUndefined();
  });

  test.each(["requested", "waiting", "admitted"] as const)(
    "a drain while %s withdraws a slot that never reached the host",
    (phase) => {
      const before = { admitted: [LEASE], requested: [], waiting: [{ kind: "lease-refused" }] } as const;

      const record = run([...before[phase], { kind: "drain" }]);

      expect(record.phase).toBe("withdrawn");
      expect(holdsLease(record)).toBe(false);
    },
  );

  test.each(["preparing", "registering", "online"] as const)(
    "a drain while %s destroys the guest without a fault",
    (phase) => {
      const record = run([...PATH_TO[phase], { kind: "drain" }, { kind: "verified" }]);

      expect(record).toMatchObject({ phase: "verified", teardown: "drained" });
    },
  );

  test.each(["busy", "finishing"] as const)("a drain never cuts off a slot that is %s", (phase) => {
    expect(() => run([...PATH_TO[phase], { kind: "drain" }])).toThrow(SlotTransitionError);
  });

  test("a runner that is not online in time is replaced without a quarantine", () => {
    const record = run([...PATH_TO.registering, { kind: "timed-out" }]);

    expect(record).toMatchObject({ phase: "destroying", teardown: "not-online" });
    expect(run([{ kind: "verified" }], record).phase).toBe("verified");
  });

  test("a start refused by a host limit is returned budget, not a fault", () => {
    const record = run([...PATH_TO.preparing, { kind: "budget-unavailable" }, { kind: "verified" }]);

    expect(record).toMatchObject({ phase: "verified", teardown: "budget-unavailable" });
    expect(record.fault).toBeUndefined();
  });
});

describe("quarantine", () => {
  const faults: [PathPhase, SlotEvent, FaultKind, string | undefined][] = [
    ["preparing", { detail: "create failed", kind: "failed" }, "error", "create failed"],
    ["preparing", { kind: "timed-out" }, "timeout", undefined],
    ["registering", { detail: "hand-over failed", kind: "failed" }, "error", "hand-over failed"],
    ["online", { detail: "guest stopped", kind: "failed" }, "error", "guest stopped"],
    ["busy", { detail: "workspace not empty", kind: "canary-failed" }, "canary", "workspace not empty"],
    ["busy", { kind: "timed-out" }, "timeout", undefined],
    ["finishing", { kind: "timed-out" }, "timeout", undefined],
  ];

  test.each(faults)("a fault while %s destroys the guest and ends in quarantine", (phase, event, kind, detail) => {
    const destroying = run([...PATH_TO[phase], event]);
    const ended = run([{ kind: "verified" }], destroying);

    const fault = detail === undefined ? { kind, phase } : { detail, kind, phase };
    expect(destroying).toMatchObject({ phase: "destroying", teardown: "fault" });
    expect(destroying.fault).toEqual(fault);
    expect(ended).toMatchObject({ fault, phase: "quarantined", undestroyed: false });
    expect(holdsLease(ended)).toBe(false);
  });

  test("a destroy that fails leaves the slot quarantined and undestroyed, holding its lease until it is verified gone", () => {
    const undestroyed = run([...TO_DESTROYING, { detail: "delete failed", kind: "failed" }]);

    expect(undestroyed).toMatchObject({
      fault: { detail: "delete failed", kind: "error", phase: "destroying" },
      phase: "quarantined",
      undestroyed: true,
    });
    expect(holdsLease(undestroyed)).toBe(true);

    const gone = run([{ kind: "verified" }], undestroyed);
    expect(gone).toMatchObject({ phase: "quarantined", undestroyed: false });
    expect(holdsLease(gone)).toBe(false);
  });

  test("a destroy that times out after a fault keeps the first fault", () => {
    const record = run([...PATH_TO.busy, { detail: "home changed", kind: "canary-failed" }, { kind: "timed-out" }]);

    expect(record).toMatchObject({ fault: { kind: "canary", phase: "busy" }, phase: "quarantined", undestroyed: true });
  });

  const terminals: [string, SlotRecord][] = [
    ["verified", run([...TO_DESTROYING, { kind: "verified" }])],
    ["withdrawn", run([{ kind: "drain" }])],
    ["quarantined", run([...TO_DESTROYING, { detail: "delete failed", kind: "failed" }, { kind: "verified" }])],
  ];

  test.each(terminals)("a %s slot takes no further event", (_, record) => {
    expect(isTerminal(record.phase)).toBe(true);
    for (const kind of SLOT_EVENT_KINDS) {
      expect(() => transition(record, sample(kind), at(99))).toThrow(SlotTransitionError);
    }
  });
});

describe("runner registration", () => {
  test("the runner id is recorded before the runner can be seen, and only once", () => {
    const registering = run(TO_REGISTERING);

    for (const kind of ["online", "job-started", "exited", "canary-failed"] as const) {
      expect(() => transition(registering, sample(kind), at(9))).toThrow(SlotTransitionError);
    }
    expect(() => run([MINTED, MINTED], registering)).toThrow(
      'Slot hydra-acme-linux-1a2b3c cannot take "minted" while registering',
    );
  });

  test("a runner may take its job or exit before it is seen online", () => {
    expect(run([...PATH_TO.registering, { kind: "job-started" }]).phase).toBe("busy");
    expect(run([...PATH_TO.registering, { code: 1, kind: "exited" }])).toMatchObject({
      exitCode: 1,
      phase: "finishing",
    });
  });
});

describe("watchdogs", () => {
  const limits: [SlotPhase, readonly SlotEvent[], number | undefined][] = [
    ["waiting", [{ kind: "lease-refused" }], undefined],
    ["admitted", PATH_TO.admitted, undefined],
    ["preparing", PATH_TO.preparing, 10],
    ["registering", TO_REGISTERING, 2],
    ["online", TO_ONLINE, undefined],
    ["busy", TO_BUSY, 120],
    ["finishing", TO_FINISHING, 5],
    ["destroying", TO_DESTROYING, 5],
  ];

  test.each(limits)("a slot %s is overdue after its phase's limit", (phase, events, minutes) => {
    const record = run(events);

    expect(record.phase).toBe(phase);
    expect(deadline(record)).toBe(minutes === undefined ? undefined : Date.parse(record.since) + minutes * MINUTE_MS);
  });

  test("a busy slot is overdue after the pool's job limit", () => {
    const record = run(TO_BUSY);

    expect(deadline(record, 150)).toBe(Date.parse(record.since) + 150 * MINUTE_MS);
  });
});
