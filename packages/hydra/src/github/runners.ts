import { boolean, fail, number, object, string } from "banditypes";
import { describeGitHubTarget, type GitHubTarget } from "../providers/github-url";
import { GitHubApiError, type GitHubClient } from "./client";
import type { CredentialsKind } from "./credentials";

export type GitHubRunner = { busy: boolean; id: number; name: string; status: string };

export type RunnerDeletion = "busy" | "deleted" | "gone";

const HTTP_NOT_FOUND = 404;
const HTTP_UNPROCESSABLE = 422;
const OFFLINE = "offline";

const runnerIdSchema = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
export const githubRunnerSchema = object({ busy: boolean(), id: runnerIdSchema, name: string(), status: string() });
export const noContent = (): undefined => undefined;

export function runnersPath(target: GitHubTarget): string {
  const scope =
    target.kind === "repo"
      ? `repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`
      : `orgs/${encodeURIComponent(target.org)}`;
  return `/${scope}/actions/runners`;
}

export function isOffline(runner: GitHubRunner): boolean {
  return runner.status === OFFLINE;
}

export async function listRunners(client: GitHubClient, target: GitHubTarget): Promise<GitHubRunner[]> {
  return client.paginate({
    item: githubRunnerSchema,
    key: "runners",
    operation: `List the runners of ${describeGitHubTarget(target)}`,
    path: runnersPath(target),
  });
}

export async function getRunner(
  client: GitHubClient,
  target: GitHubTarget,
  id: number,
): Promise<GitHubRunner | undefined> {
  try {
    return await client.request({
      operation: `Read runner ${id} of ${describeGitHubTarget(target)}`,
      path: `${runnersPath(target)}/${id}`,
      schema: githubRunnerSchema,
    });
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === HTTP_NOT_FOUND) return undefined;
    throw error;
  }
}

export async function deleteRunner(client: GitHubClient, target: GitHubTarget, id: number): Promise<RunnerDeletion> {
  try {
    await client.request({
      method: "DELETE",
      operation: `Delete runner ${id} of ${describeGitHubTarget(target)}`,
      path: `${runnersPath(target)}/${id}`,
      schema: noContent,
    });
    return "deleted";
  } catch (error) {
    if (!(error instanceof GitHubApiError)) throw error;
    if (error.status === HTTP_NOT_FOUND) return "gone";
    if (error.status === HTTP_UNPROCESSABLE) return "busy";
    throw error;
  }
}

export function runnerPermissionHint(kind: CredentialsKind, target: GitHubTarget): string {
  switch (kind) {
    case "app":
      return target.kind === "repo"
        ? "The GitHub App needs the Administration repository permission (read and write) on the repository"
        : "The GitHub App needs the Self-hosted runners organisation permission (read and write)";
    case "gh":
      return target.kind === "repo" ? "gh needs admin access to the repository" : "gh needs the admin:org scope";
  }
}
