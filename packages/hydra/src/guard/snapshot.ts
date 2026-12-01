import type { PoolConfig } from "../config/pools";
import type { GitHubClient } from "../github/client";
import {
  type ForkPolicy,
  listRunnerGroupAccess,
  listRunnerGroupSettings,
  type RepositoryAccess,
  type RepositoryVisibility,
  type RunnerGroupSettings,
  readOrganisationForkPolicy,
  readRepositoryForkPolicy,
  readRepositoryVisibility,
} from "../github/policy";
import { listGroupRunners } from "../github/runner-groups";
import { listRunners } from "../github/runners";
import { parseGitHubUrl } from "../providers/github-url";

export type GuardRunner = { id: number; name: string };

export type GroupState = RunnerGroupSettings & { repositories?: RepositoryAccess[] };

export type OrganisationScope = { group?: GroupState; groupName: string; kind: "org"; org: string };

export type RepositoryScope = { kind: "repo"; repository: string; visibility: RepositoryVisibility };

export type PoolScope = OrganisationScope | RepositoryScope;

export type PoolSnapshot = { forkPolicy: ForkPolicy; runners: GuardRunner[]; scope: PoolScope; url: string };

export type GuardReader = {
  snapshots(pools: Readonly<Record<string, PoolConfig>>): Promise<Record<string, PoolSnapshot>>;
};

type GroupReading = { runners: GuardRunner[]; state: GroupState };

const SELECTED_VISIBILITY = "selected";

export function createGuardReader(client: GitHubClient): GuardReader {
  return {
    async snapshots(pools) {
      const policies = new Map<string, ForkPolicy>();
      const groupLists = new Map<string, RunnerGroupSettings[]>();
      const groups = new Map<string, GroupReading>();
      const repositories = new Map<string, Omit<PoolSnapshot, "url">>();

      const readGroup = async (org: string, settings: RunnerGroupSettings): Promise<GroupReading> => {
        const repositoryAccess =
          settings.visibility === SELECTED_VISIBILITY ? await listRunnerGroupAccess(client, org, settings) : undefined;
        const runners = await listGroupRunners(client, org, settings);
        return {
          runners: runners.map(runnerRef),
          state: repositoryAccess ? { ...settings, repositories: repositoryAccess } : settings,
        };
      };

      const organisationPool = async (org: string, groupName: string): Promise<Omit<PoolSnapshot, "url">> => {
        const forkPolicy = await once(policies, org, () => readOrganisationForkPolicy(client, org));
        const list = await once(groupLists, org, () => listRunnerGroupSettings(client, org));
        const settings = list.find((group) => group.name.toLowerCase() === groupName.toLowerCase());
        if (!settings) return { forkPolicy, runners: [], scope: { groupName, kind: "org", org } };
        const reading = await once(groups, `${org}/${settings.id}`, () => readGroup(org, settings));
        return { forkPolicy, runners: reading.runners, scope: { group: reading.state, groupName, kind: "org", org } };
      };

      const repositoryPool = async (owner: string, repo: string): Promise<Omit<PoolSnapshot, "url">> => {
        const repository = `${owner}/${repo}`;
        return once(repositories, repository, async () => {
          const visibility = await readRepositoryVisibility(client, owner, repo);
          const forkPolicy = await readRepositoryForkPolicy(client, owner, repo, visibility);
          const runners = await listRunners(client, { kind: "repo", owner, repo });
          return { forkPolicy, runners: runners.map(runnerRef), scope: { kind: "repo", repository, visibility } };
        });
      };

      const snapshots: Record<string, PoolSnapshot> = {};
      for (const [pool, config] of Object.entries(pools)) {
        const target = parseGitHubUrl(config.url);
        const reading =
          target.kind === "org"
            ? await organisationPool(target.org, config.runnerGroup ?? "")
            : await repositoryPool(target.owner, target.repo);
        snapshots[pool] = { ...reading, url: config.url };
      }
      return snapshots;
    },
  };
}

export function scopeName(scope: PoolScope): string {
  return scope.kind === "org" ? `runner group ${scope.groupName} of ${scope.org}` : `repository ${scope.repository}`;
}

function runnerRef(runner: GuardRunner): GuardRunner {
  return { id: runner.id, name: runner.name };
}

async function once<T>(cache: Map<string, T>, key: string, read: () => Promise<T>): Promise<T> {
  const known = cache.get(key);
  if (known !== undefined) return known;
  const value = await read();
  cache.set(key, value);
  return value;
}
