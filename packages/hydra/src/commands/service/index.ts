import { existsSync } from "node:fs";
import { color, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { createProvider } from "../../providers";
import { pidFileState, processSnapshot } from "../../providers/processes";
import { isLoaded } from "../../service/control";
import { supervisorDirectory } from "../../supervisor/lock";
import { requireProfiles } from "../../utils";
import { serviceInstall } from "./install";
import { planService } from "./plan";
import { serviceUninstall } from "./uninstall";

export type ServiceStatusResult = {
  installed: boolean;
  kind: string;
  label: string;
  loaded: boolean;
  path: string;
  runners: { down: string[]; stopped: number; undecided: number; up: number };
  supervisor: { pid?: number; running: boolean };
};

export const service = defineCommand({
  name: "service",
  description: "Show whether the supervisor service is installed and runs, and which wanted runners are down",
  tier: "advanced",
  subcommands: [serviceInstall, serviceUninstall],
  json: true,
  examples: ["hydra service", "hydra service --json", "hydra service install --dry-run"],
  run: async (ctx) => {
    const profiles = requireProfiles(ctx.config);
    const plan = planService(ctx.config);
    const supervisor = await pidFileState(supervisorDirectory(plan.home), await processSnapshot());
    const entries = ctx.config.get("runners") ?? [];
    const result: ServiceStatusResult = {
      installed: existsSync(plan.placement.path),
      kind: plan.kind,
      label: plan.definition.label,
      loaded: await isLoaded(plan.target),
      path: plan.placement.path,
      runners: {
        down: [],
        stopped: entries.filter((entry) => entry.desired === "stopped").length,
        undecided: entries.filter((entry) => entry.desired === undefined).length,
        up: 0,
      },
      supervisor: supervisor.kind === "alive" ? { pid: supervisor.pid, running: true } : { running: false },
    };

    for (const [name, profile] of Object.entries(profiles)) {
      const wanted = new Set(
        entries.filter((entry) => entry.profile === name && entry.desired === "running").map((entry) => entry.id),
      );
      if (wanted.size === 0) continue;
      const running = new Set(
        (await createProvider(profile, ctx.config).list())
          .filter((runner) => runner.status === "running")
          .map((runner) => runner.id),
      );
      const down = [...wanted].filter((id) => !running.has(id));
      result.runners.up += wanted.size - down.length;
      result.runners.down.push(...down.map((id) => `${name}/${id}`));
    }

    if (!ctx.json) log.info(renderStatus(result));
    ctx.output.result(result);
  },
});

function renderStatus(result: ServiceStatusResult): string {
  const { down, stopped, undecided, up } = result.runners;
  const installed = result.installed ? "installed" : color.yellow("not installed");
  const loaded = result.loaded ? "loaded" : color.yellow("not loaded");
  const supervisor = result.supervisor.running ? `running, pid ${result.supervisor.pid}` : color.yellow("not running");
  const downNames = down.length > 0 ? ` (${down.join(", ")})` : "";
  return [
    `${color.bold("Service")} ${result.label} (${result.kind}) ${installed}, ${loaded}`,
    `${color.bold("Supervisor")} ${supervisor}`,
    `${color.bold("Runners")} ${up} up, ${down.length} down${downNames}, ${stopped} stopped on purpose, ${undecided} never started`,
  ].join("\n");
}
