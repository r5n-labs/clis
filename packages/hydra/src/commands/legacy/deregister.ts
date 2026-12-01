import { color, log } from "@r5n/cli-core";
import { checkConsentArgs, consentArgs, consented } from "../../consent";
import { defineCommand } from "../../define-command";
import { actionLine, leaveLine, processHint, processText } from "../../legacy/format";
import { isOwn, type OwnRunner, openFleet, refreshProcess } from "../../legacy/inventory";
import { deleteStaleRunner, type StaleOutcome } from "../../reconcile";

const DELETE_HINT = "Registrations reported as deleted stay deleted; run hydra legacy deregister again to finish";

const OUTCOME_TEXT: Record<StaleOutcome, string> = {
  busy: "kept: GitHub reports it busy",
  changed: "kept: GitHub no longer reports it offline and idle",
  deleted: "deregistered",
  gone: "already gone",
  renamed: "kept: GitHub lists it under another name now",
};

export const legacyDeregister = defineCommand({
  name: "deregister",
  description: "Delete the GitHub registrations of stopped 0.x runners by id",
  args: consentArgs,
  json: true,
  examples: ["hydra legacy deregister --dry-run", "hydra legacy deregister --yes"],
  run: async (ctx) => {
    checkConsentArgs(ctx.args);
    const { github, inventory } = await openFleet(ctx.config);

    const plan: OwnRunner[] = [];
    const lines: string[] = [];
    for (const runner of inventory.runners) {
      if (!isOwn(runner)) {
        lines.push(leaveLine(runner, runner.refusal ?? "config.json does not record it"));
      } else if (!runner.github) {
        lines.push(actionLine(color.dim("done"), runner, "not registered on GitHub"));
      } else if (runner.process.kind !== "stopped") {
        lines.push(leaveLine(runner, `${processText(runner.process)}; ${processHint(runner.process)}`));
      } else {
        plan.push(runner);
        const verb = color.red(ctx.args.dryRun ? "would deregister" : "deregister");
        lines.push(actionLine(verb, runner, `id ${runner.github.id} · ${runner.github.status}`));
      }
    }
    log.info(lines.join("\n"));

    const result = {
      deregistered: [] as string[],
      dryRun: ctx.args.dryRun,
      planned: plan.map((runner) => runner.name),
    };
    if (plan.length === 0) {
      log.info(color.dim("Nothing to deregister."));
      ctx.output.result(result);
      return;
    }
    if (ctx.args.dryRun) {
      log.info(
        `Would deregister ${plan.length} runner(s). Run ${color.green("hydra legacy deregister --yes")} to do it.`,
      );
      ctx.output.result(result);
      return;
    }
    if (!(await consented(ctx, `Delete ${plan.length} registration(s) from GitHub?`))) return;

    for (const runner of plan) {
      const state = await refreshProcess(runner);
      if (state.kind !== "stopped" || !runner.github) {
        log.info(`${runner.name} · ${color.yellow(`kept: ${processText(state)}`)}`);
        continue;
      }
      const outcome = await deleteStaleRunner(github, runner.scope.target, runner.github, DELETE_HINT);
      if (outcome === "deleted") result.deregistered.push(runner.name);
      const text = OUTCOME_TEXT[outcome];
      log.info(`${runner.name} · id ${runner.github.id} · ${outcome === "deleted" ? color.green(text) : text}`);
    }
    log.info(`${color.green("Deregistered")} ${result.deregistered.length} of ${plan.length} runner(s).`);
    ctx.output.result(result);
  },
});
