import { Exit } from "@r5n/cli-core";
import { array, fail, object, optional, string } from "banditypes";
import { DEFAULT_BRANCH, UNKNOWN_AUTHOR } from "../constants";
import {
  type CreateLabelOptions,
  type CreatePrOptions,
  type CreateReleaseOptions,
  type FindPrOptions,
  GitProvider,
  type GitRelease,
  PROVIDER_REQUEST_FAILED,
  PUBLIC_HOSTS,
  type PullRequest,
  type UpdatePrOptions,
} from "./GitProvider";

type GitHubReleaseResponse = { tag_name: string; name: string | null; body: string | null; draft: boolean };

type GitHubRestPrResponse = {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: string;
  merged: boolean;
  merge_commit_sha: string | null;
  user: { login: string } | null;
  base: { ref: string } | null;
  head: { ref: string } | null;
  labels: { name: string }[] | null;
};

type GitHubCliPrResponse = {
  number: number;
  title: string;
  body: string | null;
  url: string;
  state: string;
  baseRefName: string;
  headRefName: string;
  author: { login: string } | null;
  labels: { name: string }[] | null;
  mergeCommit: { oid: string } | null;
};

const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const DECIMAL_RADIX = 10;
const GITHUB_FILE_LIMIT = 3000;
const filePathSchema = string().map((path) => (path.length > 0 ? path : fail()));
const githubFilePagesSchema = array(
  array(
    object({ filename: filePathSchema, previous_filename: filePathSchema.or(optional()), status: string() }).map(
      (file) => (file.status === "renamed" && file.previous_filename === undefined ? fail() : file),
    ),
  ),
);

function isGitHubReleaseResponse(value: unknown): value is GitHubReleaseResponse {
  if (typeof value !== "object" || value === null) return false;

  const release = value as Record<string, unknown>;
  return (
    typeof release.tag_name === "string" &&
    typeof release.draft === "boolean" &&
    (typeof release.name === "string" || release.name === null) &&
    (typeof release.body === "string" || release.body === null)
  );
}

export class GitHubProvider extends GitProvider {
  readonly name = "github" as const;

  private get apiPath(): string {
    return `repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
  }

  private get repository(): string {
    return this.isPublicHost ? `${this.owner}/${this.repo}` : `${this.host}/${this.owner}/${this.repo}`;
  }

  private get hostArgs(): string[] {
    return this.isPublicHost ? [] : ["--hostname", this.host];
  }

  private get isPublicHost(): boolean {
    return this.host === PUBLIC_HOSTS.github;
  }

  private async gh(operation: string, command: () => Promise<{ stdout: Buffer }>): Promise<string> {
    try {
      return (await command()).stdout.toString();
    } catch (error) {
      const stderr = error && typeof error === "object" && "stderr" in error ? String(error.stderr).trim() : "";
      throw new Exit(
        `Failed to ${operation} on ${this.repository}: ${stderr || error}`,
        "Check gh access and retry",
        1,
        { cause: error, tag: PROVIDER_REQUEST_FAILED },
      );
    }
  }

  async ensureAvailable(): Promise<void> {
    try {
      await Bun.$`which gh`.quiet();
    } catch {
      throw new Exit(
        "GitHub CLI (gh) is not installed",
        `Install from https://cli.github.com and run: gh auth login --hostname ${this.host}`,
      );
    }

    try {
      await Bun.$`gh auth status --hostname ${this.host}`.env({ ...process.env, GH_HOST: this.host }).quiet();
    } catch {
      throw new Exit(
        `GitHub CLI (gh) is not authenticated for ${this.host}`,
        `Run: gh auth login --hostname ${this.host}`,
      );
    }
  }

  async getDefaultBranch(): Promise<string> {
    const branch = await this.gh("read the default branch", () =>
      Bun.$`gh api ${this.apiPath} ${this.hostArgs} --jq .default_branch`.quiet(),
    );
    return branch.trim() || DEFAULT_BRANCH;
  }

  async findPr(options: FindPrOptions): Promise<PullRequest | null> {
    const optionalArgs: string[] = [];
    if (options.head) optionalArgs.push("--head", options.head);
    if (options.label) optionalArgs.push("--label", options.label);

    const output = await this.gh("list pull requests", () =>
      Bun.$`gh pr list --repo ${this.repository} --json number,url,title,body,labels,author,headRefName,baseRefName,mergeCommit,state --limit 1 ${optionalArgs}`.quiet(),
    );
    const [pr] = JSON.parse(output) as GitHubCliPrResponse[];
    return pr ? this.mapPrResponse(pr) : null;
  }

  async createPr(options: CreatePrOptions): Promise<PullRequest> {
    const created = await this.gh("create a pull request", () =>
      Bun.$`gh api ${this.apiPath}/pulls ${this.hostArgs} --method POST -f head=${options.head} -f base=${options.base} -f title=${options.title} -f body=${options.body}`.quiet(),
    );
    const prNumber = JSON.parse(created).number as number;

    if (options.labels && options.labels.length > 0) {
      const labelArgs = options.labels.flatMap((l) => ["-f", `labels[]=${l}`]);
      await this.gh(`label pull request #${prNumber}`, () =>
        Bun.$`gh api ${this.apiPath}/issues/${prNumber}/labels ${this.hostArgs} --method POST ${labelArgs}`.quiet(),
      );
    }

    return this.getPr(prNumber);
  }

  async updatePr(number: number, options: UpdatePrOptions): Promise<void> {
    const optionalArgs: string[] = [];
    if (options.title) optionalArgs.push("--title", options.title);
    if (options.body) optionalArgs.push("--body", options.body);

    await this.gh(`update pull request #${number}`, () =>
      Bun.$`gh pr edit ${number} --repo ${this.repository} ${optionalArgs}`.quiet(),
    );
  }

  async getPr(number: number): Promise<PullRequest> {
    try {
      const result = await Bun.$`gh api ${this.apiPath}/pulls/${number} ${this.hostArgs}`.quiet();
      const data = JSON.parse(result.stdout.toString());

      return this.mapRestApiResponse(data);
    } catch (error) {
      throw new Exit(`Failed to fetch PR #${number}`, "Make sure the PR exists and you have access", 1, {
        cause: error,
        tag: PROVIDER_REQUEST_FAILED,
      });
    }
  }

  async getPrFromCurrentBranch(): Promise<PullRequest> {
    try {
      const branch = (await Bun.$`git rev-parse --abbrev-ref HEAD`.quiet()).stdout.toString().trim();
      const result =
        await Bun.$`gh pr view ${branch} --repo ${this.repository} --json number,title,body,labels,author,headRefName,baseRefName,url,mergeCommit,state`.quiet();
      const data = JSON.parse(result.stdout.toString());

      return this.mapPrResponse(data);
    } catch (error) {
      throw new Exit("No PR found for current branch", "Make sure you have an open PR or provide a URL with --url", 1, {
        cause: error,
        tag: PROVIDER_REQUEST_FAILED,
      });
    }
  }

  async getPrCommits(number: number): Promise<string[]> {
    const output = await this.gh(`fetch PR #${number} commits`, () =>
      Bun.$`gh api ${this.apiPath}/pulls/${number}/commits ${this.hostArgs} --paginate --jq '.[].sha'`.quiet(),
    );
    return output.trim().split("\n").filter(Boolean);
  }

  async getPrFiles(number: number): Promise<string[]> {
    const output = await this.gh(`fetch PR #${number} files`, () =>
      Bun.$`gh api ${this.apiPath}/pulls/${number}/files ${this.hostArgs} --paginate --slurp`.quiet(),
    );
    const files = this.parsePrFiles(number, output);
    if (files.length >= GITHUB_FILE_LIMIT) {
      throw new Exit(
        `PR #${number} reaches the GitHub file limit`,
        "The complete changed file list cannot be established; create the stone from a complete local checkout",
      );
    }
    return [
      ...new Set(
        files.flatMap((file) =>
          file.status === "renamed" && file.previous_filename !== undefined
            ? [file.previous_filename, file.filename]
            : [file.filename],
        ),
      ),
    ];
  }

  private parsePrFiles(number: number, output: string) {
    try {
      return githubFilePagesSchema(JSON.parse(output)).flat();
    } catch (error) {
      throw new Exit(
        `Failed to fetch PR #${number} files on ${this.repository}: unexpected gh api response`,
        "Check GitHub access and retry the analysis",
        1,
        { cause: error, tag: PROVIDER_REQUEST_FAILED },
      );
    }
  }

  async ensureLabelExists(name: string, options?: CreateLabelOptions): Promise<void> {
    try {
      const description = options?.description ?? "";
      const colorArgs = options?.color ? ["--color", options.color] : [];
      await Bun.$`gh label create ${name} --repo ${this.repository} --description ${description} ${colorArgs} --force`.quiet();
    } catch {}
  }

  async getRelease(tag: string): Promise<GitRelease | null> {
    const endpoint = `${this.apiPath}/releases/tags/${encodeURIComponent(tag)}`;
    const result = await Bun.$`gh api ${endpoint} ${this.hostArgs} --include`.quiet().nothrow();
    const output = result.stdout.toString().replaceAll("\r\n", "\n");
    const [headers = "", ...bodyParts] = output.split("\n\n");
    const statusText = headers.match(/^HTTP\/\S+\s+(\d{3})\b/m)?.[1];
    const status = statusText ? Number.parseInt(statusText, DECIMAL_RADIX) : null;

    if (result.exitCode !== 0) {
      if (status === HTTP_NOT_FOUND) return null;

      const reason = status
        ? `GitHub API returned HTTP ${status}`
        : `gh api failed with exit code ${result.exitCode}; check authentication and network connectivity`;
      throw this.releaseReadError(tag, reason);
    }

    if (status !== HTTP_OK) {
      throw this.releaseReadError(tag, status ? `GitHub API returned HTTP ${status}` : "missing HTTP status");
    }

    let data: unknown;
    try {
      data = JSON.parse(bodyParts.join("\n\n"));
    } catch {
      throw this.releaseReadError(tag, "response was not valid JSON");
    }

    if (!isGitHubReleaseResponse(data)) {
      throw this.releaseReadError(tag, "response did not contain tag_name, name, and body");
    }

    return { draft: data.draft, notes: data.body ?? "", tag: data.tag_name, title: data.name ?? "" };
  }

  async createRelease(options: CreateReleaseOptions): Promise<void> {
    const prereleaseArgs = options.prerelease ? ["--prerelease"] : [];
    await this.gh(`create release ${options.tag}`, () =>
      Bun.$`gh release create ${options.tag} --repo ${this.repository} --title ${options.title} --notes ${options.notes} --verify-tag ${prereleaseArgs}`.quiet(),
    );
  }

  async deleteRelease(tag: string): Promise<void> {
    try {
      await Bun.$`gh release delete ${tag} --repo ${this.repository} --yes`.quiet();
    } catch {}
  }

  private mapRestApiResponse(data: GitHubRestPrResponse): PullRequest {
    return {
      author: data.user?.login ?? UNKNOWN_AUTHOR,
      baseBranch: data.base?.ref ?? DEFAULT_BRANCH,
      body: data.body ?? "",
      headBranch: data.head?.ref ?? "",
      labels: data.labels?.map((l) => l.name) ?? [],
      mergeCommitSha: data.merge_commit_sha,
      merged: data.merged,
      number: data.number,
      title: data.title,
      url: data.html_url,
    };
  }

  private mapPrResponse(data: GitHubCliPrResponse): PullRequest {
    return {
      author: data.author?.login ?? UNKNOWN_AUTHOR,
      baseBranch: data.baseRefName ?? DEFAULT_BRANCH,
      body: data.body ?? "",
      headBranch: data.headRefName ?? "",
      labels: data.labels?.map((l) => l.name) ?? [],
      mergeCommitSha: data.mergeCommit?.oid ?? null,
      merged: data.state === "MERGED",
      number: data.number,
      title: data.title,
      url: data.url,
    };
  }

  private releaseReadError(tag: string, reason: string): Error {
    return new Error(`Failed to fetch GitHub release "${tag}" from ${this.owner}/${this.repo}: ${reason}`);
  }
}
