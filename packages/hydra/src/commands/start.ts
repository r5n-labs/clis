import { args, color, Exit, log, positionals, UsageError } from "@r5n/cli-core";
import { concurrencyArgs, mapLimit, parseConcurrency } from "../concurrency";
import { NO_RUNNERS_HINT } from "../constants";
import { defineCommand } from "../define-command";
import { createProvider } from "../providers";
import { awaitOnline, parseWaitSeconds, type Readiness, WAIT_DEFAULT_SECONDS } from "../readiness";
import { assertRecordedDirectory, setDesiredState } from "../runner-records";
import type { RunnerEntry } from "../types";
import { parseRunnerCount, resolveProfile, resolveRunnerIds } from "../utils";
import { maybeAutoCleanup } from "./cleanup";
import { type CreateResult, provisionRunners } from "./provision";
import { batchFailure, failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

export type StartCommandResult = {
  create?: CreateResult;
  failed: RunnerFailure[];
  profile: string;
  running: string[];
  started: string[];
  waiting?: Readiness;
};

const MS_PER_SECOND = 1_000;
const START_HINT = 'Run "hydra start --help" for usage.';

type Outcome = { failure: RunnerFailure } | { id: string; outcome: "running" | "started" };

export const start = defineCommand({
  name: "start",
  description:
    "Start runners in the background; --create registers the profile's runners first. Exits 1 when any runner could not start",
  args: args({
    ...concurrencyArgs,
    count: {
      description: "With --create, register up to this many runners",
      displayDefault: "numberOfMachines",
      type: "number",
    },
    create: {
      default: false,
      description: "Download and register runners up to the profile's count, then start them all",
      type: "boolean",
    },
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
  examples: [
    "hydra start",
    "hydra start --create",
    "hydra start main --create --count 32 --concurrency 8",
    "hydra start main runner-1",
    "hydra start --wait --timeout 180",
  ],
  run: async (ctx) => {
    const requested = ctx.positionals.ids ?? [];
    if (ctx.args.count !== undefined && !ctx.args.create) throw new UsageError("--count needs --create", START_HINT);
    if (ctx.args.create && requested.length > 0) {
      throw new UsageError("--create starts the whole profile, so it takes no runner ids", START_HINT);
    }
    const { name: profileName, profile } = resolveProfile(ctx.config, ctx.positionals.profile);
    const count = ctx.args.create ? parseRunnerCount(ctx.args.count ?? profile.numberOfMachines) : undefined;
    const concurrency = parseConcurrency(ctx.args.concurrency);
    const timeoutSeconds = parseWaitSeconds(ctx.args.timeout);
    const result: StartCommandResult = { failed: [], profile: profileName, running: [], started: [] };

    if (count !== undefined) {
      result.create = await provisionRunners({ concurrency, config: ctx.config, count, profile, profileName });
      if (result.create.failed.length > 0) {
        ctx.output.result(result);
        throw batchFailure(
          "Some runners were not created, so none was started",
          result.create.failed,
          "RunnersNotCreated",
        );
      }
    }

    const profileEntries = (ctx.config.get("runners") ?? []).filter((entry) => entry.profile === profileName);
    if (profileEntries.length === 0) {
      throw new Exit(`No runners found for profile "${profileName}"`, NO_RUNNERS_HINT);
    }

    const ids = resolveRunnerIds(
      requested,
      profileEntries.map((entry) => entry.id),
    );
    const provider = createProvider(profile, ctx.config);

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
