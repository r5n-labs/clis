import { NO_CEILING, type PoolConfig } from "../config/pools";
import { macosGuestCap } from "../drivers/select";
import { cpuLimit, effectivePriority } from "./admission";
import type { HostBudget, HostClass } from "./budget";

export const DEFAULT_POOL_PRIORITY = 50;

export type FitFinding = { detail: string; level: "error" | "warning" };

export function poolClass(pool: Pick<PoolConfig, "driver" | "guestOs">): HostClass {
  if (pool.driver === "native") return "native";
  return macosGuestCap(pool.driver, pool.guestOs) ? "macos-vm" : "linux";
}

export function fleetFindings(
  budget: HostBudget,
  fleetId: string,
  pools: Record<string, PoolConfig>,
  cores: number,
): FitFinding[] {
  const fleet = budget.fleets[fleetId];
  if (!fleet) return [{ detail: `The host budget has no fleet ${fleetId}`, level: "error" }];
  const cpus = cpuLimit(budget, cores);

  return Object.entries(pools).flatMap(([name, pool]): FitFinding[] => {
    const hostClass = poolClass(pool);
    const ceiling = fleet.ceilings[hostClass];
    if (ceiling === undefined) {
      return [
        { detail: `Pool ${name} needs ${hostClass} leases, which fleet ${fleetId} may not take`, level: "error" },
      ];
    }
    const findings: FitFinding[] = [];
    const { cpus: poolCpus, memoryMiB } = pool.resources;
    if (memoryMiB > budget.memoryMiB) {
      findings.push({
        detail: `Pool ${name} asks for ${memoryMiB} MiB, above the ${budget.memoryMiB} MiB budget`,
        level: "error",
      });
    }
    if (poolCpus > cpus) {
      findings.push({
        detail: `Pool ${name} asks for ${poolCpus} vCPU, above the ${cpus} vCPU this host commits`,
        level: "error",
      });
    }
    if (ceiling !== NO_CEILING && (pool.ceiling === NO_CEILING || pool.ceiling > ceiling)) {
      findings.push({
        detail: `Pool ${name} runs at most ${ceiling} at once: the fleet's ${hostClass} ceiling`,
        level: "warning",
      });
    }
    const priority = pool.priority ?? DEFAULT_POOL_PRIORITY;
    if (effectivePriority(fleet, priority) < priority) {
      findings.push({
        detail: `Pool ${name} waits at priority ${fleet.maxPriority}, the fleet's highest`,
        level: "warning",
      });
    }
    return findings;
  });
}
