import { array, boolean, enums, fail, number, object, optional, string } from "banditypes";
import type { GitHubClient } from "./client";
import { repositoryPath } from "./queued-jobs";
import { runnerGroupsPath } from "./runner-groups";

export const APPROVAL_POLICIES = [
  "first_time_contributors_new_to_github",
  "first_time_contributors",
  "all_external_contributors",
] as const;

export type ApprovalPolicy = (typeof APPROVAL_POLICIES)[number];

export type PrivateForkSettings = {
  requireApproval: boolean;
  runWorkflows: boolean;
  sendSecrets: boolean;
  sendWriteTokens: boolean;
};

export type ForkPolicy = { approval?: ApprovalPolicy; privateRepositories?: PrivateForkSettings };

export type RepositoryAccess = { id: number; name: string };

export type RunnerGroupSettings = {
  allowsPublicRepositories: boolean;
  default: boolean;
  id: number;
  name: string;
  restrictedToWorkflows: boolean;
  selectedWorkflows: string[];
  visibility: string;
};

export type RepositoryVisibility = "internal" | "private" | "public";

const PUBLIC: RepositoryVisibility = "public";

const idSchema = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const approvalSchema = object({ approval_policy: enums(APPROVAL_POLICIES) }).map((value) => value.approval_policy);
const privateForkSchema = object({
  require_approval_for_fork_pr_workflows: boolean(),
  run_workflows_from_fork_pull_requests: boolean(),
  send_secrets_and_variables: boolean(),
  send_write_tokens_to_workflows: boolean(),
}).map(
  (value): PrivateForkSettings => ({
    requireApproval: value.require_approval_for_fork_pr_workflows,
    runWorkflows: value.run_workflows_from_fork_pull_requests,
    sendSecrets: value.send_secrets_and_variables,
    sendWriteTokens: value.send_write_tokens_to_workflows,
  }),
);
const groupSchema = object({
  allows_public_repositories: boolean(),
  default: boolean(),
  id: idSchema,
  name: string(),
  restricted_to_workflows: boolean().or(optional()),
  selected_workflows: array(string()).or(optional()),
  visibility: string(),
}).map(
  (group): RunnerGroupSettings => ({
    allowsPublicRepositories: group.allows_public_repositories,
    default: group.default,
    id: group.id,
    name: group.name,
    restrictedToWorkflows: group.restricted_to_workflows ?? false,
    selectedWorkflows: [...(group.selected_workflows ?? [])].sort(),
    visibility: group.visibility,
  }),
);
const accessSchema = object({ full_name: string(), id: idSchema }).map(
  (repository): RepositoryAccess => ({ id: repository.id, name: repository.full_name }),
);
const repositorySchema = object({
  private: boolean(),
  visibility: enums(["internal", "private", "public"] as const).or(optional()),
}).map((repository): RepositoryVisibility => repository.visibility ?? (repository.private ? "private" : PUBLIC));

function organisationPath(org: string): string {
  return `/orgs/${encodeURIComponent(org)}/actions/permissions`;
}

export async function readOrganisationForkPolicy(client: GitHubClient, org: string): Promise<ForkPolicy> {
  const path = organisationPath(org);
  const privateRepositories = await client.request({
    operation: `Read the fork pull request settings for private repositories of ${org}`,
    path: `${path}/fork-pr-workflows-private-repos`,
    schema: privateForkSchema,
  });
  const approval = await client.request({
    operation: `Read the fork pull request approval policy of ${org}`,
    path: `${path}/fork-pr-contributor-approval`,
    schema: approvalSchema,
  });
  return { approval, privateRepositories };
}

export async function readRepositoryVisibility(
  client: GitHubClient,
  owner: string,
  repo: string,
): Promise<RepositoryVisibility> {
  return client.request({
    operation: `Read the visibility of ${owner}/${repo}`,
    path: repositoryPath({ owner, repo }),
    schema: repositorySchema,
  });
}

export async function readRepositoryForkPolicy(
  client: GitHubClient,
  owner: string,
  repo: string,
  visibility: RepositoryVisibility,
): Promise<ForkPolicy> {
  const path = `${repositoryPath({ owner, repo })}/actions/permissions`;
  if (visibility === PUBLIC) {
    const approval = await client.request({
      operation: `Read the fork pull request approval policy of ${owner}/${repo}`,
      path: `${path}/fork-pr-contributor-approval`,
      schema: approvalSchema,
    });
    return { approval };
  }
  const privateRepositories = await client.request({
    operation: `Read the fork pull request settings of ${owner}/${repo}`,
    path: `${path}/fork-pr-workflows-private-repos`,
    schema: privateForkSchema,
  });
  return { privateRepositories };
}

export async function listRunnerGroupSettings(client: GitHubClient, org: string): Promise<RunnerGroupSettings[]> {
  return client.paginate({
    item: groupSchema,
    key: "runner_groups",
    operation: `List the runner groups of ${org} with their settings`,
    path: runnerGroupsPath(org),
  });
}

export async function listRunnerGroupAccess(
  client: GitHubClient,
  org: string,
  group: Pick<RunnerGroupSettings, "id" | "name">,
): Promise<RepositoryAccess[]> {
  const repositories = await client.paginate({
    item: accessSchema,
    key: "repositories",
    operation: `List the repositories that may use the runner group ${group.name} of ${org}`,
    path: `${runnerGroupsPath(org)}/${group.id}/repositories`,
  });
  return repositories.sort((a, b) => a.id - b.id);
}
