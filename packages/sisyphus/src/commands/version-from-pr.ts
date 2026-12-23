import { type ConfigManager, color, confirm, Exit, log, note, type Output } from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import type { CommitInfo, Package, StoneData } from "../domain";
import { BumpType, nonEmpty } from "../domain";
import type { PullRequest } from "../providers";
import type { DependentsOptions } from "../services";
import {
  collectDependents,
  dependentsOptions,
  isIgnoredPackage,
  PullRequestAnalyzer,
  StoneManager,
  WorkspaceScanner,
} from "../services";
import type { SisyphusConfig } from "../types";
import { type ManualBump, normaliseNonEmpty, parseBump, parsePackageList } from "./version-input";

const DESCRIPTION_PREVIEW_LENGTH = 100;
const BUMP_HINT = "Add a label from pr.labelMapping to the pull request or pass --bump major|minor|patch";

export type FromPrArgs = {
  bump?: string;
  dryRun: boolean;
  message?: string;
  packages?: string;
  url?: string;
  yes: boolean;
};

export type FromPrContext = {
  args: FromPrArgs;
  config: ConfigManager<SisyphusConfig>;
  interactive: boolean;
  output: Output;
};

type FromPrInput = { bump?: ManualBump; message?: string; packages?: string[] };

type SkipCode = "skip-label" | "skip-author" | "skip-title" | "ignored-only" | "no-affected-packages";

type SkipReason = { code: SkipCode; message: string };

type FromPrResult = {
  status: "created" | "skipped" | "dry-run" | "declined";
  pr: { number: number; url: string; title: string };
  reason?: SkipReason;
  stoneId?: string;
  stone?: StoneData;
};

const NO_AFFECTED_PACKAGES: SkipReason = {
  code: "no-affected-packages",
  message: "no workspace packages affected (only root files or files outside packages changed)",
};

export async function runFromPr(ctx: FromPrContext): Promise<void> {
  const input = normaliseInput(ctx.args);
  const analysis = await new PullRequestAnalyzer(ctx.config).analyze(ctx.args.url);
  const pr = analysis.pr;
  const prInfo = { number: pr.number, title: pr.title, url: pr.url };

  displayPrSummary(pr);

  const emit = (result: Omit<FromPrResult, "pr">) => ctx.output.result<FromPrResult>({ pr: prInfo, ...result });
  const skip = (reason: SkipReason) => {
    log.info(color.dim(`Skipping: ${reason.message}`));
    emit({ reason, status: "skipped" });
  };

  const skipReason = findSkipReason(ctx.config, pr);
  if (skipReason) return skip(skipReason);

  const affected = analysis.packages;
  if (affected.size === 0 && pr.merged && input.packages === undefined) return skip(NO_AFFECTED_PACKAGES);
  if (affected.size === 0) {
    throw new Exit("No packages affected by this PR", "The PR only modifies root files or files outside packages");
  }

  const bump = determineBumpType(ctx.config, input.bump, analysis.suggestedBump, pr.labels);
  const selected = determinePackages(input.packages, affected);
  const ignore = ctx.config.get("ignore");
  if (input.packages !== undefined) rejectIgnoredRequests(selected, ignore);

  const packages = selected.filter((name) => !isIgnoredPackage(name, ignore));
  if (packages.length === 0) {
    return skip({ code: "ignored-only", message: "every affected package is excluded by config.ignore" });
  }

  const { packages: allPackages } = await WorkspaceScanner.scan({
    single: ctx.config.get("single"),
    units: ctx.config.get("units"),
  });
  const stoneData = buildStoneData({
    allPackages,
    bump,
    commits: analysis.commits,
    dependents: dependentsOptions(ctx.config),
    description: pr.body || undefined,
    message: input.message ?? `${pr.title} ([#${pr.number}](${pr.url}))`,
    packages,
  });

  logPreview(stoneData, ctx.args.dryRun);

  if (ctx.args.dryRun) return emit({ status: "dry-run", stone: stoneData });

  if (!ctx.args.yes && ctx.interactive && !(await confirm({ initialValue: true, message: "Create this stone?" }))) {
    return emit({ status: "declined", stone: stoneData });
  }

  const stone = await new StoneManager(ctx.config).create(stoneData);

  note(
    `Run ${color.green(`${CLI_BIN} roll`)} to release packages\n` +
      `or create another stone with ${color.green(`${CLI_BIN} version`)}`,
    `Stone ${color.bold(stone.id)} ${color.green("created")}`,
  );
  emit({ status: "created", stone: stoneData, stoneId: stone.id });
}

function normaliseInput(args: FromPrArgs): FromPrInput {
  return {
    bump: parseBump(args.bump),
    message: normaliseNonEmpty(args.message, "--message"),
    packages: args.packages === undefined ? undefined : parsePackageList(args.packages, "--packages"),
  };
}

function displayPrSummary(pr: PullRequest): void {
  log.info(`PR #${color.bold(String(pr.number))}: ${pr.title}`);
  log.info(`${color.dim("Author:")} ${pr.author}`);
  log.info(`${color.dim("Branch:")} ${pr.headBranch}`);

  if (pr.labels.length === 0) return;
  log.info(`${color.dim("Labels:")} ${pr.labels.map((l) => color.cyan(l)).join(", ")}`);
}

function sameText(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function findSkipReason(config: ConfigManager<SisyphusConfig>, pr: PullRequest): SkipReason | null {
  const skip = config.get("pr").skip;

  const label = pr.labels.find((candidate) => skip.labels.some((skipped) => sameText(skipped, candidate)));
  if (label !== undefined) return { code: "skip-label", message: `label "${label}" is in skip list` };

  if (skip.authors.some((author) => sameText(author, pr.author))) {
    return { code: "skip-author", message: `author "${pr.author}" is in skip list` };
  }

  const pattern = skip.titlePatterns.find((candidate) => titleMatches(candidate, pr.title));
  return pattern === undefined ? null : { code: "skip-title", message: `title matches skip pattern "${pattern}"` };
}

function titleMatches(pattern: string, title: string): boolean {
  try {
    return new RegExp(pattern, "i").test(title);
  } catch {
    log.warn(color.yellow(`Invalid regex pattern in pr.skip.titlePatterns: "${pattern}"`));
    return false;
  }
}

function determineBumpType(
  config: ConfigManager<SisyphusConfig>,
  explicit: ManualBump | undefined,
  suggested: BumpType | null,
  labels: readonly string[],
): BumpType {
  if (explicit !== undefined) return explicit;
  if (!suggested) throw new Exit("Cannot determine the bump type of this pull request", BUMP_HINT);

  log.info(`${color.dim("Detected bump:")} ${color.bold(suggested)} (from ${bumpSource(suggested, labels, config)})`);
  return suggested;
}

function bumpSource(bump: BumpType, labels: readonly string[], config: ConfigManager<SisyphusConfig>): string {
  const mapping = Object.entries(config.get("pr").labelMapping);
  const label = labels.find((candidate) => mapping.some(([key, value]) => value === bump && sameText(key, candidate)));
  return label === undefined ? "title" : `label: ${label}`;
}

function determinePackages(requested: readonly string[] | undefined, detected: ReadonlySet<string>): string[] {
  const detectedList = [...detected];

  if (requested === undefined) {
    log.info(`${color.dim("Affected packages:")} ${detectedList.map((p) => color.bold(p)).join(", ")}`);
    return detectedList;
  }

  const invalid = requested.filter((name) => !detected.has(name));
  if (invalid.length > 0) {
    throw new Exit(
      `Packages not affected by this PR: ${invalid.join(", ")}`,
      `Affected packages: ${detectedList.join(", ")}`,
    );
  }
  return [...requested];
}

function rejectIgnoredRequests(selected: readonly string[], ignore: readonly string[]): void {
  const ignored = selected.filter((name) => isIgnoredPackage(name, ignore));
  if (ignored.length === 0) return;

  throw new Exit(
    `Packages are excluded by config.ignore: ${ignored.join(", ")}`,
    "Remove them from ignore before releasing them",
  );
}

function intersectCommitPackages(
  commits: readonly CommitInfo[] | undefined,
  selected: readonly string[],
): readonly CommitInfo[] | undefined {
  if (!commits) return undefined;

  const selectedSet = new Set(selected);
  const narrowed = commits
    .map((commit) => ({ ...commit, packages: commit.packages.filter((name) => selectedSet.has(name)) }))
    .filter((commit) => commit.packages.length > 0);

  return narrowed.length > 0 ? narrowed : undefined;
}

function buildStoneData(options: {
  allPackages: Map<string, Package>;
  bump: BumpType;
  dependents: DependentsOptions;
  packages: string[];
  message: string;
  description: string | undefined;
  commits: readonly CommitInfo[] | undefined;
}): StoneData {
  const { allPackages, bump, commits, dependents, description, message, packages } = options;
  const data: StoneData = { commits: intersectCommitPackages(commits, packages), description, message };

  if (bump === BumpType.Major) data.major = packages;
  else if (bump === BumpType.Minor) data.minor = packages;
  else data.patch = packages;

  const seeds = packages.map((name) => ({ bump, name }));
  data.dependency = nonEmpty(collectDependents(seeds, allPackages, dependents));
  return data;
}

function logPreview(data: StoneData, dryRun: boolean): void {
  const lines: string[] = [];

  if (dryRun) lines.push(color.bold(color.yellow("[dry-run]")));

  lines.push(`${color.dim("Stone:")} ${color.bold(data.message)}`);

  if (data.major?.length) lines.push(`  ${color.red("major")}: ${data.major.join(", ")}`);
  if (data.minor?.length) lines.push(`  ${color.yellow("minor")}: ${data.minor.join(", ")}`);
  if (data.patch?.length) lines.push(`  ${color.green("patch")}: ${data.patch.join(", ")}`);
  if (data.commits?.length) lines.push(`  ${color.dim(`${data.commits.length} commit(s)`)}`);

  if (data.description) {
    const truncated =
      data.description.length > DESCRIPTION_PREVIEW_LENGTH
        ? `${data.description.slice(0, DESCRIPTION_PREVIEW_LENGTH)}...`
        : data.description;
    lines.push(`  ${color.dim("Description:")} ${truncated}`);
  }

  log.step(lines.join("\n"));
}
