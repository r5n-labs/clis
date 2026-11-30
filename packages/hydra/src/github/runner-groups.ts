import { boolean, fail, number, object, optional, string } from "banditypes";
import type { GitHubClient } from "./client";
import type { EtagCache } from "./etag-cache";
import { type GitHubRunner, githubRunnerSchema } from "./runners";

export type RunnerGroup = {
  allowsPublicRepositories?: boolean;
  default: boolean;
  id: number;
  name: string;
  visibility: string;
};

const SELECTED_VISIBILITY = "selected";

const idSchema = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const groupSchema = object({
  allows_public_repositories: boolean().or(optional()),
  default: boolean(),
  id: idSchema,
  name: string(),
  visibility: string(),
}).map(
  (group): RunnerGroup => ({
    allowsPublicRepositories: group.allows_public_repositories,
    default: group.default,
    id: group.id,
    name: group.name,
    visibility: group.visibility,
  }),
);
const memberSchema = object({ id: idSchema });
const noContent = (): undefined => undefined;

export function runnerGroupsPath(org: string): string {
  return `/orgs/${encodeURIComponent(org)}/actions/runner-groups`;
}

export async function listRunnerGroups(
  client: GitHubClient,
  org: string,
  cache?: EtagCache<RunnerGroup>,
): Promise<RunnerGroup[]> {
  return client.paginate({
    cache,
    item: groupSchema,
    key: "runner_groups",
    operation: `List the runner groups of ${org}`,
    path: runnerGroupsPath(org),
  });
}

export async function findRunnerGroup(
  client: GitHubClient,
  org: string,
  name: string,
  cache?: EtagCache<RunnerGroup>,
): Promise<RunnerGroup | undefined> {
  const groups = await listRunnerGroups(client, org, cache);
  return groups.find((group) => group.name.toLowerCase() === name.toLowerCase());
}

export async function createClosedRunnerGroup(client: GitHubClient, org: string, name: string): Promise<RunnerGroup> {
  return client.request({
    body: { allows_public_repositories: false, name, selected_repository_ids: [], visibility: SELECTED_VISIBILITY },
    method: "POST",
    operation: `Create the runner group ${name} in ${org}`,
    path: runnerGroupsPath(org),
    schema: groupSchema,
  });
}

export async function runnerGroupRepositoryCount(
  client: GitHubClient,
  org: string,
  group: RunnerGroup,
): Promise<number> {
  const repositories = await client.paginate({
    item: memberSchema,
    key: "repositories",
    operation: `List the repositories that may use the runner group ${group.name} of ${org}`,
    path: `${runnerGroupsPath(org)}/${group.id}/repositories`,
  });
  return repositories.length;
}

export async function listGroupRunners(client: GitHubClient, org: string, group: RunnerGroup): Promise<GitHubRunner[]> {
  return client.paginate({
    item: githubRunnerSchema,
    key: "runners",
    operation: `List the runners in the runner group ${group.name} of ${org}`,
    path: `${runnerGroupsPath(org)}/${group.id}/runners`,
  });
}

export async function moveRunnerToGroup(
  client: GitHubClient,
  org: string,
  group: RunnerGroup,
  runnerId: number,
): Promise<void> {
  await client.request({
    method: "PUT",
    operation: `Move runner ${runnerId} of ${org} into the runner group ${group.name}`,
    path: `${runnerGroupsPath(org)}/${group.id}/runners/${runnerId}`,
    schema: noContent,
  });
}

export function closedGroupProblem(group: RunnerGroup, repositories: number): string | undefined {
  if (group.default) return "it is the default group, which every repository may use";
  if (group.visibility !== SELECTED_VISIBILITY) return `its visibility is ${group.visibility}, not selected`;
  if (group.allowsPublicRepositories) return "it allows public repositories";
  if (repositories > 0) return `${repositories} repository(ies) may use it`;
  return undefined;
}
