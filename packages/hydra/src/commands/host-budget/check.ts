import { availableParallelism } from "node:os";
import { color, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { cpuLimit, type FitFinding, fleetFindings, gib, HOST_CLASSES, type HostBudget } from "../../host";
import { budgetPath, readBudgetOrExit } from "../host/budget-file";
import { budgetArgs } from "./print";

export type BudgetCheck = {
  budget: HostBudget;
  cores: number;
  cpuLimit: number;
  findings: FitFinding[];
  fleet?: string;
  ok: boolean;
  path: string;
  pools: string[];
};

export const hostBudgetCheck = defineCommand({
  name: "check",
  description: "Check the host budget, and that this home's pools fit its fleet's share",
  args: budgetArgs,
  json: true,
  examples: ["hydra host-budget check", "hydra host-budget check --budget /etc/hydra/host.json --json"],
  run: async (ctx) => {
    const path = budgetPath(ctx.args.budget);
    const budget = readBudgetOrExit(path);
    const cores = availableParallelism();
    const fleet = ctx.config.get("fleet")?.id;
    const pools = fleet === undefined ? {} : (ctx.config.get("pools") ?? {});
    const findings = fleet === undefined ? [] : fleetFindings(budget, fleet, pools, cores);
    const errors = findings.filter((finding) => finding.level === "error").length;
    const check: BudgetCheck = {
      budget,
      cores,
      cpuLimit: cpuLimit(budget, cores),
      findings,
      ...(fleet === undefined ? {} : { fleet }),
      ok: errors === 0,
      path,
      pools: Object.keys(pools),
    };
    if (!ctx.json) log.info(checkText(check));
    ctx.output.result(check);

    if (check.ok) return;
    throw new Exit(`${errors} pool${errors === 1 ? "" : "s"} cannot run within the host budget`);
  },
});

function checkText(check: BudgetCheck): string {
  return [
    `${color.green("✓")} ${check.path}`,
    ...summary(check),
    "",
    check.fleet === undefined
      ? color.dim("config.json names no fleet, so no pools were checked")
      : `${color.bold("Pools")} of fleet ${check.fleet}: ${check.pools.length}`,
    ...check.findings.map((finding) =>
      finding.level === "error" ? `${color.red("✗")} ${finding.detail}` : `${color.yellow("!")} ${finding.detail}`,
    ),
  ].join("\n");
}

function summary({ budget, cores, cpuLimit: cpus }: BudgetCheck): string[] {
  const { disk } = budget;
  return [
    `${color.bold("Budget")}  ${gib(budget.memoryMiB)} of memory · ${cpus} vCPU on this host's ${cores} cores · ${budget.macosVmCap} macOS VMs`,
    `${color.bold("Live")}  ${gib(budget.freeMemoryReserveMiB)} free memory kept · load below ${budget.loadFactor} per core · disk on ${disk.path}: warn ${disk.warnGiB}, low ${disk.lowGiB}, critical ${disk.criticalGiB} GiB`,
    ...Object.entries(budget.fleets).map(([id, fleet]) => {
      const ceilings = HOST_CLASSES.flatMap((hostClass) =>
        fleet.ceilings[hostClass] === undefined ? [] : [`${hostClass} ${fleet.ceilings[hostClass]}`],
      );
      const range = fleet.guestRange ? ` · guests in ${fleet.guestRange}` : "";
      return `${color.bold(id)}  account ${fleet.account} · weight ${fleet.weight} · highest priority ${fleet.maxPriority} · ${ceilings.join(", ")}${range}`;
    }),
  ];
}
