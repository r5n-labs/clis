import { readdir, rm, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { args, type ConfigManager, color, Exit, log, spinner } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { Package, Stone } from "../../domain";
import { createGitProvider, type GitProvider } from "../../providers";
import {
  CommitAnalyzer,
  createChangelogGenerator,
  dependentsOptions,
  explainEmptyRelease,
  getReleaseMetadataPaths,
  hashReleasePlan,
  hashReleaseSource,
  orderForRelease,
  PackageUpdater,
  StoneManager,
  stripIgnoredFromStones,
  WorkspaceScanner,
} from "../../services";
import { getChangelogFiles } from "../../services/release/commit-meta";
import { canPromptForCredentials, runRemoteGit } from "../../services/release/remote-git";
import { runInContext } from "../../services/release/run";
import type { PackageRelease, ProviderConfig, SisyphusConfig } from "../../types";
import { createSisyphusConfig } from "../config";
import {
  buildReleaseCommitMessage,
  buildReleasePrBody,
  buildReleasePrTitle,
  RELEASE_BRANCH,
  type ReleasePrContext,
} from "./release-pr-body";

const RELEASE_LABEL = "sisyphus-release";
const RELEASE_LABEL_DESCRIPTION = "Sisyphus release PR";
const RELEASE_LABEL_COLOR = "6f42c1";

type ProviderLoader = (settings?: ProviderConfig) => Promise<GitProvider>;

type ReleaseCheckout = {
  originalRef: string;
  baseBranch: string;
  cutCommit: string;
  interactive: boolean;
  root: string;
  untracked: ReadonlySet<string>;
};

type ReleaseData = { stones: Stone[]; packages: Package[]; generated: Stone[] };

type ReleasePrResult = {
  status: "skipped" | "dry-run" | "created" | "updated";
  title?: string;
  packages?: { name: string; version: string; newVersion?: string }[];
  stones?: string[];
  pr?: { number: number; url: string };
};

export function createReleasePrCommand(
  loadProvider: ProviderLoader = (settings) => createGitProvider(undefined, settings),
) {
  return defineCommand({
    name: "release-pr",
    description: "Create or update a release PR from pending stones",
    args: args({
      dryRun: { alias: "d", default: false, description: "Preview without making changes", type: "boolean" },
    }),
    json: true,
    examples: ["sis actions release-pr --dry-run", "sis actions release-pr --json"],
    run: async (ctx) => {
      const provider = await loadProvider(ctx.config.get("provider"));
      const dryRun = ctx.args.dryRun;
      const checkout = await checkoutReleaseBranch(provider, dryRun, canPromptForCredentials(ctx, false));

      let result: ReleasePrResult;
      try {
        const config = createSisyphusConfig(ctx.config.path);
        result = await prepareRelease(provider, config, checkout, dryRun);
      } catch (error) {
        await recoverFromFailure(checkout, dryRun, error);
        throw error;
      }

      await restoreBranch(checkout.originalRef);
      ctx.output.result(result);
    },
  });
}

export const actionsReleasePr = createReleasePrCommand();

async function prepareRelease(
  provider: GitProvider,
  config: ConfigManager<SisyphusConfig>,
  checkout: ReleaseCheckout,
  dryRun: boolean,
): Promise<ReleasePrResult> {
  const { generated, packages, stones } = await collectReleaseData(config, dryRun);

  if (stones.length === 0) {
    log.info(color.dim("No pending stones found, skipping release PR"));
    return { status: "skipped" };
  }

  const context: ReleasePrContext = { release: config.get("release"), sections: config.get("changelog").sections };
  const title = buildReleasePrTitle(packages);
  const body = buildReleasePrBody(packages, stones, context);
  const summary = {
    packages: packages.map((pkg) => ({ name: pkg.name, newVersion: pkg.newVersion, version: pkg.version })),
    stones: stones.map((stone) => stone.id),
    title,
  };

  log.info(`${color.bold("Release PR:")} ${title}`);
  log.info(`${color.dim("Packages:")} ${packages.map((p) => p.name).join(", ")}`);

  if (dryRun) {
    log.info(color.yellow("\n[dry-run] Would create/update release PR"));
    log.info(color.dim("\nPR Body preview:"));
    log.info(body);
    return { ...summary, status: "dry-run" };
  }

  const manager = new StoneManager(config);
  for (const stone of generated) await manager.save(stone);

  await commitAndPushChanges(config, stones, packages, checkout, buildReleaseCommitMessage(packages, stones, context));
  const { pr, status } = await createOrUpdatePr(provider, checkout.baseBranch, title, body);
  return { ...summary, pr, status };
}

async function checkoutReleaseBranch(
  provider: GitProvider,
  dryRun: boolean,
  interactive: boolean,
): Promise<ReleaseCheckout> {
  const status = await Bun.$`git status --porcelain=v1 --untracked-files=all`.quiet();
  if (status.stdout.length > 0) {
    throw new Exit(
      "Working tree must be clean before preparing a release PR",
      "Commit or stash your changes before running sis actions release-pr",
    );
  }
  const branch = await Bun.$`git branch --show-current`.quiet();
  const originalRef =
    branch.stdout.toString().trim() || (await Bun.$`git rev-parse HEAD`.quiet()).stdout.toString().trim();
  const baseBranch = await provider.getDefaultBranch();
  const base = `origin/${baseBranch}`;

  await runRemoteGit(["fetch", "origin", baseBranch], { interactive }, `Failed to fetch ${base}`);
  if (dryRun) {
    await runInContext(() => Bun.$`git checkout --detach ${base}`.quiet(), `Failed to check out ${base}`);
  } else {
    await runInContext(
      () => Bun.$`git checkout --no-track -B ${RELEASE_BRANCH} ${base}`.quiet(),
      `Failed to check out ${RELEASE_BRANCH} from ${base}`,
    );
  }

  const cutCommit = (await Bun.$`git rev-parse HEAD`.quiet()).stdout.toString().trim();
  const root = (await Bun.$`git rev-parse --show-toplevel`.quiet()).stdout.toString().trim();
  const untracked = new Set(await listUntrackedFiles(root));
  return { baseBranch, cutCommit, interactive, originalRef, root, untracked };
}

async function listUntrackedFiles(root: string): Promise<string[]> {
  const result = await runInContext(
    () => Bun.$`git ls-files --others --exclude-standard -z`.cwd(root).quiet(),
    `Failed to list untracked files in ${root}`,
  );
  return result.stdout.toString().split("\0").filter(Boolean);
}

async function collectReleaseData(config: ConfigManager<SisyphusConfig>, dryRun: boolean): Promise<ReleaseData> {
  const manager = new StoneManager(config);
  const pendingStones = await manager.list();
  const generated = await generateStonesFromCommits(config, pendingStones.length, dryRun);
  const collected = [...pendingStones, ...generated];

  if (collected.length === 0) return { generated: [], packages: [], stones: [] };

  const ignore = config.get("ignore") ?? [];
  const { stones, skipped } = stripIgnoredFromStones(collected, ignore);
  if (skipped.length > 0) {
    log.warn(color.yellow(`Excluded by config.ignore: ${skipped.join(", ")}`));
  }

  const { packages } = await WorkspaceScanner.scan({ single: config.get("single") });
  const mergedStone = Stone.mergeAll(stones);
  const reason = explainEmptyRelease(mergedStone, packages, ignore);
  if (reason.kind === "unknown-packages") {
    throw new Exit(
      `Pending stones reference unknown packages: ${reason.names.join(", ")}`,
      "Remove or update the stale stones before creating a release PR",
    );
  }
  const { cycle, ordered } = orderForRelease(
    Package.applyStone(mergedStone, packages, dependentsOptions(config).kinds),
  );
  if (cycle.length > 0) {
    log.warn(color.yellow(`Dependency cycle between ${cycle.join(", ")}; publish order may not satisfy every pin`));
  }

  if (ordered.length === 0) {
    log.warn(color.yellow("Pending stones reference no releasable packages"));
    return { generated: [], packages: [], stones: [] };
  }

  return { generated, packages: ordered, stones };
}

async function generateStonesFromCommits(
  config: ConfigManager<SisyphusConfig>,
  existingCount: number,
  dryRun: boolean,
): Promise<Stone[]> {
  const analyzer = new CommitAnalyzer(config);
  const commitGroups = await analyzer.analyze({ single: config.get("single") });

  if (commitGroups.length === 0) return [];

  const { packages } = await WorkspaceScanner.scan({ single: config.get("single") });

  return commitGroups.map((group, index) => {
    const stone = Stone.create(
      CommitAnalyzer.buildStoneData(group, packages, dependentsOptions(config)),
      existingCount + index,
    );
    log.info(`${color.dim(dryRun ? "[dry-run] Would generate stone:" : "Generated stone:")} ${group.message}`);
    return stone;
  });
}

async function commitAndPushChanges(
  config: ConfigManager<SisyphusConfig>,
  stones: Stone[],
  packages: Package[],
  checkout: ReleaseCheckout,
  commitMessage: string,
): Promise<void> {
  const { cutCommit, interactive } = checkout;
  const s = spinner();
  s.start("Applying release changes...");

  try {
    const sourceFiles = [...(await updatePackages(packages)), ...(await generateChangelogs(config, stones, packages))];
    const timestamp = await new StoneManager(config).archive(stones);
    await stageFiles(sourceFiles);
    await recordCurrentRelease(config, stones, packages, timestamp, cutCommit);
    await stageFiles(getReleaseMetadataPaths(config));

    const hasChanges = await Bun.$`git diff --cached --quiet`.quiet().nothrow();
    if (hasChanges.exitCode !== 0) {
      await runInContext(
        () => Bun.$`git commit -m ${commitMessage}`.quiet(),
        `Failed to commit the release changes on ${RELEASE_BRANCH}`,
      );
    }

    await runRemoteGit(
      ["push", "origin", RELEASE_BRANCH, "--force"],
      { interactive },
      `Failed to push ${RELEASE_BRANCH} to origin`,
    );
    s.stop("Release branch ready");
  } catch (error) {
    s.error("Release preparation failed");
    throw error;
  }
}

async function createOrUpdatePr(
  provider: GitProvider,
  baseBranch: string,
  title: string,
  body: string,
): Promise<{ pr: { number: number; url: string }; status: "created" | "updated" }> {
  const s = spinner();
  const existing = await provider.findPr({ head: RELEASE_BRANCH, label: RELEASE_LABEL });

  if (existing) {
    s.start("Updating PR...");
    await provider.updatePr(existing.number, { body, title });
    s.stop(`PR #${existing.number} updated`);
    log.info(`\n${color.green("Release PR updated:")} ${existing.url}`);
    return { pr: { number: existing.number, url: existing.url }, status: "updated" };
  }

  s.start("Creating PR...");
  await provider.ensureLabelExists(RELEASE_LABEL, {
    color: RELEASE_LABEL_COLOR,
    description: RELEASE_LABEL_DESCRIPTION,
  });
  const created = await provider.createPr({
    base: baseBranch,
    body,
    head: RELEASE_BRANCH,
    labels: [RELEASE_LABEL],
    title,
  });
  s.stop(`PR #${created.number} created`);
  log.info(`\n${color.green("Release PR created:")} ${created.url}`);
  return { pr: { number: created.number, url: created.url }, status: "created" };
}

async function stageFiles(files: string[]): Promise<void> {
  await runInContext(
    () => Bun.$`git --literal-pathspecs add -- ${files}`.quiet(),
    `Failed to stage ${files.join(", ")}`,
  );
}

async function updatePackages(packages: Package[]): Promise<string[]> {
  await new PackageUpdater().updateAll(packages);
  return packages.map((p) => p.file);
}

async function generateChangelogs(
  config: ConfigManager<SisyphusConfig>,
  stones: Stone[],
  packages: Package[],
): Promise<string[]> {
  const changelogConfig = config.get("changelog");
  if (!changelogConfig.generate) return [];

  await createChangelogGenerator(config).generate(stones, packages);
  return getChangelogFiles(changelogConfig, packages);
}

async function recordCurrentRelease(
  config: ConfigManager<SisyphusConfig>,
  stones: Stone[],
  packages: Package[],
  timestamp: string,
  cutCommit: string,
): Promise<void> {
  const sourceHash = await hashReleaseSource(...getReleaseMetadataPaths(config));
  const plan = { packages: buildPackageVersions(packages), sourceHash, stoneIds: stones.map((s) => s.id), timestamp };
  config.set("currentRelease", {
    ...plan,
    planHash: hashReleasePlan(
      plan,
      stones.map((stone) => stone.toJson()),
    ),
  });
  config.set("lastStone", { commit: cutCommit, date: new Date().toISOString() });
}

function buildPackageVersions(packages: Package[]): Record<string, PackageRelease> {
  const versions: Record<string, PackageRelease> = {};
  for (const pkg of packages) {
    if (pkg.newVersion) versions[pkg.name] = { newVersion: pkg.newVersion, oldVersion: pkg.version };
  }
  return versions;
}

async function recoverFromFailure(checkout: ReleaseCheckout, dryRun: boolean, error: unknown): Promise<void> {
  try {
    if (!dryRun) await discardReleaseBranchChanges(checkout);
    await restoreBranch(checkout.originalRef);
  } catch (recoveryError) {
    throw new AggregateError(
      [error, recoveryError],
      "Release PR preparation failed and the original checkout could not be restored",
    );
  }
}

async function discardReleaseBranchChanges(checkout: ReleaseCheckout): Promise<void> {
  const branch = (await Bun.$`git branch --show-current`.quiet()).stdout.toString().trim();
  if (branch !== RELEASE_BRANCH) return;

  await runInContext(
    () => Bun.$`git reset --hard --quiet HEAD`.quiet(),
    `Failed to discard changes on ${RELEASE_BRANCH}`,
  );
  const created = (await listUntrackedFiles(checkout.root)).filter((file) => !checkout.untracked.has(file));
  for (const file of created) await removeCreatedFile(checkout.root, file);
}

async function removeCreatedFile(root: string, file: string): Promise<void> {
  await rm(join(root, file), { force: true });
  let directory = dirname(file);
  while (directory !== ".") {
    const path = join(root, directory);
    const entries = await readdir(path).catch(() => null);
    if (entries === null || entries.length > 0) return;
    await rmdir(path);
    directory = dirname(directory);
  }
}

async function restoreBranch(originalRef: string): Promise<void> {
  try {
    await Bun.$`git checkout ${originalRef}`.quiet();
  } catch (error) {
    const current = (await Bun.$`git branch --show-current`.quiet().nothrow()).stdout.toString().trim();
    throw new Exit(
      `Failed to restore ${originalRef}; the checkout is still on ${current || "a detached HEAD"}`,
      `Run 'git checkout ${originalRef}' once the conflict is resolved`,
      1,
      { cause: error, tag: "ReleaseBranchRestoreFailed" },
    );
  }
}
