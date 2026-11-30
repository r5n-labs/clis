import type { EvidenceSink, ReviewContextContributor } from "../../analysis/contracts";
import type { Project, SourceTarget } from "../../domain/source-target";

const MAX_USAGE_EXAMPLES = 3;

type TranslationIndex = {
  targets: number;
  parallel: ReadonlyMap<string, readonly SourceTarget[]>;
  catalogues: ReadonlyMap<string, ReadonlyMap<string, readonly SourceTarget[]>>;
  positions: ReadonlyMap<SourceTarget, number>;
};

export class TranslationEvidence implements ReviewContextContributor {
  private readonly indexes = new WeakMap<Project, TranslationIndex>();

  supports(target: SourceTarget): boolean {
    return target.group === "translations";
  }

  contribute(project: Project, target: SourceTarget, evidence: EvidenceSink): void {
    const identity = target.translation;
    if (!identity) return;
    const index = this.index(project);
    for (const candidate of index.parallel.get(identityKey(identity)) ?? []) {
      if (candidate.path !== target.path)
        evidence.add(
          candidate.path,
          `Parallel catalogue entry; the locale is described by its header, not assumed to be the source language:\n${candidate.source}`,
        );
    }
    const usages = project.analysis.literalUsages(project, identity.id);
    const catalogue = index.catalogues.get(target.path);
    let included = 0;
    for (const usage of usages) {
      if (included === MAX_USAGE_EXAMPLES) break;
      const { source, strings, related } = usage.evidence();
      if (
        !evidence.add(
          usage.target.path,
          `Literal translation-key usage (not proof of runtime localisation; selected resource records only):\n${source}`,
        )
      )
        continue;
      included++;
      for (const entry of related) evidence.add(entry.path, entry.source);
      for (const entry of sharedText(catalogue, strings, target, index.positions))
        evidence.add(entry.path, `Other text used by the same method/resource:\n${entry.source}`);
    }
    evidence.note(
      `Translation usage: ${included} of ${usages.length} literal-key sites supplied. Computed keys and runtime-selected contexts are not resolved; do not infer UI meaning from the identifier alone.`,
    );
  }

  private index(project: Project): TranslationIndex {
    const cached = this.indexes.get(project);
    if (cached?.targets === project.targets.length) return cached;
    const parallel = new Map<string, SourceTarget[]>();
    const catalogues = new Map<string, Map<string, SourceTarget[]>>();
    const positions = new Map<SourceTarget, number>();
    for (const [position, target] of project.targets.entries()) {
      if (target.group !== "translations" || !target.translation) continue;
      positions.set(target, position);
      append(parallel, identityKey(target.translation), target);
      const catalogue = catalogues.get(target.path) ?? new Map<string, SourceTarget[]>();
      append(catalogue, target.translation.id, target);
      catalogues.set(target.path, catalogue);
    }
    const index = { targets: project.targets.length, parallel, catalogues, positions };
    this.indexes.set(project, index);
    return index;
  }
}

function sharedText(
  catalogue: ReadonlyMap<string, readonly SourceTarget[]> | undefined,
  strings: ReadonlySet<string>,
  target: SourceTarget,
  positions: ReadonlyMap<SourceTarget, number>,
): SourceTarget[] {
  if (!catalogue) return [];
  const entries: SourceTarget[] = [];
  for (const literal of strings)
    for (const entry of catalogue.get(literal) ?? []) if (entry.id !== target.id) entries.push(entry);
  return entries.sort((a, b) => (positions.get(a) ?? 0) - (positions.get(b) ?? 0));
}

function identityKey(identity: NonNullable<SourceTarget["translation"]>): string {
  return JSON.stringify([identity.id, identity.context]);
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}
