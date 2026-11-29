import { availableParallelism } from "node:os";
import { color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { cpuLimit, fleetFindings, gib, HOST_CLASSES, type HostBudget } from "../../host";
import { budgetPath, readBudgetOrExit } from "../host/budget-file";
import { budgetArgs } from "./print";

type CheckCtx = Ctx<typeof budgetArgs>;

export class HostBudgetCheckCommand extends BaseCommand {
  name = "check";
  description = "Check the host budget, and that this home's pools fit its fleet's share";
  args = budgetArgs;

  async execute(ctx: CheckCtx) {
    validateKnownArgs(ctx.args, budgetArgs, "Run 'hydra host-budget check --help' for supported options");
    const path = budgetPath(ctx.args.budget);
    const budget = readBudgetOrExit(path);
    const cores = availableParallelism();
    const lines = [`${color.green("✓")} ${path}`, ...summary(budget, cores)];

    const fleet = ctx.config.get("fleet");
    const pools = ctx.config.get("pools") ?? {};
    const findings = fleet ? fleetFindings(budget, fleet.id, pools, cores) : [];
    lines.push(
      "",
      fleet
        ? `${color.bold("Pools")} of fleet ${fleet.id}: ${Object.keys(pools).length}`
        : color.dim("config.json names no fleet, so no pools were checked"),
      ...findings.map((finding) =>
        finding.level === "error" ? `${color.red("✗")} ${finding.detail}` : `${color.yellow("!")} ${finding.detail}`,
      ),
    );
    log.info(lines.join("\n"));

    const errors = findings.filter((finding) => finding.level === "error").length;
    if (errors > 0) throw new Exit(`${errors} pool${errors === 1 ? "" : "s"} cannot run within the host budget`);
  }
}

function summary(budget: HostBudget, cores: number): string[] {
  const { disk } = budget;
  return [
    `${color.bold("Budget")}  ${gib(budget.memoryMiB)} of memory · ${cpuLimit(budget, cores)} vCPU on this host's ${cores} cores · ${budget.macosVmCap} macOS VMs`,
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
