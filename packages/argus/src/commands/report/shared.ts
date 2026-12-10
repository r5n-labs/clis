import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { args, Exit, FAILURE_EXIT_CODE, positionals } from "@r5n/cli-core";
import { loadConfig } from "../../config/loader";
import type { LoadedConfig } from "../../config/types";
import { parseReviewQueue } from "../../config/validation";
import { JSON_INDENT, REPORTS_DIRECTORY } from "../../constants";
import type { ReviewQueue } from "../../domain/review-queue";
import { htmlReport } from "../../reports/html";
import { ReviewCatalogue } from "../../reports/ReviewCatalogue";
import type { Report } from "../../reports/report-data";
import { ReviewSnapshotStore, type TemplateSelection } from "../../verification/ReviewSnapshotStore";
import type { SnapshotIndex } from "../../verification/snapshot-index";
import { validateStringOptions } from "../options";

const PRIVATE_FILE_MODE = 0o600;
const PRIVATE_DIRECTORY_MODE = 0o700;

export const snapshotArgs = args({
  config: { type: "string", description: "Path to Argus configuration" },
  snapshot: { type: "string", description: "Saved snapshot ID (defaults to latest)" },
});
export const selectionArgs = args({
  ...snapshotArgs,
  queue: { type: "string", description: "findings, context or documentation (default: all)" },
  includeVerified: {
    type: "boolean",
    default: false,
    description: "Include candidates settled when this snapshot was created",
  },
});
export const idPositionals = positionals({
  id: { description: "Full review or evidence ID (omit to choose a candidate in a terminal)" },
});

type SnapshotOptions = { config?: string; snapshot?: string; includeVerified?: boolean };

export function openSnapshot(
  options: SnapshotOptions,
  selection?: TemplateSelection,
): { loaded: LoadedConfig; report: Report; snapshots: ReviewSnapshotStore; catalogue: ReviewCatalogue } {
  validateStringOptions(options, ["config", "snapshot"]);
  const loaded = loadConfig(options.config);
  const snapshots = new ReviewSnapshotStore(loaded);
  const report = snapshots.read(options.snapshot);
  snapshots.attachTemplate(report, selection ?? (options.includeVerified ? "all-candidates" : "candidates"));
  return { loaded, report, snapshots, catalogue: new ReviewCatalogue(report, options.includeVerified) };
}

export function openIndex(options: SnapshotOptions): SnapshotIndex {
  validateStringOptions(options, ["config", "snapshot"]);
  return new ReviewSnapshotStore(loadConfig(options.config)).readIndex(options.snapshot);
}

export function selectedQueue(value?: string): ReviewQueue | undefined {
  return value === undefined ? undefined : parseReviewQueue(value);
}

export function formatJson(value: unknown): string {
  return JSON.stringify(value, null, JSON_INDENT);
}

export async function writeHtml(report: Report, stateDir: string, destination?: string): Promise<string> {
  const path = destination
    ? resolve(destination)
    : join(stateDir, REPORTS_DIRECTORY, `${new Date().toISOString().replaceAll(":", "-")}.html`);
  const html = await htmlReport(report);
  try {
    mkdirSync(dirname(path), { recursive: true, mode: PRIVATE_DIRECTORY_MODE });
    writeFileSync(path, html, { flag: "wx", mode: PRIVATE_FILE_MODE });
  } catch (cause) {
    throw new Exit(
      `Cannot create report: ${path}`,
      "Choose an unused file path and check directory permissions",
      FAILURE_EXIT_CODE,
      { cause },
    );
  }
  return path;
}
