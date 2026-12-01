import type { ReferenceOptions } from "../../analysis/contracts";
import type { SourceTarget } from "../../domain/source-target";
import { QUOTES_BYTES, serialisedBytes } from "./class-source";
import { classSource, type IndexedClass, type ReferenceIndex } from "./reference-index";
import type { DeclarationSymbols, MethodSymbols } from "./symbols";

const SELECTED_SOURCE_BYTES = 65_000;
const UNRESOLVED_BYTES = 8_000;
const TARGET_RANK = 0;
const DIRECT_RANK = 1;
const HELPER_RANK = 2;

type Candidate = { owner: IndexedClass; method?: MethodSymbols };
type AcceptedClass = { methods: Map<string, MethodSymbols>; declarations: Set<DeclarationSymbols> };

const NO_BINDINGS: ReadonlySet<string> = new Set();

export class ReferenceEvidence {
  private selected = new Map<IndexedClass, Map<string, MethodSymbols>>();
  private data = new Map<string, string>();
  private unresolved = new Map<string, Set<string>>();
  private usedBindings = new Map<IndexedClass, Set<string>>();
  private direct = new Set<MethodSymbols>();

  constructor(
    private readonly index: ReferenceIndex,
    private readonly owner: IndexedClass,
    private readonly target: SourceTarget,
    private readonly options: ReferenceOptions,
  ) {}

  build(isMethod: boolean) {
    const source = isMethod ? this.renderOwner() : this.target.source;
    const related = this.relatedSource(source, isMethod);
    return { source, related, unresolved: this.unresolvedEvidence(related) };
  }

  includeMethod(owner: IndexedClass, method: MethodSymbols, direct: boolean): boolean {
    if (direct) this.direct.add(method);
    this.includeClass(owner);
    const selected = this.selected.get(owner);
    if (!selected || selected.has(method.name)) return false;
    selected.set(method.name, method);
    return true;
  }

  includeBinding(owner: IndexedClass, name: string): void {
    const used = this.usedBindings.get(owner) ?? new Set<string>();
    used.add(name);
    this.usedBindings.set(owner, used);
  }

  addData(path: string, source: string, merge = false): void {
    if (!merge) {
      this.data.set(path, source);
      return;
    }
    const lines = [...(this.data.get(path)?.split("\n") ?? []), ...source.split("\n")];
    this.data.set(path, [...new Set(lines)].join("\n"));
  }

  includeClass(owner: IndexedClass): void {
    if (this.selected.has(owner)) return;
    this.selected.set(owner, new Map());
  }

  recordUnresolved(path: string, note: string): void {
    const expressions = this.unresolved.get(path);
    if (expressions) expressions.add(note);
    else this.unresolved.set(path, new Set([note]));
  }

  private relatedSource(source: string, isMethod: boolean): Map<string, string> {
    const related = new Map<string, string>();
    const accepted = new Map<IndexedClass, AcceptedClass>();
    const declared = new Map<IndexedClass, Set<DeclarationSymbols>>();
    let remaining = Math.max(0, (this.options.sourceBytes ?? SELECTED_SOURCE_BYTES) - Buffer.byteLength(source));
    for (const { owner, method } of this.candidates(isMethod)) {
      const rendering = classSource(this.index, owner);
      const previous = accepted.get(owner);
      const declarations = declared.get(owner) ?? rendering.declarations(this.bindings(owner), []);
      declared.set(owner, declarations);
      const addition = method && rendering.addition(declarations, method);
      const bytes = (previous ? 0 : rendering.declaredBytes(declarations) - QUOTES_BYTES) + (addition?.bytes ?? 0);
      if (bytes > remaining) {
        this.recordUnresolved(
          this.target.path,
          `Omitted by context allowance: ${owner.file.path}:${method?.name ?? owner.symbols.owner}`,
        );
        continue;
      }
      remaining -= bytes;
      const entry = previous ?? { methods: new Map(), declarations };
      if (method) entry.methods.set(method.name, method);
      for (const declaration of addition?.declarations ?? []) entry.declarations.add(declaration);
      accepted.set(owner, entry);
    }
    for (const [owner, { methods, declarations }] of accepted)
      related.set(
        owner.file.path,
        [related.get(owner.file.path), classSource(this.index, owner).render(methods, declarations)]
          .filter(Boolean)
          .join("\n\n"),
      );
    for (const [path, text] of this.data) {
      const bytes = serialisedBytes(text);
      if (bytes > remaining) {
        this.recordUnresolved(this.target.path, `Omitted by context allowance: ${path}`);
        continue;
      }
      related.set(path, text);
      remaining -= bytes;
    }
    return related;
  }

  private candidates(isMethod: boolean): Candidate[] {
    const direct: Candidate[] = [];
    const others: Candidate[] = [];
    for (const [owner, methods] of this.selected) {
      if (
        owner === this.owner ||
        (!isMethod && owner.file === this.owner.file && owner.symbols.owner.startsWith(`${this.owner.symbols.owner}.`))
      )
        continue;
      if (!methods.size) others.push({ owner });
      for (const method of methods.values()) (this.direct.has(method) ? direct : others).push({ owner, method });
    }
    return [...direct, ...others];
  }

  private bindings(owner: IndexedClass): ReadonlySet<string> {
    return this.usedBindings.get(owner) ?? NO_BINDINGS;
  }

  private unresolvedEvidence(related: Map<string, string>) {
    let remaining = UNRESOLVED_BYTES;
    let omitted = 0;
    const result: { path: string; expressions: string[] }[] = [];
    const entries = [...this.unresolved].sort(
      ([a], [b]) => Number(b === this.target.path) - Number(a === this.target.path) || a.localeCompare(b),
    );
    for (const [path, expressions] of entries) {
      if (path !== this.target.path && !related.has(path)) continue;
      const selected: string[] = [];
      for (const expression of [...expressions].sort()) {
        const bytes = serialisedBytes(expression);
        if (bytes > remaining) {
          omitted++;
          continue;
        }
        selected.push(expression);
        remaining -= bytes;
      }
      if (selected.length) result.push({ path, expressions: selected });
    }
    if (omitted)
      result.push({
        path: this.target.path,
        expressions: [
          `${omitted} additional unresolved expressions omitted from this diagnostic list; this is not an exhaustive dependency proof.`,
        ],
      });
    return result;
  }

  private renderOwner(): string {
    const selected = [...(this.selected.get(this.owner)?.values() ?? [])];
    const rank = (method: MethodSymbols) =>
      method.name === this.target.name ? TARGET_RANK : this.direct.has(method) ? DIRECT_RANK : HELPER_RANK;
    const rendering = classSource(this.index, this.owner);
    const accepted = new Map<string, MethodSymbols>();
    let remaining =
      (this.options.sourceBytes ?? SELECTED_SOURCE_BYTES) -
      rendering.declaredBytes(rendering.declarations(this.bindings(this.owner), selected));
    for (const method of selected.sort((a, b) => rank(a) - rank(b))) {
      const bytes = rendering.latestMethodBytes(method.name);
      if (accepted.size && bytes > remaining) {
        this.recordUnresolved(
          this.target.path,
          `Omitted by context allowance: ${this.owner.file.path}:${this.owner.symbols.owner}.${method.name}`,
        );
        continue;
      }
      remaining -= bytes;
      accepted.set(method.name, method);
    }
    return rendering.render(accepted, rendering.declarations(this.bindings(this.owner), accepted.values()));
  }
}
