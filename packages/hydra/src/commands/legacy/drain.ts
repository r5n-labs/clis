import { args, color, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { moveRunnerToGroup } from "../../github";
import { checkConsentArgs, consentArgs, consented, groupArg } from "../../legacy/consent";
import { type DrainGroup, openDrainGroup, orgTarget, readDrainGroups } from "../../legacy/drain-group";
import { actionLine, leaveLine } from "../../legacy/format";
import { isOwn, type LegacyScope, type OwnRunner, openFleet } from "../../legacy/inventory";
import { guarded } from "../../reconcile/fleet";

const drainArgs = args({ ...consentArgs, ...groupArg });

type DrainCtx = Ctx<typeof drainArgs>;

type Move = { id: number; runner: OwnRunner };

const MOVE_HINT = "Runners reported as moved stay drained; run hydra legacy drain again to finish";

export class LegacyDrainCommand extends BaseCommand {
  name = "drain";
  description = "Move a 0.x fleet's runners into a runner group no repository can use";
  args = drainArgs;

  async execute(ctx: DrainCtx) {
    validateKnownArgs(ctx.args, drainArgs, "Run 'hydra legacy drain --help' for supported options");
    checkConsentArgs(ctx.args);
    const { group: groupName, dryRun } = ctx.args;
    const { github, inventory } = await openFleet(ctx.config);
    const groups = await readDrainGroups(github, inventory.scopes, groupName);

    const moves = new Map<LegacyScope, Move[]>();
    const lines: string[] = [];
    for (const runner of inventory.runners) {
      if (!isOwn(runner)) {
        lines.push(leaveLine(runner, runner.refusal ?? "config.json does not record it"));
        continue;
      }
      if (!runner.github) {
        lines.push(leaveLine(runner, "not registered on GitHub"));
        continue;
      }
      if (!orgTarget(runner.scope.target)) {
        lines.push(
          leaveLine(runner, "repository runners have no runner groups; stop it with hydra legacy halt once idle"),
        );
        continue;
      }
      if (groups.get(runner.scope.key)?.members.has(runner.github.id)) {
        lines.push(actionLine(color.dim("drained"), runner, `already in ${groupName}`));
        continue;
      }
      moves.set(runner.scope, [...(moves.get(runner.scope) ?? []), { id: runner.github.id, runner }]);
      const busy = runner.github.busy ? "busy, its job keeps running" : "idle";
      lines.push(actionLine(color.yellow(dryRun ? "would move" : "move"), runner, `id ${runner.github.id} · ${busy}`));
    }
    for (const scope of moves.keys()) {
      if (!groups.has(scope.key)) lines.push(color.dim(`  ${dryRun ? "would create" : "create"} ${groupName}`));
    }
    log.info(lines.join("\n"));

    const total = [...moves.values()].reduce((sum, list) => sum + list.length, 0);
    if (total === 0) {
      log.info(color.dim("Nothing to drain."));
      return;
    }
    if (dryRun) {
      log.info(
        `Would move ${total} runner(s) into ${groupName}. Run ${color.green("hydra legacy drain --yes")} to move them.`,
      );
      return;
    }
    if (!(await consented(ctx.args, `Move ${total} runner(s) into ${groupName}?`))) return;

    let moved = 0;
    for (const [scope, list] of moves) {
      const target = orgTarget(scope.target);
      if (!target) continue;
      const group: DrainGroup = groups.get(scope.key) ?? (await openDrainGroup(github, target, groupName));
      for (const { id, runner } of list) {
        await guarded(github, target, MOVE_HINT, () => moveRunnerToGroup(github.client, target.org, group.group, id));
        moved++;
        log.info(`${runner.name} · id ${id} · ${color.green(`moved into ${group.group.name}`)}`);
      }
    }
    log.info(
      `${color.green("Drained")} ${moved} runner(s). They take no new jobs; run ${color.green("hydra legacy stop --wait")} to stop them once their jobs finish.`,
    );
  }
}
