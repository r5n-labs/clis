import { localBinding } from "./lexical-bindings";
import type { IndexedClass } from "./reference-index";
import type { DeclarationSymbols, MethodSymbols } from "./symbols";

const PART_SEPARATOR = "\n\n";
export const QUOTES_BYTES = 2;
const SEPARATOR_BYTES = serialisedBytes(PART_SEPARATOR) - QUOTES_BYTES;

export type MethodSelection = ReadonlyMap<string, MethodSymbols>;
export type ClassAddition = Readonly<{ bytes: number; declarations: ReadonlySet<DeclarationSymbols> }>;

export function serialisedBytes(source: string): number {
  return Buffer.byteLength(JSON.stringify(source));
}

export class ClassSource {
  private readonly bound = new Map<string, DeclarationSymbols[]>();
  private readonly unbound: DeclarationSymbols[] = [];
  private readonly declarationBytes = new Map<DeclarationSymbols, number>();
  private readonly uses = new Map<MethodSymbols, readonly string[]>();
  private readonly renderedBytes = new Map<string, number>();
  private readonly methodBytes = new Map<string, number>();
  private headerBytes?: number;

  constructor(readonly owner: IndexedClass) {
    for (const declaration of owner.symbols.declarations) {
      if (!declaration.binding) {
        this.unbound.push(declaration);
        continue;
      }
      const entries = this.bound.get(declaration.binding);
      if (entries) entries.push(declaration);
      else this.bound.set(declaration.binding, [declaration]);
    }
  }

  render(methods: MethodSelection, declarations: ReadonlySet<DeclarationSymbols>): string {
    const sources = [...methods.keys()].flatMap((name) => this.owner.methods.get(name) ?? []);
    sources.sort((a, b) => a.name.localeCompare(b.name) || a.line - b.line);
    return [
      ...this.header(),
      ...this.owner.symbols.declarations
        .filter((declaration) => declarations.has(declaration))
        .map((declaration) => declaration.source),
      ...sources.flatMap((method) => [method.comments, method.source]),
    ]
      .filter(Boolean)
      .join(PART_SEPARATOR);
  }

  declarations(bindings: ReadonlySet<string>, methods: Iterable<MethodSymbols>): Set<DeclarationSymbols> {
    const selected = new Set<DeclarationSymbols>();
    this.reach(this.unbound, selected);
    this.reachNames(bindings, selected);
    for (const method of methods) this.reachNames(this.methodUses(method), selected);
    return selected;
  }

  declaredBytes(declarations: Iterable<DeclarationSymbols>): number {
    this.headerBytes ??= partBytes(this.header()) - SEPARATOR_BYTES + QUOTES_BYTES;
    let bytes = this.headerBytes;
    for (const declaration of declarations) bytes += this.bytesOf(declaration);
    return bytes;
  }

  latestMethodBytes(name: string): number {
    let bytes = this.methodBytes.get(name);
    if (bytes === undefined) {
      const entry = this.owner.methods.get(name)?.at(-1);
      bytes = serialisedBytes(entry ? [entry.comments, entry.source].filter(Boolean).join(PART_SEPARATOR) : "");
      this.methodBytes.set(name, bytes);
    }
    return bytes;
  }

  addition(selected: ReadonlySet<DeclarationSymbols>, method: MethodSymbols): ClassAddition {
    const declarations = new Set<DeclarationSymbols>();
    this.reachNames(this.methodUses(method), declarations, selected);
    let bytes = this.methodPartBytes(method.name);
    for (const declaration of declarations) bytes += this.bytesOf(declaration);
    return { bytes, declarations };
  }

  private header(): string[] {
    return [
      `Owner: ${this.owner.symbols.owner} (selected methods and declarations; other methods omitted)`,
      ...(this.owner.target.documentation ? [this.owner.target.documentation] : []),
    ];
  }

  private methodUses(method: MethodSymbols): readonly string[] {
    let uses = this.uses.get(method);
    if (!uses) {
      const names = new Set<string>();
      for (const use of method.uses)
        if (this.bound.has(use.name) && !names.has(use.name) && !localBinding(use, method.bindings))
          names.add(use.name);
      uses = [...names];
      this.uses.set(method, uses);
    }
    return uses;
  }

  private reachNames(
    names: Iterable<string>,
    selected: Set<DeclarationSymbols>,
    known: ReadonlySet<DeclarationSymbols> = selected,
  ): void {
    for (const name of names) {
      const declarations = this.bound.get(name);
      if (declarations) this.reach(declarations, selected, known);
    }
  }

  private reach(
    declarations: readonly DeclarationSymbols[],
    selected: Set<DeclarationSymbols>,
    known: ReadonlySet<DeclarationSymbols> = selected,
  ): void {
    const pending = [...declarations];
    for (let declaration = pending.pop(); declaration; declaration = pending.pop()) {
      if (selected.has(declaration) || known.has(declaration)) continue;
      selected.add(declaration);
      for (const name of declaration.uses) pending.push(...(this.bound.get(name) ?? []));
    }
  }

  private bytesOf(declaration: DeclarationSymbols): number {
    let bytes = this.declarationBytes.get(declaration);
    if (bytes === undefined) {
      bytes = partBytes([declaration.source]);
      this.declarationBytes.set(declaration, bytes);
    }
    return bytes;
  }

  private methodPartBytes(name: string): number {
    let bytes = this.renderedBytes.get(name);
    if (bytes === undefined) {
      const methods = this.owner.methods.get(name) ?? [];
      bytes = partBytes(methods.flatMap((method) => [method.comments, method.source]));
      this.renderedBytes.set(name, bytes);
    }
    return bytes;
  }
}

function partBytes(parts: readonly string[]): number {
  let bytes = 0;
  for (const part of parts) if (part) bytes += serialisedBytes(part) - QUOTES_BYTES + SEPARATOR_BYTES;
  return bytes;
}
