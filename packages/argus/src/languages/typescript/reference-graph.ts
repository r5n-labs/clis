import type { ModuleIndex } from "./ModuleIndex";
import type { SymbolResolver } from "./SymbolResolver";
import type { ModuleSymbols, Unit } from "./symbols";

const UNSELECTED = 0;

export type Note = { readonly kind: "note"; readonly message: string; readonly bytes: number; selection: number };
export type UnitRecord = {
  readonly kind: "unit";
  readonly unit: Unit;
  readonly module: ModuleRecord;
  selection: number;
  depth: number;
  full: boolean;
  steps?: readonly (UnitRecord | Note)[];
  outside?: Note;
  omitted?: Note;
  sourceBytes?: number;
  contractBytes?: number;
};
export type ModuleRecord = {
  readonly path: string;
  readonly rank: number;
  readonly units: UnitRecord[];
  readonly targets: Map<string, UnitRecord>;
  readonly fixtures: UnitRecord[];
  readonly declarations: Map<Unit["scope"], Unit[]>;
  readonly unresolved: Map<string, Note>;
  readonly notes: Map<string, Note>;
  execution?: UnitRecord;
  end: number;
};

export class ReferenceGraph {
  private readonly modules = new Map<ModuleSymbols, ModuleRecord>();
  private readonly records = new Map<Unit, UnitRecord>();
  private ranks?: ReadonlyMap<string, number>;
  private selections = UNSELECTED;

  constructor(
    private readonly index: ModuleIndex,
    private readonly resolver: SymbolResolver,
  ) {}

  module(symbols: ModuleSymbols): ModuleRecord {
    const known = this.modules.get(symbols);
    if (known) return known;
    const module: ModuleRecord = {
      path: symbols.path,
      rank: this.rank(symbols.path),
      units: [],
      targets: new Map(),
      fixtures: [],
      declarations: new Map(),
      unresolved: new Map(),
      notes: new Map(),
      end: 0,
    };
    this.modules.set(symbols, module);
    for (const unit of symbols.units) {
      const record = this.create(unit, module);
      module.units.push(record);
      module.end = Math.max(module.end, unit.end);
      if (unit.target && !module.targets.has(unit.id)) module.targets.set(unit.id, record);
      if (unit.role === "fixture") module.fixtures.push(record);
      if (unit.kind !== "declaration") continue;
      const entries = module.declarations.get(unit.scope);
      if (entries) entries.push(unit);
      else module.declarations.set(unit.scope, [unit]);
    }
    if (symbols.execution) module.execution = this.create(symbols.execution, module);
    return module;
  }

  record(unit: Unit): UnitRecord {
    const known = this.records.get(unit);
    if (known) return known;
    this.module(this.index.owner(unit));
    const record = this.records.get(unit);
    if (!record) throw new Error("TypeScript declaration has no owning module");
    return record;
  }

  nextSelection(): number {
    this.selections++;
    return this.selections;
  }

  steps(record: UnitRecord): readonly (UnitRecord | Note)[] {
    if (record.steps) return record.steps;
    const steps = new Set<UnitRecord | Note>();
    for (const use of record.unit.uses) {
      const { resolved, included } = this.resolver.resolveUse(use);
      for (const dependency of included) steps.add(this.record(dependency));
      if (use.unresolved !== undefined && !resolved) steps.add(unresolvedNote(record.module, use.unresolved));
    }
    record.steps = [...steps];
    return record.steps;
  }

  outside(record: UnitRecord): Note {
    record.outside ??= moduleNote(
      record.module,
      `Dependency outside selected reference depth: ${record.module.path}:${record.unit.name}`,
    );
    return record.outside;
  }

  omitted(record: UnitRecord): Note {
    record.omitted ??= moduleNote(
      record.module,
      `Omitted by context allowance: ${record.module.path}:${record.unit.name}`,
    );
    return record.omitted;
  }

  inheritedContract(method: UnitRecord, owner: Unit): Note {
    return moduleNote(method.module, `Unresolved inherited contract for ${owner.name}.${method.unit.name}`);
  }

  source(record: UnitRecord, full: boolean): string {
    const { unit, module } = record;
    const parts = full
      ? [unit.documentation, unit.source]
      : [
          unit.documentation,
          `Class declaration (method implementations selected separately):\n${unit.header}`,
          ...(unit.members ? (module.declarations.get(unit.members) ?? []) : []).map((entry) => entry.source),
        ];
    return parts.filter(Boolean).join("\n");
  }

  bytes(record: UnitRecord, full: boolean): number {
    if (full) {
      record.sourceBytes ??= jsonBytes(this.source(record, full));
      return record.sourceBytes;
    }
    record.contractBytes ??= jsonBytes(this.source(record, full));
    return record.contractBytes;
  }

  private create(unit: Unit, module: ModuleRecord): UnitRecord {
    const record: UnitRecord = { kind: "unit", unit, module, selection: UNSELECTED, depth: 0, full: false };
    this.records.set(unit, record);
    return record;
  }

  private rank(path: string): number {
    this.ranks ??= pathRanks([...this.index.modules.keys()]);
    return this.ranks.get(path) ?? 0;
  }
}

function pathRanks(paths: string[]): ReadonlyMap<string, number> {
  return new Map(paths.sort((a, b) => a.localeCompare(b)).map((path, rank) => [path, rank]));
}

export function jsonBytes(text: string): number {
  return Buffer.byteLength(JSON.stringify(text));
}

function unresolvedNote(module: ModuleRecord, text: string): Note {
  let note = module.unresolved.get(text);
  if (!note) {
    note = createNote(`Unresolved expression: ${text}`);
    module.unresolved.set(text, note);
  }
  return note;
}

function moduleNote(module: ModuleRecord, message: string): Note {
  let note = module.notes.get(message);
  if (!note) {
    note = createNote(message);
    module.notes.set(message, note);
  }
  return note;
}

function createNote(message: string): Note {
  return { kind: "note", message, bytes: jsonBytes(message), selection: UNSELECTED };
}
