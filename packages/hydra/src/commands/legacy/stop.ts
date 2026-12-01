import { args, color, Exit, log, UsageError } from "@r5n/cli-core";
import { checkConsentArgs, consentArgs, consented } from "../../consent";
import { defineCommand } from "../../define-command";
import { type GitHubConnection, getRunner } from "../../github";
import { groupArg } from "../../legacy/consent";
import { type DrainGroup, isDrained, orgTarget, readDrainGroup, readDrainGroups } from "../../legacy/drain-group";
import { actionLine, leaveLine, processHint, processText } from "../../legacy/format";
import { isOwn, type LegacyRunner, type OwnRunner, openFleet, refreshProcess } from "../../legacy/inventory";
import { stopRunnerProcesses } from "../../providers/processes";
import { guarded } from "../../reconcile/fleet";

const stopArgs = args({
  ...consentArgs,
  ...groupArg,
  interval: { default: 15, description: "Seconds between checks while waiting", type: "number" },
  timeout: { default: 60, description: "Minutes to wait for busy runners", type: "number" },
  wait: { alias: "w", default: false, description: "Wait for busy runners to finish their jobs", type: "boolean" },
});

type Attempt = "busy" | "left" | "stopped";

const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const READ_HINT = "Nothing more was stopped; run hydra legacy stop again";

export const legacyStop = defineCommand({
  name: "stop",
  description: "Stop drained 0.x runners once GitHub and the host show them idle",
  args: stopArgs,
  json: true,
  examples: ["hydra legacy stop --dry-run", "hydra legacy stop --yes --wait"],
  run: async (ctx) => {
    checkConsentArgs(ctx.args);
    const { dryRun, group: groupName, interval, timeout, wait } = ctx.args;
    if (!(interval > 0) || !(timeout >= 0)) throw new UsageError("--interval must be above 0 and --timeout at least 0");
    const { github, inventory } = await openFleet(ctx.config);
    const groups = await readDrainGroups(github, inventory.scopes, groupName);

    const pending: OwnRunner[] = [];
    const lines: string[] = [];
    const result = {
      busy: [] as string[],
      dryRun,
      left: [] as string[],
      planned: [] as string[],
      stopped: [] as string[],
    };
    for (const runner of inventory.runners.filter((candidate) => candidate.process.kind !== "stopped")) {
      const reason = stopRefusal(runner, isDrained(groups, runner), groupName);
      if (reason || !isOwn(runner)) {
        if (runner.process.kind !== "stale") result.left.push(runner.name);
        lines.push(leaveLine(runner, reason ?? "config.json does not record it"));
        continue;
      }
      pending.push(runner);
      result.planned.push(runner.name);
      const state = runner.github?.busy || ("worker" in runner.process && runner.process.worker) ? "busy" : "idle";
      lines.push(
        actionLine(color.yellow(dryRun ? "would stop" : "stop"), runner, `${processText(runner.process)} · ${state}`),
      );
    }
    if (lines.length === 0) lines.push(color.dim("  No runner of this home is running."));
    log.info(lines.join("\n"));

    if (pending.length === 0) {
      ctx.output.result(result);
      return finish(result, wait);
    }
    if (dryRun) {
      log.info(`Would stop ${pending.length} runner(s), each only once it is idle.`);
      ctx.output.result(result);
      return;
    }
    if (!(await consented(ctx, `Stop ${pending.length} runner(s) once each is idle?`))) return;

    const deadline = Date.now() + timeout * SECONDS_PER_MINUTE * MS_PER_SECOND;
    let remaining = pending;
    while (true) {
      const next: OwnRunner[] = [];
      const current = await drainGroups(github, remaining, groupName);
      for (const runner of remaining) {
        const outcome = await attempt(github, runner, current.get(runner.scope.key));
        if (outcome === "busy") next.push(runner);
        else result[outcome].push(runner.name);
      }
      remaining = next;
      if (remaining.length === 0 || !wait || Date.now() + interval * MS_PER_SECOND > deadline) break;
      log.info(color.dim(`Waiting for ${remaining.length} busy runner(s)...`));
      await Bun.sleep(interval * MS_PER_SECOND);
    }

    for (const runner of remaining) {
      result.busy.push(runner.name);
      log.info(`${runner.name} · ${color.yellow("still busy, left running")}`);
    }
    ctx.output.result(result);
    finish(result, wait);
  },
});

async function drainGroups(github: GitHubConnection, runners: OwnRunner[], name: string) {
  const groups = new Map<string, DrainGroup | undefined>();
  for (const runner of runners) {
    const target = orgTarget(runner.scope.target);
    if (!target || groups.has(runner.scope.key)) continue;
    groups.set(runner.scope.key, await readDrainGroup(github, target, name));
  }
  return groups;
}

async function attempt(github: GitHubConnection, runner: OwnRunner, group: DrainGroup | undefined): Promise<Attempt> {
  const id = runner.github?.id;
  if (id === undefined || !group?.members.has(id)) {
    log.info(`${runner.name} · ${color.yellow("left running: it is no longer in the drain group")}`);
    return "left";
  }
  if (group.members.get(id)?.busy) return "busy";

  const current = await guarded(github, runner.scope.target, READ_HINT, () =>
    getRunner(github.client, runner.scope.target, id),
  );
  if (!current || current.name.toLowerCase() !== runner.github?.name.toLowerCase()) {
    log.info(`${runner.name} · ${color.yellow("left running: GitHub no longer lists it under this id and name")}`);
    return "left";
  }
  if (current.busy) return "busy";

  const state = await refreshProcess(runner);
  if (state.kind === "stopped") {
    log.info(`${runner.name} · already stopped`);
    return "stopped";
  }
  if (state.kind === "unproven" || state.kind === "stale") {
    log.info(`${runner.name} · ${color.yellow(`left running: ${processText(state)}`)}`);
    return "left";
  }
  if (state.worker) return "busy";

  if ((await stopRunnerProcesses(runner.directory, state.pid)) === "timeout") {
    log.info(`${runner.name} · ${color.yellow("did not stop in time; check it with hydra legacy inventory")}`);
    return "left";
  }
  log.info(`${runner.name} · ${color.green("stopped")}`);
  return "stopped";
}

function finish({ busy, left }: { busy: string[]; left: string[] }, wait: boolean): void {
  if (left.length + busy.length === 0) return;
  const hint =
    busy.length === 0
      ? "Check why they were left alone with hydra legacy inventory"
      : wait
        ? "Their jobs outlasted --timeout; run hydra legacy stop --wait again"
        : "Pass --wait to stop busy runners once their jobs finish";
  throw new Exit(`${left.length + busy.length} runner(s) are still running`, hint);
}

function stopRefusal(runner: LegacyRunner, drained: boolean, group: string): string | undefined {
  if (runner.refusal) return runner.refusal;
  if (runner.process.kind === "stale") return `${processText(runner.process)}; ${processHint(runner.process)}`;
  if (runner.process.kind === "unproven") return processText(runner.process);
  if (!runner.github) return "not registered on GitHub, so Hydra cannot prove it takes no jobs";
  if (runner.scope && !orgTarget(runner.scope.target)) {
    return "repository runners have no runner groups; stop it with hydra legacy halt once idle";
  }
  if (!drained) return `not in ${group}; run hydra legacy drain first`;
  return undefined;
}
