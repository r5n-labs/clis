import { color, Exit, log, positionals, spinner } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import { createProvider, type StopResult } from "../../providers";
import { assertRecordedDirectory } from "../../runner-records";
import type { RunnerEntry } from "../../types";
import { resolveProfile, resolveRunnerIds } from "../../utils";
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

export const legacyHalt = defineCommand({
  name: "halt",
  description: "Stop runners at once, without waiting for a running job, and wait for their processes to exit",
  positionals: positionals({
    profile: { description: "Profile to use" },
    ids: { description: "Runner IDs (all by default)", variadic: true },
  }),
  json: true,
  examples: ["hydra legacy halt", "hydra legacy halt default runner-1"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const { name: profileName, profile } = resolveProfile(ctx.config, ctx.positionals.profile);
    const profileEntries = (ctx.config.get("runners") ?? []).filter((entry) => entry.profile === profileName);
    if (profileEntries.length === 0) {
      throw new Exit(`No runners found for profile "${profileName}"`, "Run hydra legacy create to provision runners");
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
    const s = spinner();

    for (const id of ids) {
      s.start(`Stopping ${id}...`);
      try {
        assertRecordedDirectory(profile, profileEntries.find((entry) => entry.id === id) as RunnerEntry);
        const [outcome = "not-running"] = await provider.stop([id]);
        const bucket =
          outcome === "stopped" ? result.stopped : outcome === "stale-pid" ? result.stalePidFiles : result.notRunning;
        bucket.push(id);
        s.stop(OUTCOME_LINES[outcome](id));
      } catch (error) {
        const failure = runnerFailure(id, error);
        result.failed.push(failure);
        s.stop(failureLine(failure));
      }
    }

    log.info(`${color.green("Stopped")} ${result.stopped.length} runner(s).`);
    ctx.output.result(result);
    if (result.failed.length > 0) throw batchFailure("Some runners did not stop", result.failed, "RunnersNotStopped");
  },
});
