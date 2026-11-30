import { readdir, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { args, type ConfigManager, color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { type GitHubConnection, getRunner } from "../../github";
import { checkConsentArgs, consentArgs, consented } from "../../legacy/consent";
import { actionLine, leaveLine, processHint, processText } from "../../legacy/format";
import {
  directoryKind,
  isLeftoverRecord,
  isOwn,
  type LeftoverRecord,
  listedRegistration,
  type OwnRunner,
  openFleet,
  refreshProcess,
} from "../../legacy/inventory";
import { runnerEntries, unexpectedEntries } from "../../legacy/layout";
import { RUNNER_FILE } from "../../providers";
import { guarded } from "../../reconcile/fleet";
import type { HydraConfig, RunnerEntry } from "../../types";

const wipeArgs = args({ ...consentArgs });

type WipeCtx = Ctx<typeof wipeArgs>;

const READ_HINT = "Nothing more was wiped; run hydra legacy wipe again";
const RETRY_HINT = "Its .runner file is kept; fix the cause, then run hydra legacy wipe again";
const RECORD_HINT = "Delete what is left of the directory, then run hydra legacy wipe again to drop its record";
const CLEAR_PASSES = 2;

export class LegacyWipeCommand extends BaseCommand {
  name = "wipe";
  description = "Delete the directories and records of stopped, deregistered 0.x runners";
  args = wipeArgs;

  async execute(ctx: WipeCtx) {
    validateKnownArgs(ctx.args, wipeArgs, "Run 'hydra legacy wipe --help' for supported options");
    checkConsentArgs(ctx.args);
    const { github, inventory } = await openFleet(ctx.config);
    const verb = (action: string) => color.red(ctx.args.dryRun ? `would ${action}` : action);

    const plan: OwnRunner[] = [];
    const records: LeftoverRecord[] = [];
    const blocked: string[] = [];
    const lines: string[] = [];
    for (const runner of inventory.runners) {
      if (isLeftoverRecord(runner)) {
        const listed = listedRegistration(runner);
        if (listed) {
          lines.push(
            leaveLine(runner, `its directory is missing but GitHub lists id ${listed.id}; run hydra legacy reconcile`),
          );
          continue;
        }
        records.push(runner);
        lines.push(actionLine(verb("drop"), runner, "its directory is missing, so only its record is left"));
      } else if (!isOwn(runner)) {
        lines.push(leaveLine(runner, runner.refusal ?? "config.json does not record it"));
      } else if (runner.github) {
        lines.push(
          leaveLine(runner, `registered on GitHub as id ${runner.github.id}; run hydra legacy deregister first`),
        );
      } else if (runner.process.kind !== "stopped") {
        lines.push(leaveLine(runner, `${processText(runner.process)}; ${processHint(runner.process)}`));
      } else {
        const unexpected = await fsStep(runner, RETRY_HINT, () => unexpectedEntries(runner.directory));
        if (unexpected.length > 0) blocked.push(`  ${runner.name}: ${unexpected.join(", ")}`);
        plan.push(runner);
        lines.push(actionLine(verb("wipe"), runner, runner.directory));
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
    const total = plan.length + records.length;
    if (total === 0) {
      log.info(color.dim("Nothing to wipe."));
      return;
    }
    if (ctx.args.dryRun) {
      log.info(`Would wipe ${total} runner(s). Run ${color.green("hydra legacy wipe --yes")} to do it.`);
      return;
    }
    if (!(await consented(ctx.args, `Delete ${plan.length} runner directory(ies) and ${total} record(s)?`))) return;

    let wiped = 0;
    for (const runner of plan) {
      const kept = await this.keepReason(github, runner);
      if (kept) {
        log.info(`${runner.name} · ${color.yellow(`kept: ${kept}`)}`);
        continue;
      }
      await wipeDirectory(runner);
      dropRecord(ctx.config, runner.entry);
      wiped++;
      log.info(`${runner.name} · ${color.green("wiped")}`);
    }
    for (const runner of records) {
      const kept = await recordKeepReason(runner);
      if (kept) {
        log.info(`${runner.name} · ${color.yellow(`kept: ${kept}`)}`);
        continue;
      }
      dropRecord(ctx.config, runner.entry);
      wiped++;
      log.info(`${runner.name} · ${color.green("record dropped")}`);
    }
    log.info(`${color.green("Wiped")} ${wiped} of ${total} runner(s).`);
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
    const unexpected = await fsStep(runner, RETRY_HINT, () => unexpectedEntries(runner.directory));
    return unexpected.length > 0 ? `unexpected entries: ${unexpected.join(", ")}` : undefined;
  }
}

async function recordKeepReason(runner: LeftoverRecord): Promise<string | undefined> {
  const state = await refreshProcess(runner);
  if (state.kind !== "stopped") return processText(state);
  return (await directoryKind(runner.directory)) === "missing" ? undefined : "its directory exists again";
}

async function wipeDirectory(runner: OwnRunner): Promise<void> {
  const { directory } = runner;
  for (let pass = 0; pass < CLEAR_PASSES; pass++) {
    const names = await fsStep(runner, RETRY_HINT, () => readdir(directory));
    for (const name of runnerEntries(names).filter((entry) => entry !== RUNNER_FILE)) {
      await fsStep(runner, RETRY_HINT, () => rm(join(directory, name), { force: true, recursive: true }));
    }
  }
  await fsStep(runner, RETRY_HINT, () => rm(join(directory, RUNNER_FILE), { force: true }));
  await fsStep(runner, RECORD_HINT, () => rmdir(directory));
}

async function fsStep<T>(runner: OwnRunner, hint: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    throw new Exit(`Cannot wipe ${runner.name} in ${runner.directory}: ${(error as Error).message}`, hint);
  }
}

function dropRecord(config: ConfigManager<HydraConfig>, entry: RunnerEntry): void {
  config.set(
    "runners",
    (config.get("runners") ?? []).filter((other) => other.id !== entry.id || other.profile !== entry.profile),
  );
}
