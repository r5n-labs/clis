import { posix } from "node:path";
import type { ExportBinding, ModuleSymbols, Scope, Unit } from "./symbols";

const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".d.mts", ".d.cts"];
const SUBSTITUTIONS: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".d.ts"],
  ".mjs": [".mts", ".d.mts"],
  ".cjs": [".cts", ".d.cts"],
};

export class ModuleIndex {
  readonly modules: ReadonlyMap<string, ModuleSymbols>;
  private readonly roots = new Map<Scope, ModuleSymbols>();
  private readonly owners = new Map<Unit, ModuleSymbols>();
  private readonly resolutions = new Map<string, Map<string, ModuleSymbols | undefined>>();
  private readonly exportNames = new Map<ModuleSymbols, ReadonlyMap<string, readonly ExportBinding[]>>();

  constructor(modules: ModuleSymbols[]) {
    this.modules = new Map(modules.map((module) => [module.path, module]));
    for (const module of modules) {
      this.roots.set(module.scope, module);
      for (const unit of module.units) this.owners.set(unit, module);
      if (module.execution) this.owners.set(module.execution, module);
    }
  }

  module(scope: Scope): ModuleSymbols {
    let root = scope;
    while (root.parent) root = root.parent;
    const module = this.roots.get(root);
    if (!module) throw new Error("TypeScript scope has no owning module");
    return module;
  }

  owner(unit: Unit): ModuleSymbols {
    const module = this.owners.get(unit);
    if (!module) throw new Error("TypeScript declaration has no owning module");
    return module;
  }

  exports(module: ModuleSymbols, name: string): readonly ExportBinding[] {
    let names = this.exportNames.get(module);
    if (!names) {
      const index = new Map<string, ExportBinding[]>();
      for (const entry of module.exports) {
        const entries = index.get(entry.name);
        if (entries) entries.push(entry);
        else index.set(entry.name, [entry]);
      }
      names = index;
      this.exportNames.set(module, names);
    }
    return names.get(name) ?? [];
  }

  resolve(from: ModuleSymbols, reference: string): ModuleSymbols | undefined {
    if (!reference.startsWith(".")) return undefined;
    const directory = posix.dirname(from.path);
    const known = this.resolutions.get(directory) ?? new Map<string, ModuleSymbols | undefined>();
    this.resolutions.set(directory, known);
    if (known.has(reference)) return known.get(reference);
    const resolved = this.lookup(posix.normalize(posix.join(directory, reference)));
    known.set(reference, resolved);
    return resolved;
  }

  private lookup(path: string): ModuleSymbols | undefined {
    if (path.startsWith("../") || posix.isAbsolute(path)) return undefined;
    const extension = posix.extname(path);
    const substitution = (SUBSTITUTIONS[extension] ?? []).map(
      (suffix) => `${path.slice(0, -extension.length)}${suffix}`,
    );
    const candidates = [
      ...substitution,
      path,
      ...EXTENSIONS.map((extension) => path + extension),
      ...EXTENSIONS.map((extension) => posix.join(path, `index${extension}`)),
    ];
    for (const candidate of candidates) {
      const module = this.modules.get(candidate);
      if (module) return module;
    }
    return undefined;
  }
}
