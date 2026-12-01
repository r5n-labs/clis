import { Exit } from "@r5n/cli-core";
import { array, number, object } from "banditypes";
import { closed, parseReviewQueue, textValue } from "../config/validation";
import { type CandidateEntry, candidateEntry } from "../reports/candidates";
import { reviewCandidates } from "../reports/llm";
import type { Report } from "../reports/report-data";
import { REVIEW_PROTOCOL } from "../reports/review-protocol";
import { hashValue, VERDICTS } from "./schema";

const INDEX_VERSION = 1;
const INDEX_FIELDS = ["version", "snapshotId", "root", "protocol", "candidates"];
export type SnapshotIndex = {
  version: typeof INDEX_VERSION;
  snapshotId: string;
  root: string;
  protocol: string;
  candidates: CandidateEntry[];
};

const nullable =
  <T>(parse: (value: unknown) => T) =>
  (value: unknown): T | null =>
    value === null ? null : parse(value);

const parseEntry = object<CandidateEntry>({
  reviewId: hashValue,
  queue: parseReviewQueue,
  path: textValue,
  line: number(),
  target: textValue,
  question: textValue,
  answer: textValue,
  confidence: nullable(number()),
  verification: nullable((value) => {
    const verdict = VERDICTS.find((entry) => entry === value);
    if (!verdict) throw new Exit("Unknown verification verdict");
    return verdict;
  }),
});

const parseIndex = object<SnapshotIndex>({
  version: (value) => {
    if (value !== INDEX_VERSION) throw new Exit("Unsupported review snapshot index version");
    return value;
  },
  snapshotId: hashValue,
  root: textValue,
  protocol: textValue,
  candidates: array(parseEntry),
});

export function snapshotIndex(snapshotId: string, report: Report): SnapshotIndex {
  return {
    version: INDEX_VERSION,
    snapshotId,
    root: report.root,
    protocol: REVIEW_PROTOCOL,
    candidates: reviewCandidates(report, true).map((item) => candidateEntry(report, item)),
  };
}

export function parseSnapshotIndex(value: unknown): SnapshotIndex {
  return parseIndex(closed(value, "snapshot index", INDEX_FIELDS));
}
