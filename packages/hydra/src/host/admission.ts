import { NO_CEILING } from "../config/pools";
import type { FleetBudget, HostBudget } from "./budget";
import type { Lease, LeaseRequest } from "./leases";
import { diskState, type LiveReading } from "./live";

export type Waiting = { fleet: string; request: LeaseRequest; seq: number };

export type HoldScope = "own" | "shared";

export type Hold = { reason: string; scope: HoldScope };

export type Totals = { cpus: number; leases: number; macosVms: number; memoryMiB: number };

export type AdmissionState = { budget: HostBudget; leases: readonly Lease[]; live: LiveReading; now: number };

export type Grant = { lease: Lease; seq: number };

export type AdmissionPass = { granted: Grant[]; held: Map<number, Hold> };

export const LIVE_SETTLE_MS = 60_000;

const LOW_DISK_SHARE = 0.5;
const MIB_PER_GIB = 1024;

export function totals(leases: readonly LeaseRequest[]): Totals {
  return leases.reduce<Totals>(
    (sum, lease) => ({
      cpus: sum.cpus + lease.cpus,
      leases: sum.leases + 1,
      macosVms: sum.macosVms + (lease.class === "macos-vm" ? 1 : 0),
      memoryMiB: sum.memoryMiB + lease.memoryMiB,
    }),
    { cpus: 0, leases: 0, macosVms: 0, memoryMiB: 0 },
  );
}

export function cpuLimit(budget: HostBudget, cores: number): number {
  return Math.floor(cores * budget.cpuCommitRatio);
}

export function effectivePriority(fleet: FleetBudget, priority: number): number {
  return Math.min(priority, fleet.maxPriority);
}

export function refusal(fleetId: string, request: LeaseRequest, budget: HostBudget, cores: number): string | undefined {
  const fleet = budget.fleets[fleetId];
  if (!fleet) return `the host budget has no fleet ${fleetId}`;
  if (fleet.ceilings[request.class] === undefined) {
    return `the host budget lets fleet ${fleetId} lease no ${request.class} guests`;
  }
  if (request.memoryMiB > budget.memoryMiB) {
    return `${gib(request.memoryMiB)} of memory is more than the host's whole budget of ${gib(budget.memoryMiB)}`;
  }
  const cpus = cpuLimit(budget, cores);
  if (request.cpus > cpus) return `${request.cpus} vCPU is more than the ${cpus} vCPU the host commits in all`;
  return undefined;
}

export function holdFor(waiting: Waiting, state: AdmissionState): Hold | undefined {
  const { budget, leases, live, now } = state;
  const { fleet: fleetId, request } = waiting;
  const fleet = budget.fleets[fleetId] as FleetBudget;
  const disk = diskState(live.diskFreeGiB, budget.disk);
  const all = totals(leases);

  if (disk === "critical") return own(`free disk space is critical (${live.diskFreeGiB.toFixed(0)} GiB)`);
  if (disk === "low" && request.class === "macos-vm") {
    return own(`free disk space is low (${live.diskFreeGiB.toFixed(0)} GiB), which stops new macOS VMs`);
  }
  const ceiling = fleet.ceilings[request.class] ?? 0;
  const running = leases.filter((lease) => lease.fleet === fleetId && lease.class === request.class).length;
  if (ceiling !== NO_CEILING && running >= ceiling)
    return own(`the fleet holds its ${request.class} ceiling of ${ceiling}`);
  if (request.class === "macos-vm" && all.macosVms >= budget.macosVmCap) {
    return own(`the host runs its ${budget.macosVmCap} macOS VMs`);
  }

  const share = disk === "low" ? LOW_DISK_SHARE : 1;
  const lowNote = disk === "low" ? ", halved while free disk space is low" : "";
  const memoryBudget = Math.floor(budget.memoryMiB * share);
  if (all.memoryMiB + request.memoryMiB > memoryBudget) {
    return shared(`committed memory ${gib(all.memoryMiB)} of ${gib(memoryBudget)}${lowNote}`);
  }
  const cpus = Math.floor(cpuLimit(budget, live.cores) * share);
  if (all.cpus + request.cpus > cpus) return shared(`committed vCPU ${all.cpus} of ${cpus}${lowNote}`);
  if (live.pressure !== "normal") return shared(`the kernel reports ${live.pressure} memory pressure`);
  const settling = leases
    .filter((lease) => lease.origin === "granted" && now - Date.parse(lease.grantedAt) < LIVE_SETTLE_MS)
    .reduce((sum, lease) => sum + lease.memoryMiB, 0);
  const free = live.freeMemoryMiB - budget.freeMemoryReserveMiB - settling;
  if (free < request.memoryMiB) return shared(`free memory ${gib(Math.max(free, 0))} after the reserve`);
  const loadLimit = live.cores * budget.loadFactor;
  if (live.load1 >= loadLimit) return shared(`load average ${live.load1.toFixed(2)} of ${loadLimit.toFixed(2)}`);
  if (live.diskFreeGiB - request.diskGiB < budget.disk.criticalGiB) {
    return shared(`${request.diskGiB} GiB of disk would take free space below ${budget.disk.criticalGiB} GiB`);
  }
  return undefined;
}

export function orderWaiting(waiting: readonly Waiting[], budget: HostBudget, leases: readonly Lease[]): Waiting[] {
  const rank = (entry: Waiting) => {
    const fleet = budget.fleets[entry.fleet] as FleetBudget;
    const priority = effectivePriority(fleet, entry.request.priority);
    const running = leases.filter(
      (lease) => lease.fleet === entry.fleet && effectivePriority(fleet, lease.priority) === priority,
    ).length;
    return { priority, share: running / fleet.weight };
  };
  const ranks = new Map(waiting.map((entry) => [entry.seq, rank(entry)]));
  return [...waiting].sort((a, b) => {
    const left = ranks.get(a.seq) as ReturnType<typeof rank>;
    const right = ranks.get(b.seq) as ReturnType<typeof rank>;
    return right.priority - left.priority || left.share - right.share || a.seq - b.seq;
  });
}

export function admit(
  waiting: readonly Waiting[],
  state: AdmissionState,
  refill?: (granted: Waiting) => Waiting | undefined,
): AdmissionPass {
  const leases = [...state.leases];
  const granted: Grant[] = [];
  const held = new Map<number, Hold>();
  let open = [...waiting];

  for (let progressed = true; progressed && open.length > 0; ) {
    progressed = false;
    held.clear();
    const ordered = orderWaiting(open, state.budget, leases);
    for (const [index, entry] of ordered.entries()) {
      const hold = holdFor(entry, { ...state, leases });
      if (!hold) {
        const lease = toLease(entry, state.now);
        leases.push(lease);
        granted.push({ lease, seq: entry.seq });
        open = open.filter((other) => other.seq !== entry.seq);
        const next = refill?.(entry);
        if (next) open.push(next);
        progressed = true;
        break;
      }
      held.set(entry.seq, hold);
      if (hold.scope === "own") continue;
      for (const behind of ordered.slice(index + 1)) {
        const ahead = behind.fleet === entry.fleet ? entry.request.slot : "another fleet's request";
        held.set(behind.seq, { reason: `behind ${ahead}, which waits for ${hold.reason}`, scope: "shared" });
      }
      return { granted, held };
    }
  }
  return { granted, held };
}

function toLease(entry: Waiting, now: number): Lease {
  return { ...entry.request, fleet: entry.fleet, grantedAt: new Date(now).toISOString(), origin: "granted" };
}

function own(reason: string): Hold {
  return { reason, scope: "own" };
}

function shared(reason: string): Hold {
  return { reason, scope: "shared" };
}

export function gib(mib: number): string {
  return `${(mib / MIB_PER_GIB).toFixed(1)} GiB`;
}
