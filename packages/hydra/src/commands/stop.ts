import { args, color, Exit, log, positionals } from "@r5n/cli-core";
import { concurrencyArgs, mapLimit, parseConcurrency } from "../concurrency";
import { NO_RUNNERS_HINT } from "../constants";
import { defineCommand } from "../define-command";
import { createProvider, type StopResult } from "../providers";
import { assertRecordedDirectory, setDesiredState } from "../runner-records";
import type { RunnerEntry } from "../types";
import { resolveProfile, resolveRunnerIds } from "../utils";
import { batchFailure, failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

export type StopCommandResult = {
  failed: RunnerFailure[];
  notRunning: string[];
  profile: string;
  stalePidFiles: string[];
  stopped: string[];
};

const OUTCOME_LINES: Record<StopResult, (id: string) => string> = {
  "not-running": (id) => `${color.dim("●")} ${id} ${color.dim("not running")}`,
  "stale-pid": (id) =>
    `${color.dim("●")} ${id} ${color.dim("not running; removed a .pid file naming another process")}`,
  stopped: (id) => `${color.red("■")} ${id}`,
};

const OUTCOME_BUCKETS: Record<StopResult, "notRunning" | "stalePidFiles" | "stopped"> = {
  "not-running": "notRunning",
  "stale-pid": "stalePidFiles",
  stopped: "stopped",
};

type StopOutcome = { failure: RunnerFailure } | { id: string; outcome: StopResult };

export const stop = defineCommand({
  name: "stop",
  description: "Stop runners at once, without waiting for a running job, and wait for their processes to exit",
  args: args({ ...concurrencyArgs }),
  positionals: positionals({
    profile: { description: "Profile to use" },
    ids: { description: "Runner IDs (all by default)", variadic: true },
  }),
  json: true,
  examples: ["hydra stop", "hydra stop default runner-1"],
  run: async (ctx) => {
    const { name: profileName, profile } = resolveProfile(ctx.config, ctx.positionals.profile);
    const profileEntries = (ctx.config.get("runners") ?? []).filter((entry) => entry.profile === profileName);
    if (profileEntries.length === 0) {
      throw new Exit(`No runners found for profile "${profileName}"`, NO_RUNNERS_HINT);
    }

    const ids = resolveRunnerIds(
      ctx.positionals.ids ?? [],
      profileEntries.map((entry) => entry.id),
    );
    const provider = createProvider(profile, ctx.config);
    const result: StopCommandResult = {
      failed: [],
      notRunning: [],
      profile: profileName,
      stalePidFiles: [],
      stopped: [],
    };
    const concurrency = parseConcurrency(ctx.args.concurrency);
    const refused = new Map<string, RunnerFailure>();
    for (const id of ids) {
      try {
        assertRecordedDirectory(profile, profileEntries.find((entry) => entry.id === id) as RunnerEntry);
      } catch (error) {
        refused.set(id, runnerFailure(id, error));
      }
    }
    const intended = ids.filter((id) => !refused.has(id));
    await setDesiredState(ctx.config, profileName, intended, "stopped");

    const outcomes = await mapLimit(ids, concurrency, async (id): Promise<StopOutcome> => {
      const refusal = refused.get(id);
      if (refusal) {
        log.info(failureLine(refusal));
        return { failure: refusal };
      }
      try {
        const [outcome = "not-running"] = await provider.stop([id]);
        log.info(OUTCOME_LINES[outcome](id));
        return { id, outcome };
      } catch (error) {
        const failure = runnerFailure(id, error);
        log.info(failureLine(failure));
        return { failure };
      }
    });

    for (const outcome of outcomes) {
      if ("failure" in outcome) result.failed.push(outcome.failure);
      else result[OUTCOME_BUCKETS[outcome.outcome]].push(outcome.id);
    }

    log.info(`${color.green("Stopped")} ${result.stopped.length} runner(s).`);
    ctx.output.result(result);
    if (result.failed.length > 0) throw batchFailure("Some runners did not stop", result.failed, "RunnersNotStopped");
  },
});
