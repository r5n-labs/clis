import { readdir, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { args, color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { type GitHubConnection, getRunner } from "../../github";
import { checkConsentArgs, consentArgs, consented } from "../../legacy/consent";
import { actionLine, leaveLine, processText } from "../../legacy/format";
import { isOwn, type OwnRunner, openFleet, refreshProcess } from "../../legacy/inventory";
import { runnerEntries, unexpectedEntries } from "../../legacy/layout";
import { guarded } from "../../reconcile/fleet";

const wipeArgs = args({ ...consentArgs });

type WipeCtx = Ctx<typeof wipeArgs>;

const READ_HINT = "Nothing more was wiped; run hydra legacy wipe again";

export class LegacyWipeCommand extends BaseCommand {
  name = "wipe";
  description = "Delete the directories and records of stopped, deregistered 0.x runners";
  args = wipeArgs;

  async execute(ctx: WipeCtx) {
    validateKnownArgs(ctx.args, wipeArgs, "Run 'hydra legacy wipe --help' for supported options");
    checkConsentArgs(ctx.args);
    const { github, inventory } = await openFleet(ctx.config);

    const plan: OwnRunner[] = [];
    const blocked: string[] = [];
    const lines: string[] = [];
    for (const runner of inventory.runners) {
      if (!isOwn(runner)) {
        lines.push(leaveLine(runner, runner.refusal ?? "config.json does not record it"));
      } else if (runner.github) {
        lines.push(
          leaveLine(runner, `registered on GitHub as id ${runner.github.id}; run hydra legacy deregister first`),
        );
      } else if (runner.process.kind !== "stopped") {
        lines.push(leaveLine(runner, `${processText(runner.process)}; run hydra legacy stop first`));
      } else {
        const unexpected = await unexpectedEntries(runner.directory);
        if (unexpected.length > 0) blocked.push(`  ${runner.name}: ${unexpected.join(", ")}`);
        plan.push(runner);
        lines.push(actionLine(color.red(ctx.args.dryRun ? "would wipe" : "wipe"), runner, runner.directory));
      }
    }
    log.info(lines.join("\n"));

    if (blocked.length > 0) {
      log.warn(color.yellow(["Unexpected entries in runner directories:", ...blocked].join("\n")));
      throw new Exit(
        "Not wiping: a runner directory holds entries a 0.x runner does not create",
        "Move those entries out of the runner directory, then run hydra legacy wipe again",
      );
    }
    if (plan.length === 0) {
      log.info(color.dim("Nothing to wipe."));
      return;
    }
    if (ctx.args.dryRun) {
      log.info(`Would wipe ${plan.length} runner(s). Run ${color.green("hydra legacy wipe --yes")} to do it.`);
      return;
    }
    if (!(await consented(ctx.args, `Delete ${plan.length} runner directory(ies) and their records?`))) return;

    let wiped = 0;
    for (const runner of plan) {
      const kept = await this.keepReason(github, runner);
      if (kept) {
        log.info(`${runner.name} · ${color.yellow(`kept: ${kept}`)}`);
        continue;
      }
      for (const name of runnerEntries(await readdir(runner.directory))) {
        await rm(join(runner.directory, name), { force: true, recursive: true });
      }
      await rmdir(runner.directory);
      ctx.config.set(
        "runners",
        (ctx.config.get("runners") ?? []).filter(
          (entry) => entry.id !== runner.entry.id || entry.profile !== runner.entry.profile,
        ),
      );
      wiped++;
      log.info(`${runner.name} · ${color.green("wiped")}`);
    }
    log.info(`${color.green("Wiped")} ${wiped} of ${plan.length} runner(s).`);
  }

  private async keepReason(github: GitHubConnection, runner: OwnRunner): Promise<string | undefined> {
    const state = await refreshProcess(runner);
    if (state.kind !== "stopped") return processText(state);
    const agentId = runner.registration?.agentId;
    if (agentId === undefined) return "its .runner file records no runner id";
    const registered = await guarded(github, runner.scope.target, READ_HINT, () =>
      getRunner(github.client, runner.scope.target, agentId),
    );
    if (registered) return `GitHub lists it again as id ${agentId}`;
    const unexpected = await unexpectedEntries(runner.directory);
    return unexpected.length > 0 ? `unexpected entries: ${unexpected.join(", ")}` : undefined;
  }
}
