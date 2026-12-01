import type {
  EvidenceSource,
  LiteralEvidence,
  LiteralUsage,
  ReferenceOptions,
  ReferenceProvider,
  ReferenceSelection,
} from "../../analysis/contracts";
import type { Project, SourceFile, SourceTarget } from "../../domain/source-target";
import { attribute, type ResourceSection, resourceSections } from "./parser";
import { resourceEvidence, sceneWiring } from "./records";

const SELECTED_SOURCE_BYTES = 65_000;
const RESOURCE_PREFIX = "res://";
const SCENE_EXTENSION = ".tscn";
const LOCAL_SCOPE =
  "Godot resource contract review: the complete resource only. Files it names through res:// paths are deliberately omitted at this context depth, so their absence is an extraction limit, not evidence about their contents.";
const SCOPE =
  "Godot resource references: the complete resource plus each res:// file it names, attached whole while it fits the context allowance. A scene that does not fit is narrowed to its wiring (ext_resource, node and connection records); anything still too large, and anything outside the reviewed project, is listed as omitted. Scripts and resources loaded at runtime from computed paths are not resolved.";

function serialisedBytes(source: string): number {
  return Buffer.byteLength(JSON.stringify(source));
}

export class GodotResourceContext implements ReferenceProvider {
  private literals?: ReadonlyMap<string, readonly LiteralUsage[]>;

  constructor(
    private readonly project: Project,
    private readonly adapterId: string,
  ) {}

  select(target: SourceTarget, options: ReferenceOptions): ReferenceSelection {
    const related = new Map<string, string>();
    const notes: string[] = [];
    if (options.depth === 0) return { source: target.source, related, scope: LOCAL_SCOPE };
    let remaining = Math.max(0, (options.sourceBytes ?? SELECTED_SOURCE_BYTES) - serialisedBytes(target.source));
    for (const reference of target.references) {
      if (!reference.startsWith(RESOURCE_PREFIX)) continue;
      const file = this.project.files.get(reference.slice(RESOURCE_PREFIX.length));
      if (!file) {
        notes.push(`Not in the reviewed project: ${reference}`);
        continue;
      }
      if (file.path === target.path || related.has(file.path)) continue;
      const source = this.referencedSource(file, remaining);
      if (source === undefined) {
        notes.push(`Omitted by context allowance: ${file.path}`);
        continue;
      }
      if (source !== file.source) notes.push(`Narrowed to scene wiring by context allowance: ${file.path}`);
      related.set(file.path, source);
      remaining -= serialisedBytes(source);
    }
    return {
      source: target.source,
      related,
      unresolved: notes.length ? [{ path: target.path, expressions: notes }] : undefined,
      scope: SCOPE,
    };
  }

  usages(): readonly SourceTarget[] {
    return [];
  }

  literalUsages(literal: string): readonly LiteralUsage[] {
    this.literals ??= this.literalIndex();
    return this.literals.get(literal) ?? [];
  }

  private referencedSource(file: SourceFile, remaining: number): string | undefined {
    if (serialisedBytes(file.source) <= remaining) return file.source;
    if (file.adapterId !== this.adapterId || !file.path.endsWith(SCENE_EXTENSION)) return undefined;
    const wiring = `Scene wiring only; sub-resource definitions and node properties outside the wiring records are omitted:\n${sceneWiring(file)}`;
    return serialisedBytes(wiring) <= remaining ? wiring : undefined;
  }

  private literalIndex(): ReadonlyMap<string, readonly LiteralUsage[]> {
    const index = new Map<string, LiteralUsage[]>();
    for (const target of this.project.targets) {
      if (target.group !== "resources") continue;
      const file = this.project.files.get(target.path);
      if (file?.adapterId !== this.adapterId) continue;
      for (const literal of new Set(resourceSections(file).flatMap((section) => section.strings))) {
        const usage = this.literalUsage(target, file, literal);
        const usages = index.get(literal);
        if (usages) usages.push(usage);
        else index.set(literal, [usage]);
      }
    }
    return index;
  }

  private literalUsage(target: SourceTarget, file: SourceFile, literal: string): LiteralUsage {
    let evidence: LiteralEvidence | undefined;
    return {
      target,
      evidence: () => {
        evidence ??= this.literalEvidence(file, literal);
        return evidence;
      },
    };
  }

  private literalEvidence(file: SourceFile, literal: string): LiteralEvidence {
    const sections = resourceEvidence(file, literal);
    return {
      source: sections.map((section) => `${section.header}\n${section.body}`).join("\n\n"),
      strings: new Set(sections.flatMap((section) => section.strings)),
      related: this.scriptDeclarations(sections),
    };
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
