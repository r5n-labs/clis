import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { args, color, Exit, log, UsageError } from "@r5n/cli-core";
import { checkConsentArgs, consentArgs, consented } from "../../consent";
import { defineCommand } from "../../define-command";
import { PID_FILE, pidFileState, processSnapshot } from "../../providers/processes";
import { adoptRunning } from "../../service/adopt";
import { loadService } from "../../service/control";
import { daemonPath, render } from "../../service/definition";
import { supervisorDirectory } from "../../supervisor/lock";
import { requireProfiles } from "../../utils";
import { planService } from "./plan";

export type ServiceInstallResult = {
  adopted: { id: string; profile: string }[];
  content: string;
  dryRun: boolean;
  installed: boolean;
  kind: string;
  label: string;
  path: string;
};

const PRIVATE_DIR = 0o700;
const DEFINITION_MODE = 0o644;
const INSTALL_HINT = 'Run "hydra service install --help" for usage.';

export const serviceInstall = defineCommand({
  name: "install",
  description: "Install the supervisor as a service of your own account, so runners come back after a reboot",
  tier: "advanced",
  args: args({
    ...consentArgs,
    daemon: {
      default: false,
      description: "With --dry-run, print a macOS LaunchDaemon that starts at boot, for you to install as root",
      type: "boolean",
    },
  }),
  json: true,
  examples: [
    "hydra service install --dry-run",
    "hydra service install --yes",
    "hydra service install --dry-run --daemon > org.r5nlabs.hydra.plist",
  ],
  run: async (ctx) => {
    checkConsentArgs(ctx.args);
    if (ctx.args.daemon && !ctx.args.dryRun) throw new UsageError("--daemon needs --dry-run", INSTALL_HINT);
    requireProfiles(ctx.config);
    const plan = planService(ctx.config);
    if (ctx.args.daemon && plan.kind !== "launchd") {
      throw new UsageError(
        "--daemon prints a macOS LaunchDaemon",
        "On Linux, hydra service install writes a systemd user unit",
      );
    }
    const result: ServiceInstallResult = {
      adopted: [],
      content: render(plan.kind, plan.definition, { daemon: ctx.args.daemon }),
      dryRun: ctx.args.dryRun,
      installed: false,
      kind: plan.kind,
      label: plan.definition.label,
      path: ctx.args.daemon ? daemonPath(plan.definition.label) : plan.placement.path,
    };

    if (ctx.args.dryRun) {
      log.info(color.dim(`Would write ${result.path}${ctx.args.daemon ? "" : " and load it"}`), {
        output: process.stderr,
      });
      ctx.output.result(result, (dry) => dry.content.trimEnd());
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
    await writeFile(plan.placement.path, result.content, { mode: DEFINITION_MODE });
    result.adopted = await adoptRunning(ctx.config);
    await loadService(plan.target);
    result.installed = true;

    if (!ctx.json) log.info(installedText(result));
    ctx.output.result(result);
  },
});

function installedText(result: ServiceInstallResult): string {
  const lines = [`${color.green("Installed")} ${result.path}`];
  if (result.adopted.length > 0) {
    lines.push(`The supervisor now keeps ${result.adopted.length} runner(s) running that were already running.`);
  }
  lines.push(
    color.dim(
      result.kind === "systemd"
        ? "To start at boot without a login, run once as root: loginctl enable-linger <user>"
        : "It starts when this account logs in; for boot without a login use hydra service install --dry-run --daemon.",
    ),
  );
  return lines.join("\n");
}
