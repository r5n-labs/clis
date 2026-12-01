import type { ReferenceOptions, ReferenceProvider, ReferenceSelection as Selection } from "../../analysis/contracts";
import type { SourceTarget } from "../../domain/source-target";
import { ModuleIndex } from "./ModuleIndex";
import { ReferenceSelection } from "./ReferenceSelection";
import { ReferenceGraph } from "./reference-graph";
import { SymbolResolver } from "./SymbolResolver";
import type { ModuleSymbols } from "./symbols";

export class TypeScriptReferences implements ReferenceProvider {
  private readonly index: ModuleIndex;
  private readonly resolver: SymbolResolver;
  private readonly graph: ReferenceGraph;
  private callers?: ReadonlyMap<string, readonly SourceTarget[]>;

  constructor(modules: ModuleSymbols[]) {
    this.index = new ModuleIndex(modules);
    this.resolver = new SymbolResolver(this.index);
    this.graph = new ReferenceGraph(this.index, this.resolver);
  }

  select(target: SourceTarget, options: ReferenceOptions): Selection | undefined {
    const module = this.index.modules.get(target.path);
    return module
      ? new ReferenceSelection(this.graph, this.resolver, this.graph.module(module), target, options).build()
      : undefined;
  }

  declarations(path: string): string | undefined {
    const module = this.index.modules.get(path);
    return module?.units
      .filter((unit) => unit.scope === module.scope && unit.kind !== "function")
      .map((unit) => (unit.kind === "class" ? unit.header : unit.source))
      .join("\n\n");
  }

  usages(target: SourceTarget): readonly SourceTarget[] {
    this.callers ??= this.callerIndex();
    return (this.callers.get(target.id.slice(`${target.group}:`.length)) ?? []).filter(
      (caller) => caller.id !== target.id,
    );
  }

  private callerIndex(): ReadonlyMap<string, readonly SourceTarget[]> {
    const callers = new Map<string, SourceTarget[]>();
    for (const module of this.index.modules.values()) {
      for (const unit of module.units) {
        const caller = unit.target;
        if (caller?.group !== "methods") continue;
        for (const use of unit.uses) {
          if (use.expression.kind !== "call" && use.expression.kind !== "new") continue;
          const callee =
            use.expression.kind === "call"
              ? this.resolver.resolveUse(use).resolved
              : this.resolver.resolve(use.expression.callee, use.scope, () => {});
          if (callee?.kind !== "unit") continue;
          const entries = callers.get(callee.unit.id) ?? [];
          if (entries.at(-1) !== caller) entries.push(caller);
          callers.set(callee.unit.id, entries);
        }
      }
    }
    return callers;
  }
}
