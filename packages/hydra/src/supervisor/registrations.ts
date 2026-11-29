import type { DemandSource as DemandKind, PoolConfig } from "../config/pools";
import type { GitHubClient } from "../github/client";
import { deleteRunner, getRunner } from "../github/runners";
import type { ScaleSetClient } from "../github/scaleset/client";
import type { RunnerScaleSet } from "../github/scaleset/types";
import type { ScaleSetRecord, ScaleSetRecords } from "../pools/scale-sets";
import { type GitHubTarget, parseGitHubUrl } from "../providers/github-url";
import type { RunnerRelease } from "./demand";
import type { SlotRunner } from "./slot-machine";

export type RunnerPlace = "elsewhere" | "gone" | "here";

export type PoolRegistrations = {
  readonly kind: DemandKind;
  locate(runner: SlotRunner): Promise<RunnerPlace>;
  remove(runner: SlotRunner): Promise<RunnerRelease>;
  scaleSets(): Promise<readonly RunnerScaleSet[]>;
  readonly target: GitHubTarget;
};

export type RegistrationWiring = { github: GitHubClient; scaleSetClient(url: string): ScaleSetClient };

const REST_RELEASES: Record<"busy" | "deleted" | "gone", RunnerRelease> = {
  busy: "busy",
  deleted: "removed",
  gone: "gone",
};

export function scaleSetRegistrations(
  client: Pick<ScaleSetClient, "getRunner" | "listScaleSets" | "removeRunner">,
  record: ScaleSetRecord,
  target: GitHubTarget,
): PoolRegistrations {
  return {
    kind: "scaleset",
    async locate(runner) {
      const found = await client.getRunner(runner.id);
      if (!found) return "gone";
      return found.scaleSetId === record.id && found.name === runner.name ? "here" : "elsewhere";
    },
    remove: (runner) => client.removeRunner(runner.id),
    scaleSets: () => client.listScaleSets(record.runnerGroupId),
    target,
  };
}

export function restRegistrations(github: GitHubClient, target: GitHubTarget): PoolRegistrations {
  return {
    kind: "poll",
    async locate(runner) {
      const found = await getRunner(github, target, runner.id);
      if (!found) return "gone";
      return found.name === runner.name ? "here" : "elsewhere";
    },
    remove: async (runner) => REST_RELEASES[await deleteRunner(github, target, runner.id)],
    scaleSets: async () => [],
    target,
  };
}

export function poolRegistrations(
  pools: Readonly<Record<string, PoolConfig>>,
  records: ScaleSetRecords,
  wiring: RegistrationWiring,
): Record<string, PoolRegistrations> {
  const registrations: Record<string, PoolRegistrations> = {};
  for (const [pool, config] of Object.entries(pools)) {
    const target = parseGitHubUrl(config.url);
    if (config.demand === "poll") {
      registrations[pool] = restRegistrations(wiring.github, target);
      continue;
    }
    const record = records[pool];
    if (record) registrations[pool] = scaleSetRegistrations(wiring.scaleSetClient(config.url), record, target);
  }
  return registrations;
}
