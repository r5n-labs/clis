import { Exit } from "@r5n/cli-core";
import { array, boolean, fail, object, string } from "banditypes";
import { DEFAULT_BRANCH, UNKNOWN_AUTHOR } from "../constants";
import {
  type CreateLabelOptions,
  type CreatePrOptions,
  type CreateReleaseOptions,
  type FindPrOptions,
  GitProvider,
  type GitRelease,
  PROVIDER_REQUEST_FAILED,
  type PullRequest,
  type RemoteInfo,
  type UpdatePrOptions,
} from "./GitProvider";

type GitLabMrResponse = {
  iid: number;
  title: string;
  description: string | null;
  web_url: string;
  state: string;
  target_branch: string;
  source_branch: string;
  merge_commit_sha: string | null;
  author: { username: string } | null;
  labels: string[];
};

type GitLabReleaseResponse = { tag_name: string; name: string; description: string | null };

const DEFAULT_API_URL = "https://gitlab.com/api/v4";
const HTTP_NOT_FOUND = 404;
const TOKEN_PATTERN = /Token found:\s*(\S+)/;
const filePathSchema = string().map((path) => (path.length > 0 ? path : fail()));
const gitlabChangesSchema = object({
  changes: array(object({ new_path: filePathSchema, old_path: filePathSchema })),
  overflow: boolean(),
});

export class GitLabProvider extends GitProvider {
  readonly name = "gitlab" as const;

  private authHeader: Record<string, string> = {};
  private apiUrl: string;
  private projectPath: string;

  constructor(info: RemoteInfo) {
    super(info);
    this.apiUrl = process.env.CI_API_V4_URL ?? DEFAULT_API_URL;
    this.projectPath = encodeURIComponent(`${this.owner}/${this.repo}`);
  }

  async ensureAvailable(): Promise<void> {
    this.authHeader = await this.resolveAuth();
  }

  async getDefaultBranch(): Promise<string> {
    try {
      const data = await this.api<{ default_branch: string }>(`/projects/${this.projectPath}`);
      return data.default_branch || DEFAULT_BRANCH;
    } catch (error) {
      throw this.requestFailed("read the default branch", error);
    }
  }

  async findPr(options: FindPrOptions): Promise<PullRequest | null> {
    const params = new URLSearchParams({ per_page: "1", state: "opened" });
    if (options.head) params.set("source_branch", options.head);
    if (options.label) params.set("labels", options.label);

    let mrs: GitLabMrResponse[];
    try {
      mrs = await this.api<GitLabMrResponse[]>(`/projects/${this.projectPath}/merge_requests?${params}`);
    } catch (error) {
      throw this.requestFailed("list merge requests", error);
    }

    const [mr] = mrs;
    return mr ? this.mapMrResponse(mr) : null;
  }

  private requestFailed(operation: string, error: unknown): Exit {
    const detail = error instanceof Error ? error.message : String(error);
    return new Exit(
      `Failed to ${operation} on ${this.owner}/${this.repo}: ${detail}`,
      "Check GitLab access and retry",
      1,
      { cause: error, tag: PROVIDER_REQUEST_FAILED },
    );
  }

  async createPr(options: CreatePrOptions): Promise<PullRequest> {
    const body: Record<string, unknown> = {
      description: options.body,
      source_branch: options.head,
      target_branch: options.base,
      title: options.title,
    };

    if (options.labels?.length) {
      body.labels = options.labels.join(",");
    }

    const data = await this.api<GitLabMrResponse>(`/projects/${this.projectPath}/merge_requests`, {
      body: JSON.stringify(body),
      method: "POST",
    });

    return this.mapMrResponse(data);
  }

  async updatePr(number: number, options: UpdatePrOptions): Promise<void> {
    const body: Record<string, string> = {};
    if (options.title) body.title = options.title;
    if (options.body) body.description = options.body;

    await this.api(`/projects/${this.projectPath}/merge_requests/${number}`, {
      body: JSON.stringify(body),
      method: "PUT",
    });
  }

  async getPr(number: number): Promise<PullRequest> {
    try {
      const data = await this.api<GitLabMrResponse>(`/projects/${this.projectPath}/merge_requests/${number}`);
      return this.mapMrResponse(data);
    } catch {
      throw new Exit(`Failed to fetch MR !${number}`, "Make sure the MR exists and you have access");
    }
  }

  async getPrFromCurrentBranch(): Promise<PullRequest> {
    try {
      const result = await Bun.$`git rev-parse --abbrev-ref HEAD`.quiet();
      const branch = result.stdout.toString().trim();

      const params = new URLSearchParams({ per_page: "1", source_branch: branch, state: "opened" });
      const mrs = await this.api<GitLabMrResponse[]>(`/projects/${this.projectPath}/merge_requests?${params}`);

      if (!mrs[0]) throw new Error("No MR found");
      return this.mapMrResponse(mrs[0]);
    } catch {
      throw new Exit("No MR found for current branch", "Make sure you have an open MR or provide a URL with --url");
    }
  }

  async getPrCommits(number: number): Promise<string[]> {
    try {
      const commits = await this.api<{ id: string }[]>(
        `/projects/${this.projectPath}/merge_requests/${number}/commits`,
      );
      return commits.map((c) => c.id);
    } catch {
      return [];
    }
  }

  async getPrFiles(number: number): Promise<string[]> {
    try {
      const data = gitlabChangesSchema(
        await this.api<unknown>(`/projects/${this.projectPath}/merge_requests/${number}/changes`),
      );
      if (data.overflow) {
        throw new Exit(
          `GitLab file list is incomplete for MR !${number}`,
          "Create the stone from a complete local checkout; GitLab reported truncated changes",
        );
      }
      return [...new Set(data.changes.flatMap((change) => [change.old_path, change.new_path]))];
    } catch (error) {
      if (error instanceof Exit) throw error;
      throw new Exit(`Failed to fetch MR !${number} files`, "Check GitLab access and retry the analysis");
    }
  }

  async ensureLabelExists(name: string, options?: CreateLabelOptions): Promise<void> {
    try {
      const body: Record<string, string> = { name };
      if (options?.description) body.description = options.description;
      if (options?.color) body.color = `#${options.color}`;

      await this.api(`/projects/${this.projectPath}/labels`, { body: JSON.stringify(body), method: "POST" });
    } catch {}
  }

  async getRelease(tag: string): Promise<GitRelease | null> {
    const data = await this.api<GitLabReleaseResponse>(
      `/projects/${this.projectPath}/releases/${encodeURIComponent(tag)}`,
      undefined,
      true,
    );

    if (data === undefined) return null;
    if (!isGitLabReleaseResponse(data)) {
      throw new Error(`GitLab release response for ${tag} did not contain tag_name, name, and description`);
    }
    return { draft: false, notes: data.description ?? "", tag: data.tag_name, title: data.name };
  }

  async createRelease(options: CreateReleaseOptions): Promise<void> {
    await this.api(`/projects/${this.projectPath}/releases`, {
      body: JSON.stringify({ description: options.notes, name: options.title, tag_name: options.tag }),
      method: "POST",
    });
  }

  async deleteRelease(tag: string): Promise<void> {
    try {
      await this.api(`/projects/${this.projectPath}/releases/${encodeURIComponent(tag)}`, { method: "DELETE" });
    } catch {}
  }

  private async resolveAuth(): Promise<Record<string, string>> {
    if (process.env.GITLAB_TOKEN) return { "PRIVATE-TOKEN": process.env.GITLAB_TOKEN };
    if (process.env.CI_JOB_TOKEN) return { "JOB-TOKEN": process.env.CI_JOB_TOKEN };

    const token = await this.readGlabToken(new URL(this.apiUrl).hostname);
    if (token) return { Authorization: `Bearer ${token}` };

    throw new Exit(
      "GitLab token not found",
      "Set GITLAB_TOKEN environment variable or install glab CLI and run: glab auth login",
    );
  }

  private async readGlabToken(host: string): Promise<string | undefined> {
    try {
      const result = await Bun.$`glab auth status --hostname ${host} --show-token`.quiet().nothrow();
      if (result.exitCode !== 0) return undefined;
      return (result.stdout.toString() + result.stderr.toString()).match(TOKEN_PATTERN)?.[1];
    } catch {
      return undefined;
    }
  }

  private async api<T>(path: string, options?: RequestInit): Promise<T>;
  private async api<T>(path: string, options: RequestInit | undefined, allowNotFound: true): Promise<T | undefined>;
  private async api<T>(path: string, options?: RequestInit, allowNotFound = false): Promise<T | undefined> {
    const response = await fetch(`${this.apiUrl}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...this.authHeader, ...options?.headers },
    });

    if (allowNotFound && response.status === HTTP_NOT_FOUND) return undefined;

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`GitLab API error: ${response.status} ${response.statusText}${body ? ` — ${body}` : ""}`);
    }

    return response.json() as Promise<T>;
  }

  private mapMrResponse(data: GitLabMrResponse): PullRequest {
    return {
      author: data.author?.username ?? UNKNOWN_AUTHOR,
      baseBranch: data.target_branch ?? DEFAULT_BRANCH,
      body: data.description ?? "",
      headBranch: data.source_branch ?? "",
      labels: data.labels ?? [],
      mergeCommitSha: data.merge_commit_sha,
      merged: data.state === "merged",
      number: data.iid,
      title: data.title,
      url: data.web_url,
    };
  }
}

function isGitLabReleaseResponse(value: unknown): value is GitLabReleaseResponse {
  if (typeof value !== "object" || value === null) return false;
  const release = value as Record<string, unknown>;
  return (
    typeof release.tag_name === "string" &&
    typeof release.name === "string" &&
    (typeof release.description === "string" || release.description === null)
  );
}
