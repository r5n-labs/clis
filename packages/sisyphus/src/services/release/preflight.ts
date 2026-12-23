import { Exit } from "@r5n/cli-core";
import { type Package, releaseMembers, type Stone } from "../../domain";
import { createGitProvider } from "../../providers";
import { validateReleaseCheckout } from "../ReleaseSource";
import { ReleaseLedger } from "../release-ledger";
import { assertUnitLockstep } from "../release-unit-version";
import type { BuildOutputMatcher } from "./build-output-matcher";
import { assertBuildOutputsUntracked } from "./build-outputs";
import { getCommitAuthorArg } from "./commit-meta";
import { listUncommittedSources, resolveRef, toLiteralPathspec, validateOwnedPaths } from "./git-state";
import { validateProviderDestination } from "./ledger-plan";
import { formatReleaseTag } from "./local-release";
import { validateRepositoryIgnoredInputs } from "./npm-pack";
import { getPublishablePackages, resolveNpmRegistry, resolveReleaseNpmTag } from "./npm-registry";
import {
  getCurrentBranchName,
  getDestinationProvider,
  getSinglePushUrl,
  resolvePushRemote,
  resolvePushTarget,
  resolveRemoteDestination,
} from "./remote-url";
import { runInContext } from "./run";
import {
  assertRunningFromRepositoryRoot,
  getBuildConfig,
  getOwnedPaths,
  getRepositoryRoot,
  type ReleaseSession,
} from "./session";
import { requirePrebuiltDirectory } from "./unit-artifacts";

const LISTED_CHANGES_LIMIT = 20;

export type PreflightScope = { publishOnly: boolean };

export type PreflightIssue = { message: string; hint?: string };

type PreflightCheck = () => Promise<void>;

const RELEASE_SCOPE: PreflightScope = { publishOnly: false };

export async function assertNoActiveRelease(): Promise<void> {
  const activeLedger = await ReleaseLedger.loadActive(process.cwd(), { verifyFiles: false });
  if (!activeLedger) return;
  throw new Exit(`Release ${activeLedger.id} is incomplete`, "Run sis roll --resume before starting another release");
}

export async function runPreflight(
  session: ReleaseSession,
  packages: Package[],
  stones: Stone[],
  scope: PreflightScope = RELEASE_SCOPE,
): Promise<void> {
  for (const check of listChecks(session, packages, stones, scope)) await check();
}

export async function inspectPreflight(
  session: ReleaseSession,
  packages: Package[],
  stones: Stone[],
  scope: PreflightScope = RELEASE_SCOPE,
): Promise<PreflightIssue[]> {
  const issues: PreflightIssue[] = [];
  for (const check of listChecks(session, packages, stones, scope)) {
    try {
      await check();
    } catch (error) {
      const issue = describeIssue(error);
      if (!issues.some((known) => known.message === issue.message && known.hint === issue.hint)) issues.push(issue);
    }
  }
  return issues;
}

function listChecks(
  session: ReleaseSession,
  packages: Package[],
  stones: Stone[],
  scope: PreflightScope,
): PreflightCheck[] {
  const { options } = session;
  const changesFiles = !scope.publishOnly;
  const commits = changesFiles && options.commit !== false;
  const pushes = scope.publishOnly ? options.tags : options.push;
  const checks: Array<PreflightCheck | false> = [
    () => assertNoActiveRelease(),
    () => assertRunningFromRepositoryRoot(session),
    commits && (async () => void getCommitAuthorArg(session.config.get("commit"))),
    options.npm && (async () => assertNpmConfig(session, packages)),
    changesFiles && (() => assertUnitsInLockstep(packages)),
    changesFiles && (() => assertOwnedPathsClean(session, packages, stones)),
    options.tags && (() => assertReleaseTagsAvailable(packages)),
    pushes && (() => assertPushDestination(session, scope)),
    options.npm && (() => assertNpmPublishable(session, packages, stones, scope)),
    options.npm && (() => assertDeclaredOutputsUntracked(session, packages)),
    options.npm && (() => assertNoIgnoredBuildInputs(session, packages)),
    options.npm && (() => assertPrebuiltDirectories(packages)),
  ];
  return checks.filter((check): check is PreflightCheck => check !== false);
}

async function assertOwnedPathsClean(session: ReleaseSession, packages: Package[], stones: Stone[]): Promise<void> {
  const ownedPaths = await getOwnedPaths(session, packages, stones);
  await validateOwnedPaths(ownedPaths, await getRepositoryRoot(session));
  const pathspecs = ownedPaths.map((path) => toLiteralPathspec(path));
  const result = await runInContext(
    () => Bun.$`git status --porcelain=v1 -z --untracked-files=all -- ${pathspecs}`.quiet(),
    "Failed to inspect release files",
  );
  if (result.stdout.length === 0) return;

  throw new Exit("Release files have uncommitted changes", `Commit or stash these files:\n${ownedPaths.join("\n")}`);
}

async function assertUnitsInLockstep(packages: Package[]): Promise<void> {
  for (const pkg of packages) {
    if (pkg.unit) await assertUnitLockstep(pkg.unit, pkg.version);
  }
}

async function assertReleaseTagsAvailable(packages: Package[]): Promise<void> {
  const existing: string[] = [];
  for (const pkg of releaseMembers(packages)) {
    const tag = formatReleaseTag(pkg);
    if (await resolveRef(`refs/tags/${tag}`)) existing.push(tag);
  }
  if (existing.length === 0) return;

  throw new Exit(
    `Release tags already exist: ${existing.join(", ")}`,
    "Delete the stale tags or bump to versions that have not been released",
    1,
    { tag: "ReleaseTagExists" },
  );
}

async function assertPushDestination(session: ReleaseSession, scope: PreflightScope): Promise<void> {
  const remote = scope.publishOnly
    ? await resolvePushRemote(await getCurrentBranchName())
    : (await resolvePushTarget()).remote;
  const settings = session.config.get("provider");
  const repositoryRoot = () => getRepositoryRoot(session);
  const destination = await resolveRemoteDestination(await getSinglePushUrl(remote), repositoryRoot, settings);
  validateProviderDestination(session, destination);
  if (!session.options.createRelease) return;
  session.provider ??= await createGitProvider(getDestinationProvider(destination, settings), settings);
}

function assertNpmConfig(session: ReleaseSession, packages: Package[]): void {
  resolveReleaseNpmTag(packages, session.config.get("tag"));
  getBuildConfig(session);
}

async function assertNpmPublishable(
  session: ReleaseSession,
  packages: Package[],
  stones: Stone[],
  scope: PreflightScope,
): Promise<void> {
  for (const pkg of await getPublishablePackages(releaseMembers(packages))) await resolveNpmRegistry(pkg);

  const repositoryRoot = await getRepositoryRoot(session);
  const releaseFiles = scope.publishOnly ? [] : await getOwnedPaths(session, packages, stones);
  await validateReleaseCheckout(repositoryRoot);
  const changes = await listUncommittedSources(repositoryRoot, releaseFiles);
  if (changes.length === 0) return;

  const listed = changes.slice(0, LISTED_CHANGES_LIMIT).join("\n");
  const more = changes.length > LISTED_CHANGES_LIMIT ? `\n...and ${changes.length - LISTED_CHANGES_LIMIT} more` : "";
  throw new Exit(
    "Repository has uncommitted changes outside the release files",
    `Npm releases pack committed source only; commit or stash these files first:\n${listed}${more}`,
  );
}

async function assertDeclaredOutputsUntracked(session: ReleaseSession, packages: Package[]): Promise<void> {
  const matcher = await getPackedBuildMatcher(session, packages);
  if (!matcher) return;
  await assertBuildOutputsUntracked(await getRepositoryRoot(session), matcher);
}

async function assertNoIgnoredBuildInputs(session: ReleaseSession, packages: Package[]): Promise<void> {
  const matcher = await getPackedBuildMatcher(session, packages);
  if (!matcher) return;
  await validateRepositoryIgnoredInputs(await getRepositoryRoot(session), "", matcher);
}

async function assertPrebuiltDirectories(packages: Package[]): Promise<void> {
  for (const pkg of packages) {
    if (!pkg.unit) continue;
    if ((await getPublishablePackages(pkg.releaseMembers())).length > 0) await requirePrebuiltDirectory(pkg.unit);
  }
}

async function getPackedBuildMatcher(
  session: ReleaseSession,
  packages: Package[],
): Promise<BuildOutputMatcher | undefined> {
  const publishable = await getPublishablePackages(releaseMembers(packages));
  return publishable.length === 0 ? undefined : getBuildConfig(session).matcher;
}

function describeIssue(error: unknown): PreflightIssue {
  const message = error instanceof Error ? error.message : String(error);
  const hint = error instanceof Exit ? error.hint : undefined;
  return hint ? { hint, message } : { message };
}
