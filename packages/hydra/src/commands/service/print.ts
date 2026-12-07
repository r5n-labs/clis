import { args, Exit } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { daemonPath, render } from "../../service/definition";
import { requireProfiles } from "../../utils";
import { planService } from "./plan";

export type ServicePrintResult = { content: string; kind: string; label: string; path: string };

export const servicePrint = defineCommand({
  name: "print",
  description: "Print the service definition that keeps the supervisor running, without installing it",
  args: args({
    daemon: {
      default: false,
      description: "Print a LaunchDaemon that starts at boot, for you to review and install as root (macOS)",
      type: "boolean",
    },
  }),
  json: true,
  examples: ["hydra service print", "hydra service print --daemon > org.r5nlabs.hydra.plist"],
  run: async (ctx) => {
    requireProfiles(ctx.config);
    const plan = planService(ctx.config);
    if (ctx.args.daemon && plan.kind !== "launchd") {
      throw new Exit(
        "--daemon prints a macOS LaunchDaemon",
        "On Linux, hydra service install writes a systemd user unit",
      );
    }
    const content = render(plan.kind, plan.definition, { daemon: ctx.args.daemon });
    ctx.output.result<ServicePrintResult>(
      {
        content,
        kind: plan.kind,
        label: plan.definition.label,
        path: ctx.args.daemon ? daemonPath(plan.definition.label) : plan.placement.path,
      },
      (result) => result.content.trimEnd(),
    );
  },
});
