import { args, type ConfigManager, color, Exit, errorMessage, log, spinner, UsageError } from "@r5n/cli-core";
import { NO_RUNNERS_HINT } from "../constants";
import { defineCommand } from "../define-command";
import { createProvider, resolveJobHooks } from "../providers";
import type { RunnerProvider } from "../providers/types";
import { awaitOnline, parseWaitSeconds, WAIT_DEFAULT_SECONDS } from "../readiness";
import { assertRecordedDirectory } from "../runner-records";
import { positiveInteger } from "../schema";
import type { HydraConfig, Profile, RunnerEntry } from "../types";
import { maybeAutoCleanup } from "./cleanup";
import { batchFailure, failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

type Skip = { id: string; profile: string; reason: "busy" | "not-registered" | "rollout-halted" };

type Restart = { ids: string[]; profile: string; total: number };

export type Halted = { pending: string[]; profile: string; reason: string };

export type UpdateResult = {
  failed: (RunnerFailure & { profile: string })[];
  halted?: Halted;
  refreshed: string[];
  restartNeeded: Restart[];
  skipped: Skip[];
  updated: { id: string; profile: string; restarted: boolean; version: string }[];
};

const SKIP_TEXT: Record<Skip["reason"], string> = {
  busy: "running a job; left on its current version until it is idle",
  "not-registered": "no registered runner in its directory; drop the record with hydra remove",
  "rollout-halted": "left on its current version because the previous batch did not come back online",
};

const DEFAULT_BATCH = 1;
const MS_PER_SECOND = 1_000;

export const update = defineCommand({
  name: "update",
  description: "Update runner binaries and job hooks; restarts idle running runners, skips busy ones",
  tier: "advanced",
  args: args({
    batch: {
      default: DEFAULT_BATCH,
      description: "Idle running runners to restart at the same time; the rest keep taking jobs",
      type: "number",
    },
    timeout: {
      default: WAIT_DEFAULT_SECONDS,
      description: "Seconds --wait allows for a restarted batch to show online on GitHub",
      type: "number",
    },
    wait: {
      alias: "w",
      default: false,
      description: "After each batch wait until GitHub shows it online; stop the rollout if it does not",
      type: "boolean",
    },
  }),
  json: true,
  examples: ["hydra update", "hydra update --batch 4 --wait", "hydra update --json"],
  run: async (ctx) => {
    const batchSize = parseBatch(ctx.args.batch);
    const timeoutMs = parseWaitSeconds(ctx.args.timeout) * MS_PER_SECOND;
    const profiles = ctx.config.get("profiles");
    const entries = ctx.config.get("runners") ?? [];
    if (entries.length === 0) {
      throw new Exit("No runners found", NO_RUNNERS_HINT);
    }

    const byProfile = Map.groupBy(entries, (entry) => entry.profile);
    for (const name of byProfile.keys()) {
      const profile = ownProfile(profiles, name);
      if (profile) resolveJobHooks(profile.jobHooks);
    }

    const result: UpdateResult = { failed: [], refreshed: [], restartNeeded: [], skipped: [], updated: [] };
    const s = spinner();

    for (const [profileName, profileEntries] of byProfile) {
      const profile = ownProfile(profiles, profileName);
      if (!profile) continue;

      const provider = createProvider(profile, ctx.config);
      s.start(`Checking for updates for "${profileName}"...`);
      const { version: latestVersion } = await provider.download();
      s.stop(`Latest: v${latestVersion}`);

      const runningIds = new Set(
        (await provider.list()).filter((runner) => runner.status === "running").map((runner) => runner.id),
      );
      const restart: Restart = { ids: [], profile: profileName, total: profileEntries.length };

      for (const [index, batch] of chunks(profileEntries, batchSize).entries()) {
        s.start(`Updating ${batch.map((entry) => entry.id).join(", ")}...`);
        const lines = await Promise.all(
          batch.map(async (entry) => {
            const context = {
              entry,
              latestVersion,
              profile,
              profileName,
              provider,
              wasRunning: runningIds.has(entry.id),
            };
            try {
              return await updateRunner(context, result, restart);
            } catch (error) {
              const failure = { ...runnerFailure(entry.id, error), profile: profileName };
              result.failed.push(failure);
              return failureLine(failure);
            }
          }),
        );
        s.stop(lines.join("\n"));

        const restarted = result.updated
          .filter(
            (done) => done.profile === profileName && done.restarted && batch.some((entry) => entry.id === done.id),
          )
          .map((done) => done.id);
        if (!ctx.args.wait || restarted.length === 0) continue;

        const halt = await waitForBatch({
          config: ctx.config,
          ids: restarted,
          profile,
          profileName,
          spin: s,
          timeoutMs,
        });
        if (!halt) continue;
        const left = profileEntries.slice((index + 1) * batchSize);
        for (const entry of left) result.skipped.push({ id: entry.id, profile: profileName, reason: "rollout-halted" });
        result.halted = { pending: halt.pending, profile: profileName, reason: halt.reason };
        break;
      }
      if (restart.ids.length > 0) result.restartNeeded.push(restart);
    }

    printSummary(result);
    await maybeAutoCleanup(ctx.config);
    ctx.output.result(result);

    if (result.failed.length > 0)
      throw batchFailure("Some runners were not updated", result.failed, "RunnersNotUpdated");
    if (result.halted) {
      throw new Exit(
        `Rollout stopped: ${result.halted.reason}`,
        `${result.halted.pending.join(", ")} did not come back online; the other runners keep their current version. Fix them, then run hydra update again.`,
        undefined,
        { tag: "RolloutHalted" },
      );
    }
    if (result.skipped.length > 0) {
      throw new Exit(
        `${result.skipped.length} runner(s) were not updated: ${result.skipped.map((skip) => skip.id).join(", ")}`,
        result.skipped.map((skip) => `${skip.id}: ${SKIP_TEXT[skip.reason]}`).join("\n"),
        undefined,
        { tag: "RunnersNotUpdated" },
      );
    }
  },
});

type RunnerUpdate = {
  entry: RunnerEntry;
  latestVersion: string;
  profile: Profile;
  profileName: string;
  provider: RunnerProvider;
  wasRunning: boolean;
};

async function updateRunner(
  { entry, latestVersion, profile, profileName, provider, wasRunning }: RunnerUpdate,
  result: UpdateResult,
  restart: Restart,
): Promise<string> {
  assertRecordedDirectory(profile, entry);
  if (!provider.registered(entry.id)) {
    result.skipped.push({ id: entry.id, profile: profileName, reason: "not-registered" });
    return `${color.yellow("!")} ${entry.id} ${color.dim(SKIP_TEXT["not-registered"])}`;
  }

  if ((await provider.currentVersion(entry.id)) === latestVersion) {
    const sync = await provider.configureJobHooks(entry.id);
    if (!sync.envChanged && !sync.scriptsChanged) return `${color.dim("●")} ${entry.id} ${color.dim("up to date")}`;
    result.refreshed.push(entry.id);
    if (sync.envChanged && wasRunning) restart.ids.push(entry.id);
    return `${color.green("✓")} ${entry.id} ${color.dim("(job hooks)")}`;
  }

  if (wasRunning && (await provider.busy(entry.id))) {
    result.skipped.push({ id: entry.id, profile: profileName, reason: "busy" });
    return `${color.yellow("!")} ${entry.id} ${color.dim(SKIP_TEXT.busy)}`;
  }

  if (wasRunning) await provider.stop([entry.id]);
  await provider.update([entry.id]);
  if (wasRunning) await provider.start([entry.id]);
  result.updated.push({ id: entry.id, profile: profileName, restarted: wasRunning, version: latestVersion });
  return `${color.green("✓")} ${entry.id}${wasRunning ? ` ${color.dim("(restarted)")}` : ""}`;
}

function printSummary(result: UpdateResult): void {
  log.info(
    result.updated.length + result.skipped.length + result.failed.length > 0
      ? `${color.green("Updated")} ${result.updated.length} runner(s).`
      : "All runners are already on the latest version.",
  );
  if (result.refreshed.length > 0)
    log.info(`${color.green("Refreshed")} job hooks on ${result.refreshed.length} runner(s).`);
  if (result.restartNeeded.length === 0) return;

  const lines = ["Running runners load job hook settings only when they start. Restart them once they are idle:"];
  for (const { ids, profile, total } of result.restartNeeded) {
    const target = ids.length === total ? profile : `${profile} ${ids.join(" ")}`;
    lines.push(`  ${color.green(`hydra stop ${target} && hydra start ${target}`)}`);
  }
  log.warn(lines.join("\n"));
}

function ownProfile(profiles: Record<string, Profile>, name: string): Profile | undefined {
  return Object.hasOwn(profiles, name) ? profiles[name] : undefined;
}

type BatchWait = {
  config: ConfigManager<HydraConfig>;
  ids: string[];
  profile: Profile;
  profileName: string;
  spin: ReturnType<typeof spinner>;
  timeoutMs: number;
};

async function waitForBatch(wait: BatchWait): Promise<{ pending: string[]; reason: string } | undefined> {
  const { config, ids, profile, profileName, spin, timeoutMs } = wait;
  spin.start(`Waiting for ${ids.join(", ")} to show online on GitHub...`);
  try {
    const { online, pending } = await awaitOnline({ config, ids, profile, profileName, timeoutMs });
    if (pending.length === 0) {
      spin.stop(`${color.green("✓")} ${online.join(", ")} ${color.dim("online")}`);
      return undefined;
    }
    spin.stop(`${color.red("✗")} ${pending.join(", ")} ${color.dim("not online")}`);
    return { pending, reason: `${pending.join(", ")} not online after ${timeoutMs / MS_PER_SECOND}s` };
  } catch (error) {
    const reason = `cannot confirm that ${ids.join(", ")} came back online: ${errorMessage(error)}`;
    spin.stop(`${color.red("✗")} ${reason}`);
    return { pending: ids, reason };
  }
}

function chunks<Item>(items: readonly Item[], size: number): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

function parseBatch(value: unknown): number {
  try {
    return positiveInteger(value);
  } catch {
    throw new UsageError("--batch must be a positive whole number");
  }
}
