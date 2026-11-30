import type {
  EvidenceSource,
  LiteralUsage,
  ReferenceOptions,
  ReferenceProvider,
  ReferenceSelection,
} from "../../analysis/contracts";
import type { Project, SourceTarget } from "../../domain/source-target";
import { attribute, type ResourceSection, resourceSections } from "./parser";
import { resourceEvidence } from "./records";

const SELECTED_SOURCE_BYTES = 65_000;
const RESOURCE_PREFIX = "res://";

function serialisedBytes(source: string): number {
  return Buffer.byteLength(JSON.stringify(source));
}

export class GodotResourceContext implements ReferenceProvider {
  private literals?: ReadonlyMap<string, readonly SourceTarget[]>;

  constructor(
    private readonly project: Project,
    private readonly adapterId: string,
  ) {}

  select(target: SourceTarget, options: ReferenceOptions): ReferenceSelection {
    const related = new Map<string, string>();
    const notes: string[] = [];
    if (options.depth === 0) return { source: target.source, related };
    let remaining = Math.max(0, (options.sourceBytes ?? SELECTED_SOURCE_BYTES) - serialisedBytes(target.source));
    for (const reference of target.references) {
      if (!reference.startsWith(RESOURCE_PREFIX)) continue;
      const file = this.project.files.get(reference.slice(RESOURCE_PREFIX.length));
      if (!file) {
        notes.push(`Not in the reviewed project: ${reference}`);
        continue;
      }
      if (file.path === target.path || related.has(file.path)) continue;
      const bytes = serialisedBytes(file.source);
      if (bytes > remaining) {
        notes.push(`Omitted by context allowance: ${file.path}`);
        continue;
      }
      related.set(file.path, file.source);
      remaining -= bytes;
    }
    return {
      source: target.source,
      related,
      unresolved: notes.length ? [{ path: target.path, expressions: notes }] : undefined,
    };
  }

  usages(): readonly SourceTarget[] {
    return [];
  }

  literalUsages(literal: string): readonly LiteralUsage[] {
    return (this.literalTargets().get(literal) ?? []).map((target) => this.literalEvidence(target, literal));
  }

  private literalTargets(): ReadonlyMap<string, readonly SourceTarget[]> {
    if (this.literals) return this.literals;
    const literals = new Map<string, SourceTarget[]>();
    for (const target of this.project.targets) {
      if (this.project.files.get(target.path)?.adapterId !== this.adapterId) continue;
      for (const literal of new Set(this.sections(target).flatMap((section) => section.strings))) {
        const targets = literals.get(literal) ?? [];
        targets.push(target);
        literals.set(literal, targets);
      }
    }
    this.literals = literals;
    return literals;
  }

  private literalEvidence(target: SourceTarget, literal: string): LiteralUsage {
    const file = this.project.files.get(target.path);
    const sections = file ? resourceEvidence(file, literal) : [];
    const source = sections.map((section) => `${section.header}\n${section.body}`).join("\n\n");
    return {
      target,
      source,
      containsLiteral: (value) => sections.some((section) => section.strings.includes(value)),
      related: this.scriptDeclarations(sections),
    };
  }

  private sections(target: SourceTarget): readonly ResourceSection[] {
    const file = this.project.files.get(target.path);
    return file ? resourceSections(file) : [];
  }

  private scriptDeclarations(sections: readonly ResourceSection[]): EvidenceSource[] {
    return sections
      .filter((section) => section.kind === "ext_resource" && attribute(section, "type") === "Script")
      .flatMap((section) => {
        const reference = attribute(section, "path");
        if (!reference?.startsWith(RESOURCE_PREFIX)) return [];
        const path = reference.slice(RESOURCE_PREFIX.length);
        const schema = this.project.analysis.context(this.project, path).declarations?.(path);
        return schema ? [{ path, source: schema }] : [];
      });
  }
}
