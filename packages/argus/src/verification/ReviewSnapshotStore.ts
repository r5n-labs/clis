import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Exit, FAILURE_EXIT_CODE, hasErrorCode } from "@r5n/cli-core";
import { object } from "banditypes";
import { readJson } from "../config/loader";
import type { LoadedConfig } from "../config/types";
import { closed, record, strings, textValue } from "../config/validation";
import {
  CACHE_DIRECTORY,
  JSON_INDENT,
  REPORTS_DIRECTORY,
  REVIEWS_DIRECTORY,
  VERIFICATIONS_DIRECTORY,
} from "../constants";
import { reviewCandidates } from "../reports/llm";
import type { Report } from "../reports/report-data";
import { REVIEW_PROTOCOL } from "../reports/review-protocol";
import {
  compactContextReviews,
  restoreContextReviews,
  restoreEvidence,
  SharedEvidence,
} from "../reports/SharedEvidence";
import { parseReport } from "../reports/schema";
import { hashProjectText, projectPaths, UNREADABLE_FILE_TAG } from "../services/project-files";
import { writeJson } from "../storage/EvaluationStore";
import { fingerprint } from "../storage/fingerprints";
import { hashValue, parseVerificationImport, type VerificationImport } from "./schema";
import { parseSnapshotIndex, type SnapshotIndex, snapshotIndex } from "./snapshot-index";
import { parseSubmission } from "./submission";
import { verdictTemplate } from "./template";

type SnapshotIdentity = {
  version: 1;
  root: string;
  protocol: string;
  reportHash: string;
  reviewIds: string[];
  files: Record<string, string>;
};

const INDEX_HINT =
  "Run 'argus report create' and list the snapshot it saves; argus report show and argus report export still read this one without its index";
const TEMPLATE_FILE_MODE = 0o600;
export const LATEST_SNAPSHOT_FILE = "latest.json";
const TEMPLATE_SUFFIXES = {
  candidates: "verdicts",
  "all-candidates": "all-verdicts",
  "all-checks": "report-verdicts",
} as const;
export type TemplateSelection = keyof typeof TEMPLATE_SUFFIXES;
type VerdictTemplateSummary = { path: string; modified: number; progress: { completed: number; total: number } | null };

export function reviewsDirectory(stateDir: string): string {
  return join(stateDir, REVIEWS_DIRECTORY);
}

export function templateFile(directory: string, snapshotId: string, selection: TemplateSelection): string {
  return join(directory, `${hashValue(snapshotId)}.${TEMPLATE_SUFFIXES[selection]}.json`);
}

export function indexFile(directory: string, snapshotId: string): string {
  return join(directory, `${hashValue(snapshotId)}.index.json`);
}

function templateProgress(path: string): VerdictTemplateSummary["progress"] {
  try {
    const { verdicts } = parseSubmission(readJson(path));
    return { completed: verdicts.filter((item) => item.verdict !== "").length, total: verdicts.length };
  } catch {
    return null;
  }
}

export class ReviewSnapshotStore {
  private readonly directory: string;

  constructor(private readonly loaded: LoadedConfig) {
    this.directory = reviewsDirectory(loaded.stateDir);
  }

  captureFiles(): Record<string, string> {
    const { root, stateDir, config } = this.loaded;
    const state = relative(root, stateDir);
    const statePaths = state
      ? [state]
      : [CACHE_DIRECTORY, REPORTS_DIRECTORY, REVIEWS_DIRECTORY, VERIFICATIONS_DIRECTORY];
    const exclude = [...config.exclude, ".git", ...statePaths];
    const files = new Map<string, string>();
    for (const path of projectPaths(root, exclude)) {
      const sha256 = textChecksum(root, path);
      if (sha256) files.set(path, sha256);
    }
    return Object.fromEntries(files);
  }

  save(report: Report, files: Record<string, string>): void {
    const identity: SnapshotIdentity = {
      version: 1,
      root: report.root,
      protocol: REVIEW_PROTOCOL,
      reportHash: snapshotReportHash(report),
      reviewIds: report.results.map((item) => item.reviewId).sort(),
      files,
    };
    const id = fingerprint(identity);
    const path = this.path(id);
    if (!existsSync(path)) {
      const shared = new SharedEvidence(report.contexts);
      const results = compactContextReviews(report.results);
      writeJson(
        path,
        { identity, report: { ...report, results, contexts: shared.contexts }, evidence: shared.fragments },
        "compact",
      );
    }
    writeJson(this.indexPath(id), snapshotIndex(id, report), "compact");
    report.snapshotId = id;
    writeJson(join(this.directory, LATEST_SNAPSHOT_FILE), { snapshotId: id });
  }

  resolve(value: unknown): VerificationImport {
    if (record(value, "verification").version !== 2) return parseVerificationImport(value);
    const submission = parseSubmission(value);
    const { identity: snapshot } = this.load(submission.snapshotId);
    const known = new Set(snapshot.reviewIds);
    const verdicts: VerificationImport["verdicts"] = [];
    for (const item of submission.verdicts) {
      if (!known.has(item.reviewId)) throw new Exit(`Unknown review ID in snapshot: ${item.reviewId}`);
      if (!item.verdict) continue;
      const evidence = item.evidence.map((path) => {
        const sha256 = Object.hasOwn(snapshot.files, path) ? snapshot.files[path] : undefined;
        if (!sha256)
          throw new Exit(
            `Evidence was not captured in this review: ${path}`,
            "Export a fresh LLM report before reviewing this file",
          );
        return { path, sha256 };
      });
      verdicts.push({ ...item, verdict: item.verdict, evidence });
    }
    return { version: 1, reviewer: submission.reviewer, verdicts };
  }

  saveTemplate(report: Report, selection: TemplateSelection = "candidates"): string {
    if (!report.snapshotId) throw new Exit("Save the review snapshot before creating a verdict template");
    const path = this.templatePath(report.snapshotId, selection);
    const selected =
      selection === "all-checks" ? report.results : reviewCandidates(report, selection === "all-candidates");
    const ids = selected.map((item) => item.reviewId);
    try {
      writeFileSync(path, `${JSON.stringify(verdictTemplate(report.snapshotId, ids), null, JSON_INDENT)}\n`, {
        flag: "wx",
        mode: TEMPLATE_FILE_MODE,
      });
    } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) throw error;
    }
    report.verdictFile = path;
    return path;
  }

  attachTemplate(report: Report, selection: TemplateSelection = "candidates"): void {
    if (!report.snapshotId) return;
    const path = this.templatePath(report.snapshotId, selection);
    if (existsSync(path)) report.verdictFile = path;
  }

  private templatePath(snapshotId: string, selection: TemplateSelection): string {
    return templateFile(this.directory, snapshotId, selection);
  }

  read(id?: string): Report {
    const snapshotId = this.resolveId(id);
    const saved = this.load(snapshotId);
    const report = parseReport(saved.report);
    report.snapshotId = snapshotId;
    return report;
  }

  readIndex(id?: string): SnapshotIndex {
    const snapshotId = this.resolveId(id);
    this.requireSnapshot(snapshotId);
    const path = this.indexPath(snapshotId);
    if (!existsSync(path)) throw new Exit(`Review snapshot ${snapshotId} has no candidate index`, INDEX_HINT);
    let index: SnapshotIndex;
    try {
      index = parseSnapshotIndex(readJson(path));
    } catch (cause) {
      throw new Exit(`Cannot read review snapshot index: ${path}`, INDEX_HINT, FAILURE_EXIT_CODE, { cause });
    }
    if (index.snapshotId !== snapshotId || index.root !== this.loaded.root || index.protocol !== REVIEW_PROTOCOL)
      throw new Exit("Review snapshot does not match this project or review protocol");
    return index;
  }

  location(id: string): string {
    return this.path(id);
  }

  private resolveId(id?: string): string {
    if (id !== undefined) return id;
    const latest = join(this.directory, LATEST_SNAPSHOT_FILE);
    if (!existsSync(latest)) throw new Exit("No review snapshot found", "Run 'argus report create' first");
    return hashValue(record(readJson(latest), "latest snapshot").snapshotId);
  }

  private requireSnapshot(id: string): string {
    const path = this.path(id);
    if (!existsSync(path))
      throw new Exit(
        "Review snapshot not found",
        "Use the same Argus config that exported the report, or export a fresh report",
      );
    return path;
  }

  templates(): VerdictTemplateSummary[] {
    if (!existsSync(this.directory)) return [];
    return readdirSync(this.directory, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() && Object.values(TEMPLATE_SUFFIXES).some((suffix) => entry.name.endsWith(`.${suffix}.json`)),
      )
      .map((entry) => {
        const path = join(this.directory, entry.name);
        return { path, modified: statSync(path).mtimeMs, progress: templateProgress(path) };
      })
      .sort((a, b) => b.modified - a.modified || a.path.localeCompare(b.path));
  }

  private load(id: string): { identity: SnapshotIdentity; report: Record<string, unknown> } {
    const path = this.requireSnapshot(id);
    const raw = closed(readJson(path), "review snapshot", ["identity", "report", "evidence"]);
    const identity = object<SnapshotIdentity>({
      version: (v) => {
        if (v !== 1) throw new Exit("Unsupported review snapshot version");
        return v;
      },
      root: textValue,
      protocol: textValue,
      reportHash: hashValue,
      reviewIds: (v) => strings(v).map(hashValue),
      files: (v) =>
        Object.fromEntries(Object.entries(record(v, "snapshot files")).map(([path, hash]) => [path, hashValue(hash)])),
    })(closed(raw.identity, "snapshot identity", ["version", "root", "protocol", "reportHash", "reviewIds", "files"]));
    if (fingerprint(identity) !== id || identity.root !== this.loaded.root || identity.protocol !== REVIEW_PROTOCOL)
      throw new Exit("Review snapshot does not match this project or review protocol");
    const report = restoreContextReviews(
      raw.evidence === undefined ? record(raw.report, "snapshot report") : restoreEvidence(raw.report, raw.evidence),
    );
    if (identity.reportHash !== snapshotReportHash(report))
      throw new Exit("Saved review report does not match its snapshot");
    return { identity, report };
  }

  private path(id: string): string {
    return join(this.directory, `${hashValue(id)}.json`);
  }

  private indexPath(id: string): string {
    return indexFile(this.directory, id);
  }
}

function textChecksum(root: string, path: string): string | undefined {
  try {
    return hashProjectText(root, path);
  } catch (error) {
    if (error instanceof Exit && error._tag === UNREADABLE_FILE_TAG) return undefined;
    throw error;
  }
}

function snapshotReportHash(report: Record<string, unknown>): string {
  const content: Record<string, unknown> = { ...report, generatedAt: "", snapshotId: null };
  delete content.verdictFile;
  return fingerprint(content);
}
