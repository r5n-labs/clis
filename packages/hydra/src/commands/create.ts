import { existsSync } from "node:fs";
import { join } from "node:path";
import { args, color, log, positionals, spinner } from "@r5n/cli-core";
import { concurrencyArgs, mapLimit, parseConcurrency } from "../concurrency";
import { defineCommand } from "../define-command";
import { createProvider, RUNNER_FILE, readRunnerRegistration } from "../providers";
import type { RunnerProvider } from "../providers/types";
import { recordRunner } from "../runner-records";
import type { Profile, RunnerEntry } from "../types";
import { parseRunnerCount, resolveProfile } from "../utils";
import { batchFailure, failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

export type CreateResult = { created: string[]; failed: RunnerFailure[]; profile: string; version?: string };

type Registration = { failure: RunnerFailure } | { id: string } | undefined;

export const create = defineCommand({
  name: "create",
  description: "Download and register runners up to the profile's count",
  args: args({ ...concurrencyArgs }),
  positionals: positionals({
    profile: { description: "Profile to use" },
    count: { description: "Runner count override" },
  }),
  json: true,
  examples: ["hydra create", "hydra create default 3", "hydra create default 32 --concurrency 8"],
  run: async (ctx) => {
    const { name: profileName, profile } = resolveProfile(ctx.config, ctx.positionals.profile);
    const count = parseRunnerCount(ctx.positionals.count ?? profile.numberOfMachines);
    const concurrency = parseConcurrency(ctx.args.concurrency);

    const entries: RunnerEntry[] = ctx.config.get("runners") ?? [];
    const existing = entries.filter((entry) => entry.profile === profileName);
    const toCreate = count - existing.length;

    if (toCreate <= 0) {
      log.warn(`Already have ${existing.length} runner(s) for profile "${profileName}". Nothing to create.`);
      ctx.output.result<CreateResult>({ created: [], failed: [], profile: profileName });
      return;
    }

    const provider = createProvider(profile, ctx.config);
    const s = spinner();
    s.start("Downloading runner binary...");
    const { version } = await provider.download();
    s.stop(`Runner v${version} ready`);

    const ids = freeIds(profile.name, new Set(entries.map((entry) => entry.id)), toCreate);
    let stopScheduling = false;
    const registrations = await mapLimit(ids, concurrency, async (id): Promise<Registration> => {
      if (stopScheduling) return undefined;
      try {
        await register(ctx.config, profile, profileName, provider, id);
        log.info(`${color.green("+")} ${id}`);
        return { id };
      } catch (error) {
        stopScheduling = true;
        const failure = runnerFailure(id, error);
        log.info(failureLine(failure));
        return { failure };
      }
    });

    const created = registrations.flatMap((registration) =>
      registration && "id" in registration ? [registration.id] : [],
    );
    const failed = registrations.flatMap((registration) =>
      registration && "failure" in registration ? [registration.failure] : [],
    );
    const profileSuffix = profileName === ctx.config.get("defaultProfile") ? "" : ` ${profileName}`;
    log.info(
      `${color.green("Created")} ${created.length} runner(s) for "${profileName}". Run ${color.green(`hydra start${profileSuffix}`)} to start them.`,
    );
    ctx.output.result<CreateResult>({ created, failed, profile: profileName, version });
    if (failed.length > 0) throw batchFailure("Some runners were not created", failed, "RunnersNotCreated");
  },
});

function freeIds(prefix: string, taken: ReadonlySet<string>, count: number): string[] {
  const ids: string[] = [];
  for (let index = 1; ids.length < count; index++) {
    const id = `${prefix}-${index}`;
    if (!taken.has(id)) ids.push(id);
  }
  return ids;
}

async function register(
  config: Parameters<typeof recordRunner>[0],
  profile: Profile,
  profileName: string,
  provider: RunnerProvider,
  id: string,
): Promise<void> {
  const entry: RunnerEntry = {
    createdAt: new Date().toISOString(),
    directory: join(profile.directory, id),
    id,
    name: id,
    profile: profileName,
    provider: profile.provider,
    url: profile.url,
  };
  const directoryExisted = existsSync(entry.directory);
  try {
    await provider.create([id]);
  } finally {
    if (!directoryExisted && existsSync(join(entry.directory, RUNNER_FILE))) {
      const { agentId } = await readRunnerRegistration(entry.directory);
      await recordRunner(config, agentId === undefined ? entry : { ...entry, agentId });
    }
  }
}
