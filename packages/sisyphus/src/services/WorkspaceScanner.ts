import { posix, sep } from "node:path";
import { Exit } from "@r5n/cli-core";
import { Package, type PackageJson } from "../domain";

const NEGATION_PREFIX = "!";
const RELATIVE_PREFIX = "./";
const NODE_MODULES = "node_modules";
const PACKAGE_JSON = "package.json";

export type ScanOptions = { filter?: string; single?: boolean };

export type ScanResult = { packages: Map<string, Package>; packageNames: readonly string[] };

export class WorkspaceScanner {
  static async scan(options: ScanOptions = {}): Promise<ScanResult> {
    const { filter, single } = options;

    if (single) {
      return WorkspaceScanner.scanRootPackage(filter);
    }

    const workspaces = await WorkspaceScanner.getWorkspaces();
    WorkspaceScanner.validateWorkspaces(workspaces);

    const packages = await WorkspaceScanner.scanWorkspaces(workspaces);
    const packageNames = WorkspaceScanner.filterNames(Array.from(packages.keys()), filter);

    return { packageNames, packages };
  }

  private static async getWorkspaces(): Promise<string[]> {
    try {
      const rootPkg = await Bun.file("package.json").json();
      const config = rootPkg?.workspaces;

      if (Array.isArray(config)) return config;
      return config?.packages || [];
    } catch {
      throw new Exit("Could not read package.json", "Ensure you're in a project root directory.");
    }
  }

  private static validateWorkspaces(workspaces: string[]): void {
    if (workspaces.length === 0) {
      throw new Exit(
        "No workspaces found in package.json.",
        "Use --single flag or set `single: true` in config for single-package mode.",
      );
    }
  }

  private static filterNames(names: string[], filter?: string): readonly string[] {
    if (!filter) return names;
    return names.filter((name) => name.includes(filter));
  }

  private static async scanRootPackage(filter?: string): Promise<ScanResult> {
    const json: PackageJson = await Bun.file("package.json").json();
    const pkg = Package.fromJson(json, "package.json");

    const packages = new Map<string, Package>();
    packages.set(pkg.name, pkg);

    return { packageNames: WorkspaceScanner.filterNames([pkg.name], filter), packages };
  }

  private static async scanWorkspaces(workspaces: string[]): Promise<Map<string, Package>> {
    const packages = new Map<string, Package>();

    for (const file of WorkspaceScanner.expandWorkspaces(workspaces)) {
      const json: PackageJson = await Bun.file(file).json();
      const pkg = Package.fromJson(json, file);
      const existing = packages.get(pkg.name);
      if (existing) {
        throw new Exit(`Duplicate workspace package ${pkg.name}: ${existing.file} and ${file}`);
      }
      packages.set(pkg.name, pkg);
    }

    return packages;
  }

  private static expandWorkspaces(workspaces: string[]): string[] {
    const exclusions = workspaces
      .filter((pattern) => pattern.startsWith(NEGATION_PREFIX))
      .map((pattern) => new Bun.Glob(stripRelativePrefix(pattern.slice(NEGATION_PREFIX.length))));
    const files = new Set<string>();

    for (const pattern of workspaces) {
      if (pattern.startsWith(NEGATION_PREFIX)) continue;
      const glob = new Bun.Glob(`${stripRelativePrefix(pattern)}/${PACKAGE_JSON}`);

      for (const match of glob.scanSync({ cwd: process.cwd() })) {
        const file = stripRelativePrefix(match.split(sep).join("/"));
        if (file.split("/").includes(NODE_MODULES)) continue;
        const directory = posix.dirname(file);
        if (exclusions.some((exclusion) => exclusion.match(directory) || exclusion.match(file))) continue;
        files.add(file);
      }
    }

    return [...files];
  }
}

function stripRelativePrefix(path: string): string {
  return path.startsWith(RELATIVE_PREFIX) ? path.slice(RELATIVE_PREFIX.length) : path;
}
