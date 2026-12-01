import { color, Exit, log, positionals, spinner } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import { createProvider } from "../../providers";
import { assertRecordedDirectory } from "../../runner-records";
import type { RunnerEntry } from "../../types";
import { resolveProfile, resolveRunnerIds } from "../../utils";
import { maybeAutoCleanup } from "./cleanup";
import { batchFailure, failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

export type StartCommandResult = { failed: RunnerFailure[]; profile: string; running: string[]; started: string[] };

export const legacyStart = defineCommand({
  name: "start",
  description: "Start runners in the background; exits 1 when any runner could not start",
  positionals: positionals({
    profile: { description: "Profile to use" },
    ids: { description: "Runner IDs (all by default)", variadic: true },
  }),
  json: true,
  examples: ["hydra legacy start", "hydra legacy start default runner-1"],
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
    const result: StartCommandResult = { failed: [], profile: profileName, running: [], started: [] };
    const s = spinner();

    for (const id of ids) {
      s.start(`Starting ${id}...`);
      try {
        assertRecordedDirectory(profile, profileEntries.find((entry) => entry.id === id) as RunnerEntry);
        const [outcome] = await provider.start([id]);
        if (outcome === "running") {
          result.running.push(id);
          s.stop(`${color.dim("●")} ${id} ${color.dim("already running")}`);
          continue;
        }
        result.started.push(id);
        s.stop(`${color.green("▶")} ${id}`);
      } catch (error) {
        const failure = runnerFailure(id, error);
        result.failed.push(failure);
        s.stop(failureLine(failure));
      }
    }

    log.info(`${color.green("Started")} ${result.started.length} runner(s).`);
    await maybeAutoCleanup(ctx.config);
    ctx.output.result(result);
    if (result.failed.length > 0) throw batchFailure("Some runners did not start", result.failed, "RunnersNotStarted");
  },
});
