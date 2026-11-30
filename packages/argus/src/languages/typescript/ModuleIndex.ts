import { posix } from "node:path";
import type { ExportBinding, ModuleSymbols, Scope, Unit } from "./symbols";

const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".d.mts", ".d.cts"];
const SUBSTITUTIONS: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".d.ts"],
  ".mjs": [".mts", ".d.mts"],
  ".cjs": [".cts", ".d.cts"],
};

type Directory = Readonly<{ path: string; resolutions: Map<string, ModuleSymbols | undefined> }>;

export class ModuleIndex {
  readonly modules: ReadonlyMap<string, ModuleSymbols>;
  private readonly roots = new Map<Scope, ModuleSymbols>();
  private readonly directories = new Map<string, Directory>();
  private readonly locations = new Map<ModuleSymbols, Directory>();
  private readonly exportNames = new Map<ModuleSymbols, ReadonlyMap<string, readonly ExportBinding[]>>();

  constructor(modules: ModuleSymbols[]) {
    this.modules = new Map(modules.map((module) => [module.path, module]));
    for (const module of modules) this.roots.set(module.scope, module);
  }

  module(scope: Scope): ModuleSymbols {
    let root = scope;
    while (root.parent) root = root.parent;
    const module = this.roots.get(root);
    if (!module) throw new Error("TypeScript scope has no owning module");
    return module;
  }

  owner(unit: Unit): ModuleSymbols {
    return this.module(unit.scope);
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
    const { path, resolutions } = this.directory(from);
    if (resolutions.has(reference)) return resolutions.get(reference);
    const resolved = this.lookup(posix.join(path, reference));
    resolutions.set(reference, resolved);
    return resolved;
  }

  private directory(module: ModuleSymbols): Directory {
    const known = this.locations.get(module);
    if (known) return known;
    const path = posix.dirname(module.path);
    const directory = this.directories.get(path) ?? { path, resolutions: new Map() };
    this.directories.set(path, directory);
    this.locations.set(module, directory);
    return directory;
  }

  private lookup(path: string): ModuleSymbols | undefined {
    if (path.startsWith("../") || posix.isAbsolute(path)) return undefined;
    const extension = posix.extname(path);
    const stem = path.slice(0, path.length - extension.length);
    for (const suffix of SUBSTITUTIONS[extension] ?? []) {
      const module = this.modules.get(stem + suffix);
      if (module) return module;
    }
    const exact = this.modules.get(path);
    if (exact) return exact;
    const folder = path === "." ? "" : path.endsWith("/") ? path : `${path}/`;
    for (const prefix of [path, `${folder}index`])
      for (const suffix of EXTENSIONS) {
        const module = this.modules.get(prefix + suffix);
        if (module) return module;
      }
    return undefined;
  }
}
