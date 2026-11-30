import { DRIVERS } from "../../src/drivers/catalogue";
import type { StdinSecret } from "../../src/drivers/secret";
import type {
  Capacity,
  DriverId,
  HostFinding,
  LogChunk,
  SlotDriver,
  SlotHandle,
  SlotSpec,
  SlotState,
} from "../../src/drivers/types";

export type FakeOperation = "checkHost" | "create" | "destroy" | "runJit" | "start";

export type FakeGuest = { jit?: StdinSecret; logs: string[]; spec: SlotSpec; state: SlotState };

export type FakeDriverOptions = { capacity?: Capacity; findings?: readonly HostFinding[]; id?: DriverId };

export type FakeDriver = SlotDriver & {
  calls: string[];
  exit(slot: SlotHandle, code: number): void;
  failNext(operation: FakeOperation, message: string): void;
  guests: Map<string, FakeGuest>;
  leaveBehind(slot: SlotHandle, leftover: string): void;
};

const DEFAULT_CAPACITY: Capacity = { cpus: 8, diskGiB: 100, memoryMiB: 16_384 };
const CHECKED = ["guest", "storage", "network"];

export function fakeDriver(options: FakeDriverOptions = {}): FakeDriver {
  const id = options.id ?? "apple-container";
  const guests = new Map<string, FakeGuest>();
  const leftovers = new Map<string, string[]>();
  const failures = new Map<FakeOperation, string>();
  const calls: string[] = [];

  const enter = (operation: FakeOperation, name = "") => {
    calls.push(name ? `${operation} ${name}` : operation);
    const message = failures.get(operation);
    if (message === undefined) return;
    failures.delete(operation);
    throw new Error(message);
  };
  const guest = (slot: SlotHandle): FakeGuest => {
    const found = guests.get(slot.name);
    if (!found) throw new Error(`No guest ${slot.name}`);
    return found;
  };

  return {
    calls,
    capabilities: () => DRIVERS[id].capabilities,
    capacity: async () => options.capacity ?? DEFAULT_CAPACITY,
    checkHost: async () => {
      enter("checkHost");
      return { findings: options.findings ?? [] };
    },
    create: async (spec) => {
      enter("create", spec.name);
      if (guests.has(spec.name)) throw new Error(`Guest ${spec.name} exists`);
      guests.set(spec.name, { logs: [], spec, state: { kind: "preparing" } });
      return { driver: id, name: spec.name, pool: spec.pool };
    },
    destroy: async (slot) => {
      enter("destroy", slot.name);
      guests.delete(slot.name);
    },
    exit: (slot, code) => {
      guest(slot).state = { code, kind: "exited" };
    },
    failNext: (operation, message) => {
      failures.set(operation, message);
    },
    guests,
    health: async () => ({ findings: [] }),
    leaveBehind: (slot, leftover) => {
      leftovers.set(slot.name, [...(leftovers.get(slot.name) ?? []), leftover]);
    },
    list: async () => [...guests.values()].map(({ spec }) => ({ driver: id, name: spec.name, pool: spec.pool })),
    async *logs(slot, limit): AsyncIterable<LogChunk> {
      const { logs, spec } = guest(slot);
      if (spec.secretBearing) return;
      for (const text of logs) yield { file: "Runner.log", text: text.slice(0, limit.bytes) };
    },
    runJit: async (slot, jit) => {
      enter("runJit", slot.name);
      const target = guest(slot);
      if (target.state.kind !== "running") throw new Error(`Guest ${slot.name} is ${target.state.kind}`);
      target.jit = jit;
      target.state = { busy: false, kind: "runner-alive" };
    },
    start: async (slot) => {
      enter("start", slot.name);
      guest(slot).state = { kind: "running" };
    },
    state: async (slot) => guests.get(slot.name)?.state ?? { kind: "gone" },
    verifyGone: async (slot) => ({
      checked: CHECKED,
      leftovers: [...(guests.has(slot.name) ? ["guest"] : []), ...(leftovers.get(slot.name) ?? [])],
    }),
  };
}
