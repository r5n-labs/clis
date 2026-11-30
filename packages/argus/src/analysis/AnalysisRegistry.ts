import { Exit } from "@r5n/cli-core";
import type { ContextMode } from "../domain/question";
import type { Project, SourceFile, SourceTarget } from "../domain/source-target";
import type {
  AnalysisServices,
  EvidenceSink,
  FrameworkIntegration,
  LiteralUsage,
  PreparedTarget,
  ReviewContextContributor,
  SourceAdapter,
  SourceCapabilities,
  TargetContextPolicy,
} from "./contracts";

type LiteralSource = (literal: string) => readonly LiteralUsage[];
type LiteralLookup = {
  targets: number;
  sources: readonly LiteralSource[];
  positions: ReadonlyMap<string, number>;
  results: Map<string, readonly LiteralUsage[]>;
};
type Registration = {
  adapters: readonly SourceAdapter[];
  fallback: SourceAdapter;
  frameworks: readonly FrameworkIntegration[];
  reviews: readonly ReviewContextContributor[];
  policies: readonly TargetContextPolicy[];
};

export class AnalysisRegistry implements AnalysisServices {
  private readonly adapters: readonly SourceAdapter[];
  private readonly fallback: SourceAdapter;
  private readonly frameworks: readonly FrameworkIntegration[];
  private readonly reviews: readonly ReviewContextContributor[];
  private readonly policies: readonly TargetContextPolicy[];
  private readonly contexts = new WeakMap<Project, Map<string, SourceCapabilities>>();
  private readonly literals = new WeakMap<Project, LiteralLookup>();

  constructor(registration: Registration) {
    this.adapters = [...registration.adapters];
    this.fallback = registration.fallback;
    this.frameworks = [...registration.frameworks];
    this.reviews = [...registration.reviews];
    this.policies = [...registration.policies];
    const ids = [...this.adapters, this.fallback].map((adapter) => adapter.id);
    if (new Set(ids).size !== ids.length) throw new Exit("Duplicate source adapter IDs");
    const frameworks = this.frameworks.map((framework) => framework.id);
    if (new Set(frameworks).size !== frameworks.length) throw new Exit("Duplicate framework integration IDs");
  }

  needsFile(path: string): boolean {
    return this.frameworks.some((framework) => framework.configurationFiles.includes(path));
  }

  async parse(path: string, source: string): Promise<SourceFile> {
    const candidates = this.adapters.filter((adapter) => adapter.supports(path));
    if (candidates.length > 1) throw new Exit(`Multiple source adapters claim ${path}`);
    const adapter = candidates[0] ?? this.fallback;
    const file = await adapter.parse(path, source);
    if (
      file.path !== path ||
      file.source !== source ||
      file.adapterId !== adapter.id ||
      file.language !== adapter.language ||
      file.targets.some((target) => target.path !== path)
    )
      throw new Exit(`Source adapter ${adapter.id} returned inconsistent file identity for ${path}`);
    return file;
  }

  async parseText(path: string, source: string): Promise<SourceFile> {
    return this.fallback.parse(path, source);
  }

  context(project: Project, path: string): SourceCapabilities {
    const id = project.files.get(path)?.adapterId;
    if (!id) return {};
    const adapter = [...this.adapters, this.fallback].find((entry) => entry.id === id);
    if (!adapter) throw new Exit(`No source adapter registered for ${id}`);
    let contexts = this.contexts.get(project);
    if (!contexts) {
      contexts = new Map();
      this.contexts.set(project, contexts);
    }
    const cached = contexts.get(id);
    if (cached) return cached;
    const context = adapter.createContext(project);
    contexts.set(id, context);
    return context;
  }

  literalUsages(project: Project, literal: string): readonly LiteralUsage[] {
    const lookup = this.literalLookup(project);
    const cached = lookup.results.get(literal);
    if (cached) return cached;
    const usages = lookup.sources
      .flatMap((source) => source(literal))
      .sort((a, b) => (lookup.positions.get(a.target.id) ?? 0) - (lookup.positions.get(b.target.id) ?? 0));
    lookup.results.set(literal, usages);
    return usages;
  }

  private literalLookup(project: Project): LiteralLookup {
    const cached = this.literals.get(project);
    if (cached?.targets === project.targets.length) return cached;
    const adapters = new Set<string>();
    const sources: LiteralSource[] = [];
    for (const file of project.files.values()) {
      if (adapters.has(file.adapterId)) continue;
      adapters.add(file.adapterId);
      const source = this.context(project, file.path).literalUsages;
      if (source) sources.push(source);
    }
    const lookup: LiteralLookup = {
      targets: project.targets.length,
      sources,
      positions: new Map(project.targets.map((target, index) => [target.id, index])),
      results: new Map(),
    };
    this.literals.set(project, lookup);
    return lookup;
  }

  prepareTarget(project: Project, target: SourceTarget, mode: ContextMode, budget: number): PreparedTarget {
    const policies = this.policies.filter((policy) => policy.supports(target, mode));
    if (policies.length > 1) throw new Exit(`Multiple context policies claim ${target.id} in ${mode} context`);
    const prepared = policies[0]?.prepare(project, target, budget) ?? { target, notes: [] };
    if (
      prepared.target.id !== target.id ||
      prepared.target.path !== target.path ||
      prepared.target.group !== target.group
    )
      throw new Exit(`Context policy changed target identity for ${target.id}`);
    return prepared;
  }

  contribute(project: Project, target: SourceTarget, evidence: EvidenceSink): void {
    for (const review of this.reviews) if (review.supports(target)) review.contribute(project, target, evidence);
  }

  frameworkEvidence(project: Project, target: SourceTarget, evidence: EvidenceSink): void {
    for (const framework of this.frameworks) framework.contribute(project, target, evidence);
  }
}
