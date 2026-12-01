import type { SourceFile } from "../../domain/source-target";
import { attribute, type ResourceSection, resourceSections } from "./parser";

const recordIndexes = new WeakMap<SourceFile, ReadonlyMap<string, ResourceSection>>();

export function sceneWiring(file: SourceFile): string {
  return resourceSections(file)
    .filter((entry) => ["gd_scene", "ext_resource", "node", "connection"].includes(entry.kind))
    .map((entry) => [entry.header, entry.body].filter(Boolean).join("\n"))
    .join("\n\n");
}

export function resourceEvidence(file: SourceFile, literal: string): readonly ResourceSection[] {
  const records = resourceSections(file);
  const selected = new Set(records.filter((entry) => entry.strings.includes(literal)));
  const ids = new Set(
    [...selected].flatMap((entry) => {
      const id = attribute(entry, "id");
      return id ? [id] : [];
    }),
  );
  for (const entry of records) {
    if (entry.kind === "sub_resource" && entry.references.some((ref) => ref.kind === "sub_resource" && ids.has(ref.id)))
      selected.add(entry);
  }
  const index = recordIndex(file);
  for (const entry of selected) {
    for (const reference of entry.references) {
      const dependency = index.get(recordKey(reference.kind, reference.id));
      if (dependency) selected.add(dependency);
    }
  }
  return records.filter((entry) => selected.has(entry));
}

function recordIndex(file: SourceFile): ReadonlyMap<string, ResourceSection> {
  const cached = recordIndexes.get(file);
  if (cached) return cached;
  const index = new Map<string, ResourceSection>();
  for (const record of resourceSections(file)) {
    const id = attribute(record, "id");
    const key = id === undefined ? undefined : recordKey(record.kind, id);
    if (key !== undefined && !index.has(key)) index.set(key, record);
  }
  recordIndexes.set(file, index);
  return index;
}

function recordKey(kind: string, id: string): string {
  return JSON.stringify([kind, id]);
}
