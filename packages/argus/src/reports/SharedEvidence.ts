import { Exit } from "@r5n/cli-core";
import { object, string } from "banditypes";
import { record, textValue } from "../config/validation";
import type { ReviewContext } from "../domain/review-plan";
import { fingerprint } from "../storage/fingerprints";
import type { Report } from "./report-data";

export type EvidenceFragment = { path: string; source: string };
export type ReferencedContext = Omit<ReviewContext, "source" | "related"> & {
  sourceId: string;
  related: { path: string; evidenceId: string }[];
};
const parseFragment = object<EvidenceFragment>({ path: textValue, source: string() });

export class SharedEvidence {
  readonly fragments: Record<string, EvidenceFragment> = {};
  readonly contexts: Record<string, ReferencedContext>;
  private readonly identities = new Map<string, Map<string, string>>();

  constructor(contexts: Report["contexts"]) {
    this.contexts = Object.fromEntries(
      Object.entries(contexts).map(([id, { source, related, ...context }]) => [
        id,
        {
          ...context,
          sourceId: this.add({ path: context.path, source }),
          related: related.map((entry) => ({ path: entry.path, evidenceId: this.add(entry) })),
        },
      ]),
    );
  }

  private add({ path, source }: EvidenceFragment): string {
    const paths = this.identities.get(source) ?? new Map<string, string>();
    this.identities.set(source, paths);
    const known = paths.get(path);
    if (known) return known;
    const id = fingerprint({ path, source });
    paths.set(path, id);
    this.fragments[id] ??= { path, source };
    return id;
  }
}

export function compactContextReviews(results: Report["results"]) {
  return results.map(({ contextReview, ...result }) => ({
    ...result,
    contextReview: { expanded: contextReview.expanded, note: contextReview.note },
  }));
}

export function restoreContextReviews(report: Record<string, unknown>): Record<string, unknown> {
  const contexts = record(report.contexts, "snapshot contexts");
  if (!Array.isArray(report.results)) throw new Exit("Invalid snapshot results");
  const results = report.results.map((value) => {
    const result = record(value, "snapshot result");
    const id = textValue(result.contextId);
    if (!Object.hasOwn(contexts, id)) return result;
    const context = record(contexts[id], "context");
    return {
      ...result,
      contextReview: {
        ...record(result.contextReview, "context review"),
        unresolved: context.unresolved ?? [],
        notes: context.notes ?? [],
      },
    };
  });
  return { ...report, results };
}

export function restoreEvidence(value: unknown, evidence: unknown): Record<string, unknown> {
  const report = record(value, "snapshot report");
  const fragments = record(evidence, "snapshot evidence");
  const verified = new Map<string, EvidenceFragment>();
  const fragment = (key: string): EvidenceFragment => {
    const known = verified.get(key);
    if (known) return known;
    if (!Object.hasOwn(fragments, key)) throw new Exit(`Missing snapshot evidence: ${key}`);
    const parsed = parseFragment(fragments[key]);
    if (fingerprint(parsed) !== key) throw new Exit(`Invalid snapshot evidence: ${key}`);
    verified.set(key, parsed);
    return parsed;
  };
  const resolve = (id: unknown, path: unknown): string => {
    const key = textValue(id);
    const { path: saved, source } = fragment(key);
    if (saved !== path) throw new Exit(`Invalid snapshot evidence: ${key}`);
    return source;
  };
  const contexts = Object.fromEntries(
    Object.entries(record(report.contexts, "snapshot contexts")).map(([id, value]) => {
      const { sourceId, related, ...context } = record(value, "context");
      if (!Array.isArray(related)) throw new Exit("Invalid related context");
      return [
        id,
        {
          ...context,
          source: resolve(sourceId, context.path),
          related: related.map((value) => {
            const { evidenceId, ...entry } = record(value, "related context");
            return { ...entry, source: resolve(evidenceId, entry.path) };
          }),
        },
      ];
    }),
  );
  return { ...report, contexts };
}
