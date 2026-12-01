import { args, type CommandContext, canPrompt, color, confirm, log, note, spinner, UsageError } from "@r5n/cli-core";
import { DEFAULT_NPM_TAG } from "../constants";
import type { Package, Stone } from "../domain";
import {
  buildReleaseReport,
  getNpmTag,
  type NpmVisibility,
  type PreflightIssue,
  type ReleaseLedgerData,
  type ReleaseReportInput,
  type ReleaseReportMode,
  type ReleaseReportStatus,
  type ReleaseRuntime,
  resolveReleaseNpmTag,
} from "../services";
import { canPromptForCredentials } from "../services/release/remote-git";
import type { SisyphusConfig } from "../types";

export const rollArgs = args({
  abort: {
    default: false,
    description: "Discard the incomplete release commit and tags if nothing external has started",
    type: "boolean",
  },
  changelog: { alias: "c", description: "Generate changelogs", type: "boolean" },
  createRelease: { alias: "r", description: "Create a release on git provider", type: "boolean" },
  dryRun: { alias: "d", description: "Check and preview the release without making changes", type: "boolean" },
  keep: { default: false, description: "Keep the changelog files written by --preview", type: "boolean" },
  noCommit: { default: false, description: "Skip creating release commit", type: "boolean" },
  npm: { alias: "n", description: "Publish to NPM", type: "boolean" },
  preview: {
    default: false,
    description: "Write the changelogs, report them, then revert them unless --keep is passed",
    type: "boolean",
  },
  publishOnly: { default: false, description: "Publish from currentRelease (no file changes)", type: "boolean" },
  push: { alias: "p", description: "Push commits and tags to remote", type: "boolean" },
  resume: { default: false, description: "Resume an incomplete release", type: "boolean" },
  tags: { alias: "t", description: "Create git tags", type: "boolean" },
  yes: {
    alias: "y",
    default: false,
    description: "Consent to the release without a confirmation prompt",
    type: "boolean",
  },
});

export type RollContext = CommandContext<SisyphusConfig, typeof rollArgs>;

export type ReportContext = {
  ledger?: ReleaseLedgerData;
  releaseCommit?: string;
  mode: ReleaseReportMode;
  npmTag: string;
  npmVisibility?: NpmVisibility[];
  packages: Package[];
  stones: Stone[];
  tagsEnabled?: boolean;
};

export type RollState = {
  ctx: RollContext;
  report: ReportContext;
  warnings: string[];
  npmVisibilityTimeout: number;
  emitted: boolean;
};

export type RollReporter = {
  info: (message: string) => void;
  note: (message: string, title: string) => void;
  start: (message: string) => void;
  step: (message: string) => void;
  stop: (message: string) => void;
  warn: (message: string) => void;
};

const BLOCKED_EXIT_CODE = 1;

const CONSENT_HINT = "Pass --yes to consent to the release, or use --dry-run to preview it";

export function resolveRollRuntime(ctx: RollContext): ReleaseRuntime {
  return { interactive: canPromptForCredentials(ctx, ctx.args.yes) };
}

export function createRollState(ctx: RollContext): RollState {
  return {
    ctx,
    emitted: false,
    npmVisibilityTimeout: 0,
    report: { mode: "release", npmTag: DEFAULT_NPM_TAG, packages: [], stones: [] },
    warnings: [],
  };
}

export function createRollReporter(json: boolean): RollReporter {
  if (json) {
    const noop = () => undefined;
    return { info: noop, note: noop, start: noop, step: noop, stop: noop, warn: noop };
  }

  const progress = spinner();

  return {
    info: (message) => log.info(message),
    note: (message, title) => note(message, title),
    start: (message) => progress.start(message),
    step: (message) => log.step(message),
    stop: (message) => progress.stop(message),
    warn: (message) => log.warn(message),
  };
}

export function recordWarning(state: RollState, message: string): void {
  state.warnings.push(message);
  if (!state.ctx.json) log.warn(color.yellow(message));
}

export function buildReport(
  state: RollState,
  status: ReleaseReportStatus,
  extra: Partial<ReleaseReportInput> = {},
): ReturnType<typeof buildReleaseReport> {
  const { ctx, report } = state;
  return buildReleaseReport({
    ledger: report.ledger ?? null,
    mode: report.mode,
    npmTag: report.npmTag,
    npmVisibility: report.npmVisibility,
    packages: report.packages,
    releaseCommit: report.releaseCommit,
    status,
    stones: report.stones,
    tagsEnabled: report.tagsEnabled ?? ctx.args.tags ?? (ctx.config.failure ? false : ctx.config.get("release").tags),
    warnings: state.warnings,
    ...extra,
  });
}

export function emitReport(
  state: RollState,
  status: ReleaseReportStatus,
  extra: Partial<ReleaseReportInput> = {},
): void {
  state.emitted = true;
  state.ctx.output.result(buildReport(state, status, extra));
}

export function reportDryRun(state: RollState, reporter: RollReporter, blockers: PreflightIssue[]): number | undefined {
  if (blockers.length === 0) {
    reporter.info(color.yellow("Dry run complete - no changes made"));
    emitReport(state, "planned");
    return undefined;
  }

  const lines = blockers.map((issue) => `  ${issue.message}${issue.hint ? `\n    ${color.dim(issue.hint)}` : ""}`);
  reporter.warn(`Dry run blocked - the release would stop before changing anything:\n${lines.join("\n")}`);
  emitReport(state, "blocked", { blockers });
  return BLOCKED_EXIT_CODE;
}

export async function confirmRelease(ctx: RollContext, message: string): Promise<boolean> {
  if (ctx.args.yes) return true;

  if (!canPrompt(ctx)) {
    const subject = ctx.json ? "--json" : "A non-interactive release";
    throw new UsageError(`${subject} requires --yes`, CONSENT_HINT);
  }

  return confirm({ initialValue: true, message });
}

export function resolveReportNpmTag(state: RollState, packages: readonly Package[], npm: boolean): string {
  if (!npm) return DEFAULT_NPM_TAG;

  const tag = state.ctx.config.get("tag");
  try {
    return resolveReleaseNpmTag(packages, tag);
  } catch (error) {
    recordWarning(state, `Npm publication would fail: ${error instanceof Error ? error.message : String(error)}`);
    return getNpmTag(tag);
  }
}
