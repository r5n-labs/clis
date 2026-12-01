import type { ReferenceOptions, ReferenceSelection as Selection } from "../../analysis/contracts";
import type { SourceTarget } from "../../domain/source-target";
import { jsonBytes, type ModuleRecord, type Note, type ReferenceGraph, type UnitRecord } from "./reference-graph";
import { renderedCoverage, renderOrder } from "./render-order";
import type { SymbolResolver } from "./SymbolResolver";
import type { Scope, Unit } from "./symbols";

const DEFAULT_SOURCE_BYTES = 65_000;
const DIAGNOSTIC_BYTES = 8_000;
const DEFAULT_DEPTH = 1;

export class ReferenceSelection {
  private readonly selected: UnitRecord[] = [];
  private readonly pending: UnitRecord[] = [];
  private readonly diagnostics = new Map<string, Note[]>();
  private readonly selection: number;
  private readonly limit: number;

  constructor(
    private readonly graph: ReferenceGraph,
    private readonly resolver: SymbolResolver,
    private readonly module: ModuleRecord,
    private readonly target: SourceTarget,
    private readonly options: ReferenceOptions,
  ) {
    this.selection = graph.nextSelection();
    this.limit = options.depth ?? DEFAULT_DEPTH;
  }

  build(): Selection {
    const prefix = `${this.target.group}:`;
    const root = this.target.id.startsWith(prefix)
      ? this.module.targets.get(this.target.id.slice(prefix.length))
      : undefined;
    if (root) {
      this.add(root, 0, true);
      const owner = root.unit.scope.owner;
      if (owner?.kind === "class") {
        this.add(this.graph.record(owner), 0, false);
        this.contracts(root, owner);
      }
      if (this.options.fixtures) this.fixtures(root.unit.scope);
    } else {
      for (const record of this.module.units) this.add(record, 0, true);
      if (this.module.execution) this.add(this.module.execution, 0, true);
    }
    for (let cursor = 0; cursor < this.pending.length; cursor++) {
      const record = this.pending[cursor];
      if (record) this.follow(record);
    }
    return this.render(root);
  }

  private add(record: UnitRecord, depth: number, full = record.unit.kind !== "class", contract = false): void {
    if (!contract && depth > this.limit) {
      this.note(this.target.path, this.graph.outside(record));
      return;
    }
    const known = record.selection === this.selection;
    if (known && (record.full || !full) && record.depth <= depth) return;
    if (!known) {
      record.selection = this.selection;
      record.depth = depth;
      record.full = full;
      this.selected.push(record);
    } else {
      record.depth = Math.min(record.depth, depth);
      record.full ||= full;
    }
    if (full) this.pending.push(record);
  }

  private follow(record: UnitRecord): void {
    const { module, depth } = record;
    for (const step of this.graph.steps(record)) {
      if (step.kind === "note") this.note(module.path, step);
      else this.add(step, module === step.module ? depth : depth + 1);
    }
  }

  private contracts(method: UnitRecord, owner: Unit): void {
    for (const base of owner.bases) {
      const include = (unit: Unit) => this.add(this.graph.record(unit), 0, unit.kind !== "class", true);
      const resolved = this.resolver.resolve(base, owner.scope, include);
      if (resolved) this.resolver.member(resolved, method.unit.name.replace(/^(get|set) /, ""), include);
      else this.note(this.target.path, this.graph.inheritedContract(method, owner));
    }
  }

  private fixtures(scope: Scope): void {
    if (!this.module.fixtures.length) return;
    const ancestors = new Set<Scope>();
    let current: Scope | undefined = scope;
    while (current) {
      ancestors.add(current);
      current = current.parent;
    }
    for (const record of this.module.fixtures) if (ancestors.has(record.unit.scope)) this.add(record, 0, true);
  }

  private render(root?: UnitRecord): Selection {
    const primary = [this.target.documentation, this.target.leadingComments ?? this.target.comments, this.target.source]
      .filter(Boolean)
      .join("\n\n");
    let remaining = Math.max(0, (this.options.sourceBytes ?? DEFAULT_SOURCE_BYTES) - jsonBytes(primary));
    const local: string[] = [];
    const related = new Map<string, string[]>();
    const coverage = renderedCoverage();
    const start = root?.unit.start ?? 0;
    const end = root?.unit.end ?? this.module.end;
    for (const group of renderOrder(this.selected)) {
      const path = group[0]?.module.path ?? this.target.path;
      const rendered = coverage(path);
      for (const record of group) {
        const { unit, full } = record;
        if (
          record === root ||
          record === this.module.execution ||
          (record.module === this.module && unit.start >= start && unit.end <= end) ||
          rendered.covers(unit)
        )
          continue;
        const bytes = this.graph.bytes(record, full);
        if (bytes > remaining) {
          this.note(this.target.path, this.graph.omitted(record));
          continue;
        }
        remaining -= bytes;
        if (full) rendered.add(unit);
        const source = this.graph.source(record, full);
        if (record.module === this.module) {
          local.push(source);
          continue;
        }
        const sources = related.get(path);
        if (sources) sources.push(source);
        else related.set(path, [source]);
      }
    }
    return {
      source: [primary, ...local].join("\n\n"),
      related: new Map([...related].map(([path, sources]) => [path, sources.filter(Boolean).join("\n\n")])),
      unresolved: this.unresolved(),
      scope:
        "TypeScript static references: complete target, selected declarations, local helpers and inherited contracts. Relative imports and re-exports resolve only among included files. Package exports, tsconfig aliases, inferred generic/union types, dynamic dispatch and framework runtime behaviour are not resolved. Test fixtures are evidence, not proof of lifecycle ordering. Other implementations may be omitted by reference depth or byte allowance.",
    };
  }

  private note(path: string, note: Note): void {
    if (note.selection === this.selection) return;
    note.selection = this.selection;
    const notes = this.diagnostics.get(path);
    if (notes) notes.push(note);
    else this.diagnostics.set(path, [note]);
  }

  private unresolved(): Selection["unresolved"] {
    let remaining = DIAGNOSTIC_BYTES;
    let omitted = 0;
    const entries: { path: string; expressions: string[] }[] = [];
    for (const [path, notes] of this.diagnostics) {
      const expressions: string[] = [];
      for (const note of notes) {
        if (note.bytes > remaining) {
          omitted++;
          continue;
        }
        remaining -= note.bytes;
        expressions.push(note.message);
      }
      if (expressions.length) entries.push({ path, expressions });
    }
    if (omitted)
      entries.push({
        path: this.target.path,
        expressions: [`${omitted} further unresolved expressions omitted from this diagnostic list.`],
      });
    return entries;
  }
}
