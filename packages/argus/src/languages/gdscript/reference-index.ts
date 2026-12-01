import type { Project, SourceFile, SourceTarget } from "../../domain/source-target";
import { ClassSource } from "./class-source";
import { ResolutionTraces } from "./resolution-trace";
import type { ScriptRuntime } from "./runtime";
import type { ClassSymbols, MethodSymbols, SourceBinding } from "./symbols";

export type IndexedClass = {
  file: SourceFile;
  symbols: ClassSymbols;
  target: SourceTarget;
  methods: ReadonlyMap<string, readonly SourceTarget[]>;
};
type FileTargets = { classes: Map<string, SourceTarget>; methods: Map<string, Map<string, SourceTarget[]>> };
type ClassMembers = { bindings: Map<string, SourceBinding>; methods: Map<string, MethodSymbols> };
export type ReferenceIndex = {
  runtime: ScriptRuntime;
  project: Project;
  classes: IndexedClass[];
  globals: Map<string, IndexedClass[]>;
  owners: Map<string, IndexedClass[]>;
  scripts: Map<string, IndexedClass>;
  members: Map<IndexedClass, ClassMembers>;
  sources: Map<IndexedClass, ClassSource>;
  traces: ResolutionTraces;
};
export type Environment = { owner: IndexedClass; method?: MethodSymbols };
export type Lookup = { visited: Set<string>; origin: string; contract?: boolean };
export type ResolvedValue =
  | { kind: "class"; owner: IndexedClass }
  | { kind: "method"; owner: IndexedClass; method: MethodSymbols }
  | { kind: "constructor"; owner: IndexedClass }
  | { kind: "scene"; reference: string }
  | { kind: "data" };
export type Member = { owner: IndexedClass; binding?: SourceBinding; method?: MethodSymbols };

export function referenceIndex(
  project: Project,
  symbolsFor: (file: SourceFile) => readonly ClassSymbols[],
  runtime: ScriptRuntime,
): ReferenceIndex {
  const index: ReferenceIndex = {
    project,
    runtime,
    classes: [],
    globals: new Map(),
    owners: new Map(),
    scripts: new Map(),
    members: new Map(),
    sources: new Map(),
    traces: new ResolutionTraces(),
  };
  for (const file of project.files.values()) {
    const classes = symbolsFor(file);
    if (!classes.length) continue;
    const targets = fileTargets(file);
    for (const symbols of classes) {
      const target = targets.classes.get(symbols.owner);
      if (!target) continue;
      const entry = { file, symbols, target, methods: targets.methods.get(symbols.owner) ?? new Map() };
      index.classes.push(entry);
      if (symbols.globalName)
        index.globals.set(symbols.globalName, [...(index.globals.get(symbols.globalName) ?? []), entry]);
      const key = ownerKey(file.path, symbols.owner);
      index.owners.set(key, [...(index.owners.get(key) ?? []), entry]);
      if (!index.scripts.has(file.path)) index.scripts.set(file.path, entry);
      index.members.set(entry, { bindings: firstByName(symbols.bindings), methods: firstByName(symbols.methods) });
    }
  }
  return index;
}

export function classesNamed(index: ReferenceIndex, path: string, owner: string): readonly IndexedClass[] {
  return index.owners.get(ownerKey(path, owner)) ?? [];
}

export function scriptClass(index: ReferenceIndex, path: string | undefined): IndexedClass | undefined {
  return path === undefined ? undefined : index.scripts.get(path);
}

export function classSource(index: ReferenceIndex, owner: IndexedClass): ClassSource {
  const known = index.sources.get(owner);
  if (known) return known;
  const source = new ClassSource(owner);
  index.sources.set(owner, source);
  return source;
}

export function ownMember(index: ReferenceIndex, owner: IndexedClass, name: string): Member | undefined {
  const members = index.members.get(owner);
  const binding = members?.bindings.get(name);
  if (binding) return { owner, binding };
  const method = members?.methods.get(name);
  return method ? { owner, method } : undefined;
}

function fileTargets(file: SourceFile): FileTargets {
  const classes = new Map<string, SourceTarget>();
  const methods = new Map<string, Map<string, SourceTarget[]>>();
  for (const target of file.targets) {
    if (target.group === "classes" && !classes.has(target.owner)) classes.set(target.owner, target);
    if (target.group !== "methods") continue;
    const owned = methods.get(target.owner) ?? new Map<string, SourceTarget[]>();
    owned.set(target.name, [...(owned.get(target.name) ?? []), target]);
    methods.set(target.owner, owned);
  }
  return { classes, methods };
}

function ownerKey(path: string, owner: string): string {
  return JSON.stringify([path, owner]);
}

function firstByName<T extends { name: string }>(entries: readonly T[]): Map<string, T> {
  const result = new Map<string, T>();
  for (const entry of entries) if (!result.has(entry.name)) result.set(entry.name, entry);
  return result;
}
