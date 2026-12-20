import { existsSync } from "node:fs";
import { join } from "node:path";
import { type ConfigManager, color, log, spinner } from "@r5n/cli-core";
import { mapLimit } from "../concurrency";
import { createProvider, RUNNER_FILE, readRunnerRegistration } from "../providers";
import type { RunnerProvider } from "../providers/types";
import { recordRunner } from "../runner-records";
import type { HydraConfig, Profile, RunnerEntry } from "../types";
import { failureLine, type RunnerFailure, runnerFailure } from "./runner-failures";

export type CreateResult = { created: string[]; failed: RunnerFailure[]; version?: string };

export type ProvisionRequest = {
  concurrency: number;
  config: ConfigManager<HydraConfig>;
  count: number;
  profile: Profile;
  profileName: string;
};

type Registration = { failure: RunnerFailure } | { id: string } | undefined;

export async function provisionRunners({
  concurrency,
  config,
  count,
  profile,
  profileName,
}: ProvisionRequest): Promise<CreateResult> {
  const entries: RunnerEntry[] = config.get("runners") ?? [];
  const existing = entries.filter((entry) => entry.profile === profileName).length;
  const toCreate = count - existing;
  if (toCreate <= 0) {
    log.info(color.dim(`Profile "${profileName}" already has ${existing} runner(s); nothing to create.`));
    return { created: [], failed: [] };
  }

  const provider = createProvider(profile, config);
  const s = spinner();
  s.start("Downloading runner binary...");
  const { version } = await provider.download();
  s.stop(`Runner v${version} ready`);

  const ids = freeIds(profile.name, new Set(entries.map((entry) => entry.id)), toCreate);
  let stopScheduling = false;
  const registrations = await mapLimit(ids, concurrency, async (id): Promise<Registration> => {
    if (stopScheduling) return undefined;
    try {
      await register(config, profile, profileName, provider, id);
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
  log.info(`${color.green("Created")} ${created.length} runner(s) for "${profileName}".`);
  return { created, failed, version };
}

function freeIds(prefix: string, taken: ReadonlySet<string>, count: number): string[] {
  const ids: string[] = [];
  for (let index = 1; ids.length < count; index++) {
    const id = `${prefix}-${index}`;
    if (!taken.has(id)) ids.push(id);
  }
  return ids;
}

async function register(
  config: ConfigManager<HydraConfig>,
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
  let created = false;
  try {
    await provider.create([id], {
      onDirectoryCreated: () => {
        created = true;
      },
      onDirectoryRemoved: () => {
        created = false;
      },
    });
  } finally {
    if (created && existsSync(join(entry.directory, RUNNER_FILE))) {
      const { agentId } = await readRunnerRegistration(entry.directory);
      await recordRunner(config, agentId === undefined ? entry : { ...entry, agentId });
    }
  }
}
