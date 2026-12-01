import { boolean, fail, object, optional, string } from "banditypes";
import type { GitHubClient } from "./client";
import type { EtagCache } from "./etag-cache";
import type { RepositoryRef } from "./queued-jobs";
import { type RunnerGroup, runnerGroupsPath } from "./runner-groups";

export type ListedRepository = RepositoryRef & { archived: boolean; private: boolean };

export type GroupVisibility = "all" | "private" | "selected";

const GROUP_VISIBILITIES: readonly GroupVisibility[] = ["all", "private", "selected"];

const NAME_PATTERN = /^[A-Za-z0-9._-]+$/;

const nameSchema = string().map((value) => (NAME_PATTERN.test(value) ? value : fail()));
const repositorySchema = object({
  archived: boolean().or(optional()),
  name: nameSchema,
  owner: object({ login: nameSchema }),
  private: boolean(),
}).map(
  (repository): ListedRepository => ({
    archived: repository.archived ?? false,
    owner: repository.owner.login,
    private: repository.private,
    repo: repository.name,
  }),
);

export function isGroupVisibility(value: string): value is GroupVisibility {
  return (GROUP_VISIBILITIES as readonly string[]).includes(value);
}

export async function listOrganisationRepositories(
  client: GitHubClient,
  org: string,
  cache?: EtagCache<ListedRepository>,
): Promise<ListedRepository[]> {
  return client.paginate({
    cache,
    item: repositorySchema,
    operation: `List the repositories of ${org}`,
    path: `/orgs/${encodeURIComponent(org)}/repos?type=all`,
  });
}

export async function listGroupRepositories(
  client: GitHubClient,
  org: string,
  group: Pick<RunnerGroup, "id" | "name">,
  cache?: EtagCache<ListedRepository>,
): Promise<ListedRepository[]> {
  return client.paginate({
    cache,
    item: repositorySchema,
    key: "repositories",
    operation: `List the repositories that may use the runner group ${group.name} of ${org}`,
    path: `${runnerGroupsPath(org)}/${group.id}/repositories`,
  });
}

export async function admittedRepositories(
  client: GitHubClient,
  org: string,
  group: RunnerGroup & { visibility: GroupVisibility },
  cache?: EtagCache<ListedRepository>,
): Promise<RepositoryRef[]> {
  const listed =
    group.visibility === "selected"
      ? await listGroupRepositories(client, org, group, cache)
      : await listOrganisationRepositories(client, org, cache);
  return listed
    .filter((repository) => !repository.archived)
    .filter((repository) => (group.visibility === "private" ? repository.private : true))
    .filter((repository) => repository.private || group.allowsPublicRepositories === true)
    .map(({ owner, repo }) => ({ owner, repo }));
}
