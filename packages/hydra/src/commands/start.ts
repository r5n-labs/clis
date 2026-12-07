import { args, color, Exit, log, positionals } from "@r5n/cli-core";
import { concurrencyArgs, mapLimit, parseConcurrency } from "../concurrency";
import { defineCommand } from "../define-command";
import { createProvider } from "../providers";
import { awaitOnline, parseWaitSeconds, type Readiness, WAIT_DEFAULT_SECONDS } from "../readiness";
import { assertRecordedDirectory, setDesiredState } from "../runner-records";
import type { RunnerEntry } from "../types";
import { resolveProfile, resolveRunnerIds } from "../utils";
import { maybeAutoCleanup } from "./cleanup";
import { batchFailure, failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

export type StartCommandResult = {
  failed: RunnerFailure[];
  profile: string;
  running: string[];
  started: string[];
  waiting?: Readiness;
};

const MS_PER_SECOND = 1_000;

type Outcome = { failure: RunnerFailure } | { id: string; outcome: "running" | "started" };

export const start = defineCommand({
  name: "start",
  description: "Start runners in the background; exits 1 when any runner could not start",
  args: args({
    ...concurrencyArgs,
    timeout: {
      default: WAIT_DEFAULT_SECONDS,
      description: "Seconds --wait allows for every runner to show online on GitHub",
      type: "number",
    },
    wait: { alias: "w", default: false, description: "Wait until GitHub shows every runner online", type: "boolean" },
  }),
  positionals: positionals({
    profile: { description: "Profile to use" },
    ids: { description: "Runner IDs (all by default)", variadic: true },
  }),
  json: true,
  examples: ["hydra start", "hydra start default runner-1", "hydra start --wait --timeout 180"],
  run: async (ctx) => {
    const { name: profileName, profile } = resolveProfile(ctx.config, ctx.positionals.profile);
    const profileEntries = (ctx.config.get("runners") ?? []).filter((entry) => entry.profile === profileName);
    if (profileEntries.length === 0) {
      throw new Exit(`No runners found for profile "${profileName}"`, "Run hydra create to provision runners");
    }

    const ids = resolveRunnerIds(
      ctx.positionals.ids ?? [],
      profileEntries.map((entry) => entry.id),
    );
    const concurrency = parseConcurrency(ctx.args.concurrency);
    const timeoutSeconds = parseWaitSeconds(ctx.args.timeout);
    const provider = createProvider(profile, ctx.config);
    const result: StartCommandResult = { failed: [], profile: profileName, running: [], started: [] };

    const outcomes = await mapLimit(ids, concurrency, async (id): Promise<Outcome> => {
      try {
        assertRecordedDirectory(profile, profileEntries.find((entry) => entry.id === id) as RunnerEntry);
        const [outcome] = await provider.start([id]);
        const settled = outcome === "running" ? "running" : "started";
        log.info(
          settled === "running"
            ? `${color.dim("●")} ${id} ${color.dim("already running")}`
            : `${color.green("▶")} ${id}`,
        );
        return { id, outcome: settled };
      } catch (error) {
        const failure = runnerFailure(id, error);
        log.info(failureLine(failure));
        return { failure };
      }
    });

    for (const outcome of outcomes) {
      if ("failure" in outcome) result.failed.push(outcome.failure);
      else (outcome.outcome === "running" ? result.running : result.started).push(outcome.id);
    }
    await setDesiredState(ctx.config, profileName, [...result.started, ...result.running], "running");

    log.info(`${color.green("Started")} ${result.started.length} runner(s).`);
    if (ctx.args.wait)
      result.waiting = await waitForOnline(
        ctx,
        profileName,
        profile,
        [...result.started, ...result.running],
        timeoutSeconds,
      );
    await maybeAutoCleanup(ctx.config);
    ctx.output.result(result);
    if (result.failed.length > 0) throw batchFailure("Some runners did not start", result.failed, "RunnersNotStarted");
    if (result.waiting && result.waiting.pending.length > 0) {
      throw new Exit(
        `Not online on GitHub after ${timeoutSeconds} seconds: ${result.waiting.pending.join(", ")}`,
        "Check them with hydra status --github and hydra logs <id> --runner",
        undefined,
        { tag: "RunnersNotOnline" },
      );
    }
  },
});

async function waitForOnline(
  ctx: { config: Parameters<typeof awaitOnline>[0]["config"] },
  profileName: string,
  profile: Parameters<typeof awaitOnline>[0]["profile"],
  ids: readonly string[],
  timeoutSeconds: number,
): Promise<Readiness> {
  log.info(color.dim(`Waiting for ${ids.length} runner(s) to show online on GitHub...`));
  const readiness = await awaitOnline({
    config: ctx.config,
    ids,
    profile,
    profileName,
    timeoutMs: timeoutSeconds * MS_PER_SECOND,
  });
  log.info(`${color.green("Online")} ${readiness.online.length} of ${ids.length} runner(s).`);
  return readiness;
}
