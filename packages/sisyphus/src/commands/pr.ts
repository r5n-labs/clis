import {
  args,
  type CommandContext,
  type ConfigManager,
  color,
  confirm,
  Exit,
  log,
  multiselect,
  note,
  select,
} from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import { defineCommand } from "../define-command";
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

const DESCRIPTION_PREVIEW_LENGTH = 100;

const prArgs = args({
  bump: { alias: "b", description: "Explicit bump type (major/minor/patch)", type: "string" },
  dryRun: { alias: "d", default: false, description: "Preview without writing", type: "boolean" },
  message: { alias: "m", description: "Override stone message", type: "string" },
  packages: { alias: "p", description: "Filter packages (comma-separated)", type: "string" },
  url: { alias: "u", description: "PR URL", type: "string" },
  yes: { alias: "y", default: false, description: "Skip confirmations", type: "boolean" },
});

type PrContext = CommandContext<SisyphusConfig, typeof prArgs>;

type SkipCode = "skip-label" | "skip-author" | "skip-title" | "ignored-only" | "no-affected-packages";

type SkipReason = { code: SkipCode; message: string };

type PrResult = {
  status: "created" | "skipped" | "dry-run" | "declined";
  pr: { number: number; url: string; title: string };
  reason?: SkipReason;
  stoneId?: string;
  stone?: StoneData;
};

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

export const pr = defineCommand({
  name: "pr",
  description: "Create a stone from a Pull Request",
  args: prArgs,
  prompts: true,
  json: true,
  examples: [
    "sis pr -u https://github.com/org/repo/pull/123 -y",
    "sis pr -u https://github.com/org/repo/pull/123 -y --json",
  ],
  run: async (ctx) => {
    const analyzer = new PullRequestAnalyzer(ctx.config);
    const result = await analyzer.analyze(ctx.args.url);
    const prInfo = { number: result.pr.number, title: result.pr.title, url: result.pr.url };

    displayPrSummary(result.pr);

    const skip = (reason: SkipReason) => {
      log.info(color.dim(`Skipping: ${reason.message}`));
      ctx.output.result<PrResult>({ pr: prInfo, reason, status: "skipped" });
    };

    const skipReason = findSkipReason(ctx.config, result.pr);
    if (skipReason) return skip(skipReason);

    if (result.packages.size === 0) {
      if (result.pr.merged && !ctx.args.packages) {
        return skip({
          code: "no-affected-packages",
          message: "no workspace packages affected (only root files or files outside packages changed)",
        });
      }
      throw new Exit("No packages affected by this PR", "The PR only modifies root files or files outside packages");
    }

    const bumpType = await determineBumpType(ctx, result.suggestedBump, result.pr.labels);
    const selected = await determinePackages(ctx, result.packages);

    if (selected.length === 0) {
      throw new Exit("No packages selected");
    }

    const ignore = ctx.config.get("ignore") ?? [];

    if (ctx.args.packages) {
      const ignoredRequested = selected.filter((name) => isIgnoredPackage(name, ignore));
      if (ignoredRequested.length > 0) {
        throw new Exit(
          `Packages are excluded by config.ignore: ${ignoredRequested.join(", ")}`,
          "Remove them from ignore before releasing them",
        );
      }
    }

    const packages = selected.filter((name) => !isIgnoredPackage(name, ignore));

    if (packages.length === 0) {
      return skip({ code: "ignored-only", message: "every affected package is excluded by config.ignore" });
    }

    const { packages: allPackages } = await WorkspaceScanner.scan({ single: ctx.config.get("single") });

    const prLink = `[#${result.pr.number}](${result.pr.url})`;
    const stoneData = buildStoneData({
      allPackages,
      bump: bumpType,
      commits: result.commits,
      dependents: dependentsOptions(ctx.config),
      description: result.pr.body || undefined,
      message: ctx.args.message ?? `${result.pr.title} (${prLink})`,
      packages,
    });

    logPreview(stoneData, ctx.args.dryRun);

    if (ctx.args.dryRun) {
      ctx.output.result<PrResult>({ pr: prInfo, status: "dry-run", stone: stoneData });
      return;
    }

    if (!ctx.args.yes && ctx.interactive && !(await confirm({ initialValue: true, message: "Create this stone?" }))) {
      ctx.output.result<PrResult>({ pr: prInfo, status: "declined", stone: stoneData });
      return;
    }

    const stone = await new StoneManager(ctx.config).create(stoneData);

    note(
      `Run ${color.green(`${CLI_BIN} roll`)} to release packages\n` +
        `or create another stone with ${color.green(`${CLI_BIN} version`)}`,
      `Stone ${color.bold(stone.id)} ${color.green("created")}`,
    );
    ctx.output.result<PrResult>({ pr: prInfo, status: "created", stone: stoneData, stoneId: stone.id });
  },
});

function displayPrSummary(pr: PullRequest): void {
  log.info(`PR #${color.bold(String(pr.number))}: ${pr.title}`);
  log.info(`${color.dim("Author:")} ${pr.author}`);
  log.info(`${color.dim("Branch:")} ${pr.headBranch}`);

  if (pr.labels.length > 0) {
    log.info(`${color.dim("Labels:")} ${pr.labels.map((l) => color.cyan(l)).join(", ")}`);
  }
}

function findSkipReason(config: ConfigManager<SisyphusConfig>, pr: PullRequest): SkipReason | null {
  const skip = config.get("pr").skip;

  for (const label of pr.labels) {
    if (skip.labels.some((l) => l.toLowerCase() === label.toLowerCase())) {
      return { code: "skip-label", message: `label "${label}" is in skip list` };
    }
  }

  if (skip.authors.some((a) => a.toLowerCase() === pr.author.toLowerCase())) {
    return { code: "skip-author", message: `author "${pr.author}" is in skip list` };
  }

  for (const pattern of skip.titlePatterns) {
    try {
      if (new RegExp(pattern, "i").test(pr.title)) {
        return { code: "skip-title", message: `title matches skip pattern "${pattern}"` };
      }
    } catch {
      log.warn(color.yellow(`Invalid regex pattern in pr.skip.titlePatterns: "${pattern}"`));
    }
  }

  return null;
}

async function determineBumpType(ctx: PrContext, suggested: BumpType | null, labels: string[]): Promise<BumpType> {
  if (ctx.args.bump !== undefined) {
    if (ctx.args.bump !== BumpType.Major && ctx.args.bump !== BumpType.Minor && ctx.args.bump !== BumpType.Patch) {
      throw new Exit(`Invalid bump type: ${ctx.args.bump}`, "Use major, minor, or patch");
    }
    return ctx.args.bump;
  }

  if (suggested) {
    log.info(
      `${color.dim("Detected bump:")} ${color.bold(suggested)} (from ${getBumpSource(suggested, labels, ctx.config)})`,
    );
    return suggested;
  }

  if (ctx.args.yes) {
    throw new Exit(
      "Cannot determine bump type automatically",
      "Add a label to the PR or use --bump to specify explicitly",
    );
  }

  if (!ctx.interactive) {
    throw new Exit("Cannot determine bump type", "Use --bump to specify explicitly");
  }

  return select({
    message: "What type of change is this?",
    options: [
      { label: "patch - Bug fixes, minor changes", value: BumpType.Patch },
      { label: "minor - New features (backwards compatible)", value: BumpType.Minor },
      { label: "major - Breaking changes", value: BumpType.Major },
    ],
  });
}

function getBumpSource(bump: BumpType, labels: string[], config: ConfigManager<SisyphusConfig>): string {
  const mapping = config.get("pr").labelMapping;

  for (const label of labels) {
    const labelLower = label.toLowerCase();
    for (const [key, value] of Object.entries(mapping)) {
      if (labelLower === key.toLowerCase() && value === bump) {
        return `label: ${label}`;
      }
    }
  }

  return "title";
}

async function determinePackages(ctx: PrContext, detected: Set<string>): Promise<string[]> {
  const detectedList = Array.from(detected);

  if (ctx.args.packages) {
    const requested = ctx.args.packages
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    const invalid = requested.filter((p) => !detected.has(p));

    if (invalid.length > 0) {
      throw new Exit(
        `Packages not affected by this PR: ${invalid.join(", ")}`,
        `Affected packages: ${detectedList.join(", ")}`,
      );
    }

    return requested;
  }

  if (detectedList.length === 1 || ctx.args.yes || !ctx.interactive) {
    log.info(`${color.dim("Affected packages:")} ${detectedList.map((p) => color.bold(p)).join(", ")}`);
    return detectedList;
  }

  return multiselect({
    initialValues: detectedList,
    message: "Select packages to include",
    options: detectedList.map((name) => ({ label: name, value: name })),
    required: true,
  });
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

  data.dependency = nonEmpty(
    collectDependents(
      packages.map((name) => ({ bump, name })),
      allPackages,
      dependents,
    ),
  );

  return data;
}

function logPreview(data: StoneData, dryRun: boolean): void {
  const lines: string[] = [];

  if (dryRun) {
    lines.push(color.bold(color.yellow("[dry-run]")));
  }

  lines.push(`${color.dim("Stone:")} ${color.bold(data.message)}`);

  if (data.major?.length) lines.push(`  ${color.red("major")}: ${data.major.join(", ")}`);
  if (data.minor?.length) lines.push(`  ${color.yellow("minor")}: ${data.minor.join(", ")}`);
  if (data.patch?.length) lines.push(`  ${color.green("patch")}: ${data.patch.join(", ")}`);

  if (data.commits?.length) {
    lines.push(`  ${color.dim(`${data.commits.length} commit(s)`)}`);
  }

  if (data.description) {
    const truncated =
      data.description.length > DESCRIPTION_PREVIEW_LENGTH
        ? `${data.description.slice(0, DESCRIPTION_PREVIEW_LENGTH)}...`
        : data.description;
    lines.push(`  ${color.dim("Description:")} ${truncated}`);
  }

  log.step(lines.join("\n"));
}
