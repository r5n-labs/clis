import { type ConfigManager, Exit } from "@r5n/cli-core";
import { COMMIT_TYPE_ORDER, COMMIT_TYPE_ORDER_FALLBACK, SISYPHUS_DEFAULT_CONFIG } from "../constants";
import {
  BumpType,
  Commit,
  type CommitInfo,
  nonEmpty,
  OTHER_COMMIT_TYPE,
  type Package,
  type StoneData,
} from "../domain";
import type { SisyphusConfig } from "../types";
import { buildPackagePathMap, findAffectedPackages } from "../utils";
import { collectDependents, type DependentsOptions, isIgnoredPackage } from "./dependency-graph";
import { StoneManager } from "./StoneManager";
import { WorkspaceScanner } from "./WorkspaceScanner";

const COMMIT_TYPE_TO_BUMP: Record<string, BumpType> = {
  build: BumpType.Patch,
  chore: BumpType.Patch,
  ci: BumpType.Patch,
  docs: BumpType.Patch,
  feat: BumpType.Minor,
  fix: BumpType.Patch,
  perf: BumpType.Patch,
  refactor: BumpType.Patch,
  style: BumpType.Patch,
  test: BumpType.Patch,
  [OTHER_COMMIT_TYPE]: BumpType.Patch,
};

const TEMPLATE_PLACEHOLDER = /\{message\}|\{packages\}|\{versions\}/;
const REGEXP_SPECIAL_CHARACTERS = /[.*+?^${}()|[\]\\]/g;
const RELEASE_COMMIT_BODY = /^- \S+@\S+(?:\n- \S+@\S+)*(?:\n\n[\s\S]*)?$/;

type SkipRules = { authors: readonly string[]; patterns: readonly RegExp[]; releaseSubject: RegExp };

function escapeRegExp(text: string): string {
  return text.replace(REGEXP_SPECIAL_CHARACTERS, "\\$&");
}

function releaseSubjectPattern(template: string): RegExp {
  return new RegExp(`^${template.split(TEMPLATE_PLACEHOLDER).map(escapeRegExp).join(".+")}$`);
}

function compileSkipPatterns(patterns: readonly string[]): RegExp[] {
  return patterns.map((pattern) => {
    try {
      return new RegExp(pattern, "i");
    } catch (error) {
      throw new Exit(`Invalid regex pattern in commits.skip.messagePatterns: "${pattern}"`, undefined, 1, {
        cause: error,
      });
    }
  });
}

export type CommitGroup = { message: string; bump: BumpType; packages: Set<string>; commits: CommitInfo[] };

export type AnalyzeOptions = { filter?: string; single?: boolean };

export class CommitAnalyzer {
  private stoneManager: StoneManager;

  constructor(private config: ConfigManager<SisyphusConfig>) {
    this.stoneManager = new StoneManager(config);
  }

  async analyze(options: AnalyzeOptions = {}): Promise<CommitGroup[]> {
    const skipConfig = this.config.get("commits")?.skip ?? SISYPHUS_DEFAULT_CONFIG.commits.skip;
    const rules: SkipRules = {
      authors: skipConfig.authors,
      patterns: compileSkipPatterns(skipConfig.messagePatterns),
      releaseSubject: releaseSubjectPattern(this.config.get("commit").message),
    };

    let commits = await this.getCommitsSinceLastRelease();
    if (commits.length === 0) return [];

    commits = commits.filter((c) => !this.shouldSkipCommit(c, rules));
    if (commits.length === 0) return [];

    const trackedPackages = await this.stoneManager.getTrackedCommitPackages();
    return this.groupByPackage(commits, options, trackedPackages);
  }

  private shouldSkipCommit(commit: Commit, rules: SkipRules): boolean {
    if (rules.authors.includes(commit.author)) return true;
    if (rules.patterns.some((pattern) => pattern.test(commit.subject))) return true;
    return rules.releaseSubject.test(commit.subject) && RELEASE_COMMIT_BODY.test(commit.body ?? "");
  }

  private async getCommitsSinceLastRelease(): Promise<Commit[]> {
    const lastStone = this.config.get("lastStone");
    const lastCommit = lastStone?.commit || undefined;
    if (!lastCommit) return [];
    return Commit.since(lastCommit);
  }

  private async groupByPackage(
    commits: Commit[],
    options: AnalyzeOptions,
    trackedPackages: Map<string, Set<string>>,
  ): Promise<CommitGroup[]> {
    const { packages, packageNames } = await WorkspaceScanner.scan({ filter: options.filter, single: options.single });
    const ignore = this.config.get("ignore") ?? [];
    const names = new Set(packageNames.filter((name) => !isIgnoredPackage(name, ignore)));
    const filteredPackages = new Map([...packages].filter(([name]) => names.has(name)));
    const packagePaths = buildPackagePathMap(filteredPackages);
    const typeGroups = new Map<string, CommitGroup>();

    for (const commit of commits) {
      const affectedPackages = findAffectedPackages(commit.files, packagePaths);
      for (const covered of trackedPackages.get(commit.shortHash) ?? []) {
        affectedPackages.delete(covered);
      }
      if (affectedPackages.size === 0) continue;

      const bump = commit.breaking ? BumpType.Major : COMMIT_TYPE_TO_BUMP[commit.type] || BumpType.Patch;
      const groupKey = `${commit.type}${commit.breaking ? "!" : ""}`;

      let group = typeGroups.get(groupKey);
      if (!group) {
        const groupMessage = this.getGroupMessage(commit);
        group = { bump, commits: [], message: groupMessage, packages: new Set() };
        typeGroups.set(groupKey, group);
      }

      group.commits.push(commit.toInfo([...affectedPackages]));

      for (const pkg of affectedPackages) {
        group.packages.add(pkg);
      }
    }

    return Array.from(typeGroups.entries())
      .sort(
        ([a], [b]) =>
          (COMMIT_TYPE_ORDER[a] ?? COMMIT_TYPE_ORDER_FALLBACK) - (COMMIT_TYPE_ORDER[b] ?? COMMIT_TYPE_ORDER_FALLBACK),
      )
      .map(([, g]) => g);
  }

  private getGroupMessage(commit: Commit): string {
    const sections = this.config.get("changelog").sections;
    if (commit.breaking) return sections.breaking;
    return sections[commit.type as keyof typeof sections] ?? `${commit.type} updates`;
  }

  static buildStoneData(group: CommitGroup, packages: Map<string, Package>, options: DependentsOptions): StoneData {
    const pkgNames = Array.from(group.packages);
    const seeds = pkgNames.map((name) => ({ bump: group.bump, name }));

    return {
      [group.bump]: pkgNames,
      commits: nonEmpty(group.commits),
      dependency: nonEmpty(collectDependents(seeds, packages, options)),
      message: group.message,
      tag: options.tag,
    };
  }
}
