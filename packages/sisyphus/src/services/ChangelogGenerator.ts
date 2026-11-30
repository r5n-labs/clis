import { readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ConfigManager } from "@r5n/cli-core";
import { BULLET_POINT, COMMIT_TYPE_ORDER, COMMIT_TYPE_ORDER_FALLBACK } from "../constants";
import type { CommitInfo, Package, Stone } from "../domain";
import { BUMP_EMOJI, DEPENDENCY_KINDS } from "../domain";
import type { ChangelogConfig, DependencyKind, ProviderConfig, SisyphusConfig } from "../types";
import { GitRemoteParser } from "./GitRemoteParser";

const TITLE_PATTERN = /^#\s/;
const RELEASE_HEADING_PATTERN = /^#{1,6}\s+\[?v?\d+\.\d+\.\d+/;
const CARRIAGE_RETURN_SUFFIX = /\r$/;

function isTitleLine(line: string): boolean {
  return TITLE_PATTERN.test(line) && !RELEASE_HEADING_PATTERN.test(line);
}

export function createChangelogGenerator(config: ConfigManager<SisyphusConfig>): ChangelogGenerator {
  return new ChangelogGenerator(config.get("changelog"), config.get("dependents").kinds, config.get("provider"));
}

export class ChangelogGenerator {
  private config: ChangelogConfig;
  private originals = new Map<string, string | null>();
  private remoteParser: GitRemoteParser;
  private commitUrlFn: ((hash: string) => string) | null = null;

  constructor(
    config: ChangelogConfig,
    private readonly dependencyKinds: readonly DependencyKind[] = DEPENDENCY_KINDS,
    provider?: ProviderConfig,
  ) {
    this.config = config;
    this.remoteParser = new GitRemoteParser(provider);
  }

  async generate(stones: Stone[], packages: Package[]) {
    await this.initCommitLinks();
    const packageMap = new Map(packages.map((p) => [p.name, p]));

    for (const pkg of packages) {
      const relevantStones = this.filterStonesForPackage(stones, pkg.name);
      const bumpedDeps = this.getBumpedDependencies(pkg, packageMap);
      await this.generateForPackage(relevantStones, pkg, bumpedDeps);
    }

    if (this.config.root) {
      await this.generateRoot(stones, packages);
    }
  }

  private async initCommitLinks() {
    const remoteInfo = await this.remoteParser.getRemoteInfo();
    this.commitUrlFn = remoteInfo?.commitUrl ?? null;
  }

  private getBumpedDependencies(pkg: Package, packages: Map<string, Package>): Package[] {
    const dependencyNames = new Set(
      pkg.workspaceDependencies
        .filter((dependency) => this.dependencyKinds.includes(dependency.kind))
        .map((dependency) => dependency.name),
    );

    return [...dependencyNames]
      .map((name) => packages.get(name))
      .filter((dependency): dependency is Package => dependency?.newVersion !== undefined);
  }

  private filterStonesForPackage(stones: Stone[], packageName: string): Stone[] {
    return stones.filter((stone) => this.hasDirectChanges(stone, packageName));
  }

  private hasDirectChanges(stone: Stone, packageName: string): boolean {
    return stone.major.includes(packageName) || stone.minor.includes(packageName) || stone.patch.includes(packageName);
  }

  async rollback() {
    for (const [file, content] of this.originals) {
      if (content === null) {
        await rm(file, { force: true });
      } else {
        await writeFile(file, content, "utf-8");
      }
    }
    this.originals.clear();
  }

  private async generateForPackage(stones: Stone[], pkg: Package, bumpedDependencies: Package[]) {
    const changelogPath = join(dirname(pkg.file), this.config.filename);
    const entry = this.formatEntry(stones, pkg, bumpedDependencies);

    await this.writeEntry(changelogPath, entry, pkg.name);
  }

  private async generateRoot(stones: Stone[], packages: Package[]) {
    const changelogPath = this.config.filename;
    const entry = this.formatRootEntry(stones, packages);

    await this.writeEntry(changelogPath, entry, "Changelog");
  }

  private async writeEntry(path: string, entry: string, defaultTitle: string) {
    const existing = await this.readExisting(path);
    if (!this.originals.has(path)) {
      this.originals.set(path, existing);
    }

    const title = existing ? this.extractTitle(existing, defaultTitle) : `# ${defaultTitle}`;
    const rest = existing ? this.extractRest(existing) : "";
    const entries = this.config.append ? [rest, entry] : [entry, rest];

    await writeFile(path, `${[title, ...entries.filter(Boolean)].join("\n\n")}\n`, "utf-8");
  }

  private async readExisting(path: string): Promise<string | null> {
    try {
      return await readFile(path, "utf-8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  private firstLine(content: string): string {
    return (content.split("\n")[0] ?? "").replace(CARRIAGE_RETURN_SUFFIX, "");
  }

  private extractTitle(content: string, defaultTitle: string): string {
    const firstLine = this.firstLine(content);
    return isTitleLine(firstLine) ? firstLine : `# ${defaultTitle}`;
  }

  private extractRest(content: string): string {
    const lines = content.split("\n");
    if (!isTitleLine(this.firstLine(content))) return content.trim();

    let startIndex = 1;
    while (startIndex < lines.length && lines[startIndex]?.trim() === "") {
      startIndex++;
    }

    return lines.slice(startIndex).join("\n").trim();
  }

  private formatEntry(stones: Stone[], pkg: Package, bumpedDependencies: Package[]): string {
    const header = this.formatPackageHeader(pkg);
    const hasDependencyChanges = bumpedDependencies.length > 0;

    const lines = [`## ${header}`];

    for (const stone of stones) {
      lines.push("", `### ${BULLET_POINT} ${stone.message}`);
      lines.push("", this.formatStoneContent(stone, pkg.name));
    }

    if (hasDependencyChanges) {
      lines.push("", `### ${this.config.sections.dependencies}`);
      for (const dep of bumpedDependencies) {
        lines.push(`- \`${dep.name}\` ${dep.version} → ${dep.newVersion}`);
      }
    }

    return lines.join("\n");
  }

  private formatRootEntry(stones: Stone[], packages: Package[]): string {
    const header = this.formatRootHeader(packages);

    const lines = [`## ${header}`];

    lines.push("", "**Packages**");
    for (const pkg of packages) {
      const emoji = this.getEmoji(pkg);
      const versionText = pkg.newVersion ? `${pkg.version} → ${pkg.newVersion}` : pkg.version;
      lines.push(`- ${emoji} \`${pkg.name}\` ${versionText}`);
    }

    for (const stone of stones) {
      lines.push("", `### ${BULLET_POINT} ${stone.message}`);
      lines.push(this.formatStonePackages(stone));
      lines.push("", this.formatRootStoneContent(stone));
    }

    return lines.join("\n");
  }

  private formatPackageHeader(pkg: Package): string {
    const version = pkg.newVersion ?? pkg.version;
    const date = this.getDate();
    const emoji = this.getEmoji(pkg);

    return this.config.packageHeader
      .replace("{emoji}", () => emoji)
      .replace("{version}", () => version)
      .replace("{date}", () => date);
  }

  private formatRootHeader(packages: Package[]): string {
    const date = this.getDate();
    const packageList = packages.map((p) => `${p.name}@${p.newVersion ?? p.version}`).join(", ");

    return this.config.rootHeader.replace("{date}", () => date).replace("{packages}", () => packageList);
  }

  private formatRootStoneContent(stone: Stone): string {
    const parts: string[] = [];

    if (stone.description) {
      parts.push(this.formatDescription(stone.description));
    }

    if (stone.commits?.length) {
      const shouldGroupByType = !this.isSectionName(stone.message);
      parts.push(this.formatRootCommits(stone.commits, shouldGroupByType));
    }

    return parts.join("\n\n");
  }

  private formatRootCommits(commits: readonly CommitInfo[], groupByType: boolean): string {
    const content = this.formatCommits(commits, groupByType);
    return `<details>\n<summary>Commits (${commits.length})</summary>\n\n${content}\n\n</details>`;
  }

  private formatStonePackages(stone: Stone): string {
    const direct = [...stone.major, ...stone.minor, ...stone.patch];
    if (direct.length === 0) return "";

    const formatted = direct.map((p) => `\`${p}\``).join(" · ");
    return `**Packages:** ${formatted}`;
  }

  private formatStoneContent(stone: Stone, packageFilter?: string): string {
    const parts: string[] = [];

    if (stone.description) {
      parts.push(this.formatDescription(stone.description));
    }

    const commits =
      packageFilter && stone.commits
        ? this.filterCommitsForPackage(stone.commits, packageFilter)
        : (stone.commits ?? []);

    if (commits.length > 0) {
      const shouldGroupByType = !this.isSectionName(stone.message);
      parts.push(this.formatCommits(commits, shouldGroupByType));
    }

    return parts.join("\n\n");
  }

  private isSectionName(message: string): boolean {
    const sectionNames = Object.values(this.config.sections);
    return sectionNames.includes(message);
  }

  private formatDescription(description: string): string {
    const normalized = this.convertHeadersToBold(description);
    const indented = normalized
      .split("\n")
      .map((l) => `  ${l}`)
      .join("\n");
    return `<details>\n<summary>Description</summary>\n\n${indented}\n</details>`;
  }

  private convertHeadersToBold(text: string): string {
    return text.replace(/^#{1,6}\s+(.+)$/gm, "**$1**");
  }

  private getDate(): string {
    return new Date().toISOString().split("T")[0] ?? "";
  }

  private getEmoji(pkg: Package): string {
    return pkg.bump ? BUMP_EMOJI[pkg.bump] : "📦";
  }

  private filterCommitsForPackage(commits: readonly CommitInfo[], packageName: string): readonly CommitInfo[] {
    return commits.filter((commit) => commit.packages.includes(packageName));
  }

  private formatCommits(commits: readonly CommitInfo[], groupByType: boolean): string {
    if (!groupByType) {
      return commits.map((commit) => this.formatCommitLine(commit)).join("\n");
    }

    const grouped = this.groupCommitsByType(commits);
    const parts: string[] = [];

    for (const [type, typeCommits] of grouped) {
      const sectionTitle = this.config.sections[type as keyof typeof this.config.sections] ?? `${type} changes`;
      parts.push(`#### ${sectionTitle}`);
      parts.push(typeCommits.map((commit) => this.formatCommitLine(commit)).join("\n"));
    }

    return parts.join("\n\n");
  }

  private groupCommitsByType(commits: readonly CommitInfo[]): [string, CommitInfo[]][] {
    const grouped = new Map<string, CommitInfo[]>();

    for (const commit of commits) {
      const existing = grouped.get(commit.type) ?? [];
      existing.push(commit);
      grouped.set(commit.type, existing);
    }

    return Array.from(grouped.entries()).sort(
      ([a], [b]) =>
        (COMMIT_TYPE_ORDER[a] ?? COMMIT_TYPE_ORDER_FALLBACK) - (COMMIT_TYPE_ORDER[b] ?? COMMIT_TYPE_ORDER_FALLBACK),
    );
  }

  private formatCommitLine(commit: Readonly<CommitInfo>): string {
    const hashDisplay = this.commitUrlFn
      ? `[\`${commit.hash}\`](${this.commitUrlFn(commit.hash)})`
      : `\`${commit.hash}\``;

    const line = `- ${hashDisplay} ${commit.subject}`;

    if (commit.body) {
      const indentedBody = commit.body
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n");
      return `${line}\n  <details>\n  <summary>Details</summary>\n\n${indentedBody}\n  </details>`;
    }

    return line;
  }
}
