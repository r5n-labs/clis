import { Exit, errorMessage } from "@r5n/cli-core";
import { type Package, releaseMembers, type Stone } from "../domain";
import type { NpmVisibility } from "./release/npm-visibility";
import type { ReleaseLedgerData } from "./release-ledger";

const RELEASE_REPORT_SCHEMA_VERSION = 1 as const;
const UNTYPED_ERROR_TAG = "Error";

export type ReleaseReportMode = "abort" | "dry-run" | "publish-only" | "release" | "resume";

export type ReleaseReportStatus = "aborted" | "blocked" | "completed" | "failed" | "planned";

export type ReleaseReportPackage = {
  name: string;
  oldVersion: string;
  newVersion: string;
  private: boolean;
  published: boolean;
  registry: string | null;
  tag: string | null;
  integrity: string | null;
  visible: boolean | null;
};

export type ReleaseReportIssue = { message: string; hint?: string };

export type ReleaseReportChangelog = { file: string; entry: string };

export type ReleaseReportAbort = { commitDiscarded: boolean; deletedTags: string[] };

export type ReleaseReportError = { _tag: string; message: string; hint?: string; causes?: string[] };

export type ReleaseReport = {
  schemaVersion: typeof RELEASE_REPORT_SCHEMA_VERSION;
  command: "roll";
  mode: ReleaseReportMode;
  status: ReleaseReportStatus;
  published: boolean;
  publishedPackages: { name: string; version: string }[];
  packages: ReleaseReportPackage[];
  releaseId: string | null;
  baseCommit: string | null;
  releaseCommit: string | null;
  tags: string[];
  stones: string[];
  operations: { npmTag: string; pushed: boolean; providerReleases: boolean };
  warnings: string[];
  abort?: ReleaseReportAbort;
  blockers?: ReleaseReportIssue[];
  changelogs?: ReleaseReportChangelog[];
  error?: ReleaseReportError;
};

export type ReleaseReportInput = {
  abort?: ReleaseReportAbort;
  blockers?: readonly ReleaseReportIssue[];
  changelogs?: readonly ReleaseReportChangelog[];
  error?: unknown;
  ledger: ReleaseLedgerData | null;
  releaseCommit?: string;
  mode: ReleaseReportMode;
  npmTag: string;
  npmVisibility?: readonly NpmVisibility[];
  packages: readonly Package[];
  status: ReleaseReportStatus;
  stones: readonly Stone[];
  tagsEnabled: boolean;
  warnings?: readonly string[];
};

export function buildReleaseReport(input: ReleaseReportInput): ReleaseReport {
  const { ledger } = input;
  const packages = ledger ? fromLedger(ledger, input.npmVisibility ?? []) : fromPlan(input.packages);
  const publishedPackages = packages
    .filter((pkg) => pkg.published)
    .map((pkg) => ({ name: pkg.name, version: pkg.newVersion }));

  const report: ReleaseReport = {
    baseCommit: ledger?.baseCommit ?? null,
    command: "roll",
    mode: input.mode,
    operations: {
      npmTag: ledger?.options.npmTag ?? input.npmTag,
      providerReleases: hasCompletedProviderReleases(ledger),
      pushed: ledger?.operations.push?.state === "completed",
    },
    packages,
    published: publishedPackages.length > 0,
    publishedPackages,
    releaseCommit: input.abort?.commitDiscarded ? null : (ledger?.releaseCommit ?? input.releaseCommit ?? null),
    releaseId: ledger?.id ?? null,
    schemaVersion: RELEASE_REPORT_SCHEMA_VERSION,
    status: input.status,
    stones: ledger ? ledger.stones.map((stone) => stone.id) : input.stones.map((stone) => stone.id),
    tags: withoutDeletedTags(
      ledger ? (ledger.tagsReady ? [...ledger.releaseTags] : []) : predictTags(input.packages, input.tagsEnabled),
      input.abort,
    ),
    warnings: [...(input.warnings ?? [])],
  };

  if (input.abort)
    report.abort = { commitDiscarded: input.abort.commitDiscarded, deletedTags: [...input.abort.deletedTags] };
  if (input.blockers) report.blockers = input.blockers.map((issue) => ({ ...issue }));
  if (input.changelogs) report.changelogs = input.changelogs.map((changelog) => ({ ...changelog }));
  if (input.error !== undefined) report.error = describeError(input.error);

  return report;
}

function fromLedger(ledger: ReleaseLedgerData, visibility: readonly NpmVisibility[]): ReleaseReportPackage[] {
  return ledger.packages.map((pkg) => ({
    integrity: ledger.artifacts[pkg.name]?.integrity ?? null,
    name: pkg.name,
    newVersion: pkg.newVersion,
    oldVersion: pkg.oldVersion,
    private: pkg.isPrivate,
    published: ledger.operations.npm[pkg.name]?.state === "completed",
    registry: ledger.operations.npmRegistries[pkg.name] ?? null,
    tag: ledger.tagsReady
      ? (ledger.releaseTags.find((tag) => tag === formatReleaseTag(pkg.name, pkg.newVersion)) ?? null)
      : null,
    visible: readVisibility(visibility, pkg.name),
  }));
}

function readVisibility(visibility: readonly NpmVisibility[], name: string): boolean | null {
  const result = visibility.find((entry) => entry.name === name);
  return result ? result.state === "visible" : null;
}

function formatReleaseTag(name: string, version: string): string {
  return `${name}@${version}`;
}

function fromPlan(packages: readonly Package[]): ReleaseReportPackage[] {
  return releaseMembers(packages).map((pkg) => ({
    integrity: null,
    name: pkg.name,
    newVersion: pkg.newVersion ?? pkg.version,
    oldVersion: pkg.version,
    private: pkg.isPrivate,
    published: false,
    registry: null,
    tag: null,
    visible: null,
  }));
}

function predictTags(packages: readonly Package[], tagsEnabled: boolean): string[] {
  if (!tagsEnabled) return [];
  return releaseMembers(packages)
    .map((pkg) => formatReleaseTag(pkg.name, pkg.newVersion ?? pkg.version))
    .sort();
}

function withoutDeletedTags(tags: string[], abort: ReleaseReportAbort | undefined): string[] {
  return abort ? tags.filter((tag) => !abort.deletedTags.includes(tag)) : tags;
}

function hasCompletedProviderReleases(ledger: ReleaseLedgerData | null): boolean {
  const releases = Object.values(ledger?.operations.providerReleases ?? {});
  return releases.length > 0 && releases.every((release) => release.state === "completed");
}

function describeError(error: unknown): ReleaseReportError {
  const hint = error instanceof Exit ? error.hint : undefined;
  const causes = collectCauses(error);

  return {
    _tag: tagOf(error),
    ...(causes.length > 0 ? { causes } : {}),
    ...(hint ? { hint } : {}),
    message: errorMessage(error),
  };
}

function tagOf(error: unknown): string {
  if (!(error instanceof Error)) return UNTYPED_ERROR_TAG;
  const tag: unknown = Reflect.get(error, "_tag");
  return typeof tag === "string" ? tag : error.name;
}

function collectCauses(error: unknown, seen = new Set<unknown>()): string[] {
  if (!(error instanceof Error) || seen.has(error)) return [];
  seen.add(error);

  const nested = error instanceof AggregateError ? error.errors : [];
  const causes = [...nested, error.cause].filter((cause): cause is Error => cause instanceof Error);

  return causes.flatMap((cause) => [cause.message, ...collectCauses(cause, seen)]);
}
