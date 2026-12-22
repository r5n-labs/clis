import { CLI_BIN } from "../constants";
import type { Package, Stone } from "../domain";
import {
  buildReleaseDigest,
  buildReleasePrTitle as buildTitle,
  formatChangeLine,
  formatReleaseCommitBody,
  type ReleaseChangeGroup,
  type ReleaseDigest,
  type ReleasePackage,
} from "../services";
import type { ChangelogSections, ReleaseConfig } from "../types";

export const RELEASE_BRANCH = "sisyphus/release";
export const RELEASE_PR_TITLE_PREFIX = "chore(release):";
const SHORT_COMMIT_LENGTH = 7;

export type UnpublishedRelease = {
  commit: string;
  timestamp: string;
  reason: string;
  packages: { name: string; version: string }[];
};

export type ReleasePrContext = {
  carried?: UnpublishedRelease;
  sections: ChangelogSections;
  release: Pick<ReleaseConfig, "createRelease" | "npm" | "tags">;
  source: { base: string; commit: string };
};

export function shortCommit(commit: string): string {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

export function buildReleasePrTitle(packages: readonly Package[]): string {
  return buildTitle(RELEASE_PR_TITLE_PREFIX, packages);
}

export function buildReleaseCommitMessage(
  packages: readonly Package[],
  stones: readonly Stone[],
  context: ReleasePrContext,
): string {
  const digest = buildReleaseDigest(stones, packages, context.sections);
  return `${buildReleasePrTitle(packages)}\n\n${formatReleaseCommitBody(digest)}`;
}

export function buildReleasePrBody(
  packages: readonly Package[],
  stones: readonly Stone[],
  context: ReleasePrContext,
): string {
  const digest = buildReleaseDigest(stones, packages, context.sections);
  return [
    buildPlanSection(digest),
    ...(context.carried ? [buildCarriedSection(context.carried)] : []),
    ...digest.groups.map(buildChangeSection),
    buildOutcomeSection(context),
    buildStonesSection(stones),
    buildFooter(),
  ].join("\n");
}

function buildCarriedSection(carried: UnpublishedRelease): string {
  const versions = carried.packages.map(({ name, version }) => `\`${name}@${version}\``).join(", ");
  return [
    "## Unpublished release carried forward",
    "",
    `\`${shortCommit(carried.commit)}\` merged release \`${carried.timestamp}\` (${versions}), which can never be published: publish-only refuses it with \`${carried.reason}\`.`,
    "Those versions stay unpublished, and their changes are released here under the new versions.",
    "",
  ].join("\n");
}

function buildPlanSection({ packages }: ReleaseDigest): string {
  return [
    "## Release plan",
    "",
    "| Package | Version | Bump | Why |",
    "| --- | --- | --- | --- |",
    ...packages.map(buildPackageRow),
    "",
  ].join("\n");
}

function buildPackageRow(pkg: ReleasePackage): string {
  const name = pkg.isPrivate ? `\`${pkg.name}\` (private)` : `\`${pkg.name}\``;
  return `| ${name} | ${pkg.from} → ${pkg.to} | ${pkg.bump ?? "none"} | ${pkg.reason} |`;
}

function buildChangeSection(group: ReleaseChangeGroup): string {
  const lines = group.changes.flatMap((change) => [
    `- ${formatChangeLine(change)}${change.hash ? ` — \`${change.hash}\`` : ""}`,
    ...change.notes.map((note) => `  - ${note}`),
  ]);
  return [`## ${group.heading}`, "", ...lines, ""].join("\n");
}

function buildOutcomeSection({ release, source }: ReleasePrContext): string {
  const steps = [
    release.tags ? "Every released package is tagged at the merge commit as `name@version`." : null,
    release.npm
      ? "Public packages are built, packed and published to npm in dependency order; private packages are tagged but never published."
      : null,
    release.createRelease ? "A release is created on the provider for each package." : null,
  ].filter((step): step is string => step !== null);
  const body =
    steps.length > 0 ? steps.map((step) => `- ${step}`) : ["- The release workflow runs for the versions above."];
  return [
    "## When this merges",
    "",
    "The merge starts the release workflow. It does not add commits to the base branch.",
    "",
    `Prepared from \`${source.base}\` at \`${shortCommit(source.commit)}\`. Merge it only while that is still the tip of \`${source.base}\`: a release merged after the base moved cannot be published, and the next \`${CLI_BIN} roll --pr\` carries it into a new release PR.`,
    "",
    ...body,
    "",
  ].join("\n");
}

function buildStonesSection(stones: readonly Stone[]): string {
  return [
    "<details>",
    `<summary>Stones (${stones.length})</summary>`,
    "",
    ...stones.map((stone) => `- \`${stone.id}\`: ${stone.message}`),
    "",
    "</details>",
    "",
  ].join("\n");
}

function buildFooter(): string {
  return [
    "---",
    "*This PR was automatically created by [Sisyphus](https://github.com/r5n-labs/clis).*",
    "*Merging this PR will trigger the release workflow.*",
  ].join("\n");
}
