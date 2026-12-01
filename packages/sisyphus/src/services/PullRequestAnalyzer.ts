import type { ConfigManager } from "@r5n/cli-core";
import { Exit } from "@r5n/cli-core";
import { OTHER_COMMIT_TYPE, SHORT_HASH_LENGTH } from "../constants";
import { BumpType, Commit, type CommitInfo, higherBump } from "../domain";
import {
  createGitProvider,
  detectRemoteInfo,
  type GitProvider,
  type MergeMethod,
  type PullRequest,
  parsePrUrl,
  remoteHost,
} from "../providers";
import type { SisyphusConfig } from "../types";
import { buildPackagePathMap, findAffectedPackages } from "../utils";
import { WorkspaceScanner } from "./WorkspaceScanner";

type AnalysisContext = { provider: GitProvider; packagePaths: Map<string, string>; isSinglePackage: boolean };

type AnalysedCommits = { commits: CommitInfo[]; affectedPackages: Set<string> };

const IDENTITY_FORMAT = "%an%x00%ae%x00%aI%x00%s";
const MERGE_PARENT_COUNT = 2;
const FEATURE_COMMIT_TYPE = "feat";

export type PullRequestInfo = {
  number: number;
  title: string;
  body: string;
  branch: string;
  baseBranch: string;
  labels: string[];
  author: string;
  url: string;
  merged: boolean;
  mergeCommitSha: string | null;
};

export type PrAnalysisResult = {
  pr: PullRequestInfo;
  commits: CommitInfo[];
  packages: Set<string>;
  suggestedBump: BumpType | null;
};

export class PullRequestAnalyzer {
  private provider: GitProvider | null = null;

  constructor(private config: ConfigManager<SisyphusConfig>) {}

  async analyze(url?: string): Promise<PrAnalysisResult> {
    const provider = await this.getProvider();

    const pr = url ? await this.fetchFromUrl(provider, url) : await this.fetchFromCurrentBranch(provider);

    const isSinglePackage = this.config.get("single");
    const { packages } = await WorkspaceScanner.scan({ single: isSinglePackage });
    const packagePaths = buildPackagePathMap(packages);

    const ctx: AnalysisContext = { isSinglePackage, packagePaths, provider };

    const { commits, affectedPackages } = pr.merged
      ? await this.analyzeAfterMerge(pr, ctx)
      : await this.analyzeBeforeMerge(pr, ctx);

    const suggestedBump = this.inferBumpFromLabels(pr.labels) ?? this.inferBumpFromTitle(pr.title);

    return { commits, packages: affectedPackages, pr, suggestedBump };
  }

  private async analyzeBeforeMerge(pr: PullRequestInfo, ctx: AnalysisContext): Promise<AnalysedCommits> {
    const parsedCommits = await Commit.inRange(pr.baseBranch, pr.branch);
    return this.processCommits(parsedCommits, ctx);
  }

  private async analyzeAfterMerge(pr: PullRequestInfo, ctx: AnalysisContext): Promise<AnalysedCommits> {
    const mergeMethod = await this.detectMergeMethod(pr.mergeCommitSha);

    if (mergeMethod === "squash") {
      return this.analyzeSquashMerge(pr, ctx);
    }

    return this.analyzeMergeCommit(pr, ctx);
  }

  private async analyzeSquashMerge(pr: PullRequestInfo, ctx: AnalysisContext): Promise<AnalysedCommits> {
    const hashes = await ctx.provider.getPrCommits(pr.number);
    if (pr.mergeCommitSha) {
      const landed = hashes.includes(pr.mergeCommitSha)
        ? hashes
        : await this.findRebasedCommits(pr.mergeCommitSha, hashes);
      const parsedCommits = landed ? await Promise.all(landed.map((hash) => Commit.fromHash(hash))) : [];
      if (landed && parsedCommits.every((commit) => commit !== null)) return this.processCommits(parsedCommits, ctx);
    }
    const files = await ctx.provider.getPrFiles(pr.number);
    if (files.length === 0)
      throw new Exit(
        `Could not determine changed files for PR #${pr.number}`,
        "Check provider access and retry the analysis",
      );
    const affectedPackages = findAffectedPackages(files, ctx.packagePaths, ctx.isSinglePackage);
    if (!pr.mergeCommitSha) return { affectedPackages, commits: [] };

    const commit: CommitInfo = {
      body: pr.body || undefined,
      hash: pr.mergeCommitSha.slice(0, SHORT_HASH_LENGTH),
      message: pr.title,
      packages: [...affectedPackages],
      subject: pr.title,
      type: this.inferCommitType(pr.title),
    };

    return { affectedPackages, commits: [commit] };
  }

  private async findRebasedCommits(mergeCommitSha: string, originals: readonly string[]): Promise<string[] | null> {
    if (originals.length === 0) return null;

    const walk =
      await Bun.$`git rev-list --first-parent --no-merges ${`--max-count=${originals.length}`} ${mergeCommitSha}`
        .quiet()
        .nothrow();
    const rebased = walk.exitCode === 0 ? walk.stdout.toString().split("\n").filter(Boolean).reverse() : [];
    if (rebased.length !== originals.length) return null;

    const [rebasedIdentities, originalIdentities] = await Promise.all([
      this.readIdentities(rebased),
      this.readIdentities(originals),
    ]);
    return rebasedIdentities !== null && rebasedIdentities === originalIdentities ? rebased : null;
  }

  private async readIdentities(hashes: readonly string[]): Promise<string | null> {
    const result = await Bun.$`git show --no-patch --no-walk=unsorted ${`--format=${IDENTITY_FORMAT}`} ${hashes}`
      .quiet()
      .nothrow();
    return result.exitCode === 0 ? result.stdout.toString() : null;
  }

  private async analyzeMergeCommit(pr: PullRequestInfo, ctx: AnalysisContext): Promise<AnalysedCommits> {
    if (!pr.mergeCommitSha) {
      return { affectedPackages: new Set(), commits: [] };
    }

    const parsedCommits = await Commit.fromMerge(pr.mergeCommitSha);
    return this.processCommits(parsedCommits, ctx);
  }

  private processCommits(parsedCommits: Commit[], ctx: AnalysisContext): AnalysedCommits {
    const commits: CommitInfo[] = [];
    const affectedPackages = new Set<string>();

    for (const commit of parsedCommits) {
      const pkgs = findAffectedPackages(commit.files, ctx.packagePaths, ctx.isSinglePackage);
      if (pkgs.size === 0) continue;

      commits.push(commit.toInfo([...pkgs]));

      for (const pkg of pkgs) {
        affectedPackages.add(pkg);
      }
    }

    return { affectedPackages, commits };
  }

  private async detectMergeMethod(mergeCommitSha: string | null): Promise<MergeMethod> {
    if (!mergeCommitSha) return "squash";

    const parentCount = await this.getCommitParentCount(mergeCommitSha);

    if (parentCount === MERGE_PARENT_COUNT) return "merge";
    return "squash";
  }

  private async getCommitParentCount(sha: string): Promise<number> {
    try {
      const result = await Bun.$`git rev-parse ${sha}^@`.quiet().nothrow();
      if (result.exitCode !== 0) return 1;
      const parents = result.stdout.toString().trim().split("\n").filter(Boolean);
      return parents.length;
    } catch {
      return 1;
    }
  }

  private inferCommitType(title: string): string {
    const match = title.match(/^(\w+)(?:\(.*?\))?!?:/);
    return match?.[1] ?? OTHER_COMMIT_TYPE;
  }

  private async getProvider(): Promise<GitProvider> {
    if (!this.provider) {
      this.provider = await createGitProvider(undefined, this.config.get("provider"));
    }
    return this.provider;
  }

  private async fetchFromCurrentBranch(provider: GitProvider): Promise<PullRequestInfo> {
    const pr = await provider.getPrFromCurrentBranch();
    return this.mapPullRequest(pr);
  }

  private async fetchFromUrl(provider: GitProvider, url: string): Promise<PullRequestInfo> {
    const remoteInfo = await detectRemoteInfo(this.config.get("provider"));
    const urlInfo = parsePrUrl(url, remoteInfo ?? undefined);

    if (!urlInfo) {
      throw new Exit("Invalid PR URL", "Expected a PR/MR URL from GitHub, GitLab, or Bitbucket");
    }

    if (urlInfo.provider !== provider.name) {
      throw new Exit(
        `PR URL is from ${urlInfo.provider}, but repository is on ${provider.name}`,
        "Make sure the PR URL matches the repository provider",
      );
    }

    if (
      !remoteInfo ||
      urlInfo.host !== remoteHost(remoteInfo) ||
      remoteInfo.owner.toLowerCase() !== urlInfo.owner.toLowerCase() ||
      remoteInfo.repo.toLowerCase() !== urlInfo.repo.toLowerCase()
    ) {
      throw new Exit(
        "PR URL does not match this repository",
        "Use a PR/MR URL from the repository configured as origin",
      );
    }

    const pr = await provider.getPr(urlInfo.number);
    return this.mapPullRequest(pr);
  }

  private mapPullRequest({ headBranch, ...pr }: PullRequest): PullRequestInfo {
    return { ...pr, branch: headBranch };
  }

  inferBumpFromLabels(labels: string[]): BumpType | null {
    const mapping = this.config.get("pr").labelMapping;
    let suggested: BumpType | null = null;

    for (const label of labels) {
      const labelLower = label.toLowerCase();

      for (const [key, bump] of Object.entries(mapping)) {
        if (labelLower !== key.toLowerCase()) continue;
        suggested = suggested ? higherBump(suggested, bump as BumpType) : (bump as BumpType);
      }
    }

    return suggested;
  }

  inferBumpFromTitle(title: string): BumpType | null {
    const commit = Commit.parse("", title, "");
    if (commit.breaking) return BumpType.Major;
    if (commit.type === OTHER_COMMIT_TYPE) return null;
    return commit.type === FEATURE_COMMIT_TYPE ? BumpType.Minor : BumpType.Patch;
  }
}
