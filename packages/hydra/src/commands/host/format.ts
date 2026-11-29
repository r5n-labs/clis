import { color } from "@r5n/cli-core";
import {
  gib,
  HOST_CLASSES,
  type HostStatus,
  type Lease,
  type PoolOffer,
  type Totals,
  type WaitingStatus,
} from "../../host";

export function statusLines(socket: string, status: HostStatus): string[] {
  const { budget, committed, fleet, live } = status;
  const ceilings = HOST_CLASSES.flatMap((hostClass) => {
    const ceiling = fleet.ceilings[hostClass];
    return ceiling === undefined ? [] : [`${hostClass} ${ceiling}`];
  });
  return [
    `${color.bold("Host daemon")}  ${socket}`,
    `${color.bold("Budget")}  memory ${gib(committed.memoryMiB)} of ${gib(budget.memoryMiB)} · vCPU ${committed.cpus} of ${budget.cpus} · macOS VMs ${committed.macosVms} of ${budget.macosVmCap}`,
    `${color.bold("Live")}  ${live.pressure} memory pressure · ${gib(live.freeMemoryMiB)} free and inactive · load ${live.load1.toFixed(2)} on ${live.cores} cores · ${live.diskFreeGiB.toFixed(0)} GiB disk free (${status.disk})`,
    `${color.bold("Fleet")}  ${fleet.id} · weight ${fleet.weight} · highest priority ${fleet.maxPriority} · ceilings ${ceilings.join(", ")}${fleet.reported ? "" : color.dim(" · has not reported its slots since the daemon started")}`,
    "",
    `${color.bold(`Leases (${status.leases.length})`)}`,
    ...(status.leases.length === 0 ? [color.dim("  none")] : status.leases.map(leaseLine)),
    "",
    `${color.bold(`Waiting (${status.waiting.length})`)}`,
    ...(status.waiting.length === 0 ? [color.dim("  none")] : status.waiting.map(waitingLine)),
    "",
    `${color.bold(`Offers (${status.offers.length})`)}`,
    ...(status.offers.length === 0 ? [color.dim("  no scale-set pool has asked")] : status.offers.map(offerLine)),
    "",
    `${color.bold("Other fleets")}  ${totalsLine(status.others)}`,
  ];
}

function leaseLine(lease: Lease): string {
  const origin = lease.origin === "adopted" ? " · adopted from a report" : "";
  return `  ${lease.slot}  ${lease.pool} · ${lease.class} · ${lease.cpus} vCPU · ${gib(lease.memoryMiB)} · ${lease.diskGiB} GiB disk · since ${lease.grantedAt}${origin}`;
}

function waitingLine(entry: WaitingStatus): string {
  const hold = entry.hold ? color.dim(` · waits for ${entry.hold}`) : "";
  return `  ${entry.slot}  ${entry.pool} · ${entry.class} · since ${entry.since}${hold}`;
}

function offerLine(entry: PoolOffer): string {
  const share = entry.active ? "shares the headroom" : color.dim("no recent demand, so one slot at most");
  return `  ${entry.pool}  ${entry.offer} more · ${share}`;
}

function totalsLine(totals: Totals): string {
  if (totals.leases === 0) return color.dim("no leases");
  return `${totals.leases} lease${totals.leases === 1 ? "" : "s"} · ${totals.cpus} vCPU · ${gib(totals.memoryMiB)} · ${totals.macosVms} macOS VMs`;
}
