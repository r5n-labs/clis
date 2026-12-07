import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { color, Exit, log } from "@r5n/cli-core";
import { checkConsentArgs, consentArgs, consented } from "../../consent";
import { defineCommand } from "../../define-command";
import { PID_FILE, pidFileState, processSnapshot } from "../../providers/processes";
import { adoptRunning } from "../../service/adopt";
import { loadService } from "../../service/control";
import { render } from "../../service/definition";
import { supervisorDirectory } from "../../supervisor/lock";
import { requireProfiles } from "../../utils";
import { planService } from "./plan";

export type ServiceInstallResult = {
  adopted: { id: string; profile: string }[];
  dryRun: boolean;
  installed: boolean;
  kind: string;
  label: string;
  path: string;
};

const PRIVATE_DIR = 0o700;
const DEFINITION_MODE = 0o644;

export const serviceInstall = defineCommand({
  name: "install",
  description: "Install the supervisor as a service of your own account, so runners come back after a reboot",
  args: consentArgs,
  json: true,
  examples: ["hydra service install --dry-run", "hydra service install --yes"],
  run: async (ctx) => {
    checkConsentArgs(ctx.args);
    requireProfiles(ctx.config);
    const plan = planService(ctx.config);
    const result: ServiceInstallResult = {
      adopted: [],
      dryRun: ctx.args.dryRun,
      installed: false,
      kind: plan.kind,
      label: plan.definition.label,
      path: plan.placement.path,
    };

    if (ctx.args.dryRun) {
      log.info(`Would write ${plan.placement.path} and load it:\n${render(plan.kind, plan.definition).trimEnd()}`);
      ctx.output.result(result);
      return;
    }
    const running = await pidFileState(supervisorDirectory(plan.home), await processSnapshot());
    if (running.kind === "alive") {
      throw new Exit(
        `A supervisor already runs for ${plan.home} (pid ${running.pid})`,
        `Stop it, then run hydra service install again; its ${PID_FILE} file is in ${supervisorDirectory(plan.home)}`,
        undefined,
        { tag: "SupervisorRunning" },
      );
    }
    if (!(await consented(ctx, `Install ${plan.placement.path} and start the supervisor?`))) return;

    await mkdir(supervisorDirectory(plan.home), { mode: PRIVATE_DIR, recursive: true });
    await mkdir(dirname(plan.placement.path), { recursive: true });
    await writeFile(plan.placement.path, render(plan.kind, plan.definition), { mode: DEFINITION_MODE });
    result.adopted = await adoptRunning(ctx.config);
    await loadService(plan.target);
    result.installed = true;

    log.info(`${color.green("Installed")} ${plan.placement.path}`);
    if (result.adopted.length > 0) {
      log.info(`The supervisor now keeps ${result.adopted.length} runner(s) running that were already running.`);
    }
    if (plan.kind === "systemd") {
      log.info(color.dim("To start at boot without a login, run once as root: loginctl enable-linger <user>"));
    } else {
      log.info(
        color.dim("It starts when this account logs in; for boot without a login use hydra service print --daemon."),
      );
    }
    ctx.output.result(result);
  },
});
