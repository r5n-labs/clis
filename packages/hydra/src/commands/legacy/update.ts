import { color, Exit, log, spinner } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import { createProvider, resolveJobHooks } from "../../providers";
import type { RunnerProvider } from "../../providers/types";
import { assertRecordedDirectory } from "../../runner-records";
import type { Profile, RunnerEntry } from "../../types";
import { maybeAutoCleanup } from "./cleanup";
import { batchFailure, failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

type Skip = { id: string; profile: string; reason: "busy" | "not-registered" };

type Restart = { ids: string[]; profile: string; total: number };

export type UpdateResult = {
  failed: (RunnerFailure & { profile: string })[];
  refreshed: string[];
  restartNeeded: Restart[];
  skipped: Skip[];
  updated: { id: string; profile: string; restarted: boolean; version: string }[];
};

const SKIP_TEXT: Record<Skip["reason"], string> = {
  busy: "running a job; left on its current version until it is idle",
  "not-registered": "no registered runner in its directory; drop the record with hydra legacy remove",
};

export const legacyUpdate = defineCommand({
  name: "update",
  description: "Update runner binaries and job hooks; restarts idle running runners, skips busy ones",
  json: true,
  examples: ["hydra legacy update", "hydra legacy update --json"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const profiles = ctx.config.get("profiles");
    const entries = ctx.config.get("runners") ?? [];
    if (entries.length === 0) {
      throw new Exit("No runners found", "Run hydra legacy create to provision runners");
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

      for (const entry of profileEntries) {
        const context = { entry, latestVersion, profile, profileName, provider, wasRunning: runningIds.has(entry.id) };
        s.start(`Updating ${entry.id}...`);
        try {
          s.stop(await updateRunner(context, result, restart));
        } catch (error) {
          const failure = { ...runnerFailure(entry.id, error), profile: profileName };
          result.failed.push(failure);
          s.stop(failureLine(failure));
        }
      }
      if (restart.ids.length > 0) result.restartNeeded.push(restart);
    }

    printSummary(result);
    await maybeAutoCleanup(ctx.config);
    ctx.output.result(result);

    if (result.failed.length > 0)
      throw batchFailure("Some runners were not updated", result.failed, "RunnersNotUpdated");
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
    lines.push(`  ${color.green(`hydra legacy halt ${target} && hydra legacy start ${target}`)}`);
  }
  log.warn(lines.join("\n"));
}

function ownProfile(profiles: Record<string, Profile>, name: string): Profile | undefined {
  return Object.hasOwn(profiles, name) ? profiles[name] : undefined;
}
