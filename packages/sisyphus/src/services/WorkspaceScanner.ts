import { posix, sep } from "node:path";
import { Exit } from "@r5n/cli-core";
import { Package, type PackageJson, type ReleaseUnitMember } from "../domain";
import type { ReleaseUnitConfig } from "../types";

const NEGATION_PREFIX = "!";
const RELATIVE_PREFIX = "./";
const NODE_MODULES = "node_modules";
const PACKAGE_JSON = "package.json";

export type ScanOptions = { filter?: string; single?: boolean; units?: Readonly<Record<string, ReleaseUnitConfig>> };

export type ScanResult = { packages: Map<string, Package>; packageNames: readonly string[] };

export class WorkspaceScanner {
  static async scan(options: ScanOptions = {}): Promise<ScanResult> {
    const { filter, single, units } = options;
    const packages = single ? await WorkspaceScanner.scanRootPackage() : await WorkspaceScanner.scanWorkspacePackages();
    await WorkspaceScanner.addUnits(packages, units ?? {});

    return { packageNames: WorkspaceScanner.filterNames(Array.from(packages.keys()), filter), packages };
  }

  private static async scanWorkspacePackages(): Promise<Map<string, Package>> {
    const workspaces = await WorkspaceScanner.getWorkspaces();
    WorkspaceScanner.validateWorkspaces(workspaces);
    return WorkspaceScanner.scanWorkspaces(workspaces);
  }

  private static async addUnits(
    packages: Map<string, Package>,
    units: Readonly<Record<string, ReleaseUnitConfig>>,
  ): Promise<void> {
    const owners = new Map<string, string>();
    for (const pkg of packages.values()) {
      owners.set(pkg.name, `workspace package ${pkg.name}`);
      owners.set(pkg.file, `workspace package ${pkg.name}`);
    }

    for (const [id, config] of Object.entries(units)) {
      const members: ReleaseUnitMember[] = [];
      let launcherVersion = "";
      for (const file of config.members) {
        const { member, version } = await readUnitMember(id, file);
        const owner = owners.get(file) ?? owners.get(member.name);
        if (owner) {
          throw new Exit(
            `Release unit ${id} member ${member.name} (${file}) is also the ${owner}`,
            `Give every member of units.${id}.members its own manifest and package name`,
          );
        }
        owners.set(member.name, `member ${member.name} of release unit ${id}`);
        owners.set(file, `member ${member.name} of release unit ${id}`);
        members.push(member);
        launcherVersion = version;
      }

      const launcher = members.at(-1);
      if (!launcher) throw new Exit(`Release unit ${id} has no members`, `List its manifests in units.${id}.members`);
      packages.set(
        launcher.name,
        new Package({
          file: launcher.file,
          isPrivate: launcher.isPrivate,
          name: launcher.name,
          unit: { id, members, prebuilt: config.prebuilt, root: config.root, versionFiles: config.versionFiles },
          version: launcherVersion,
        }),
      );
    }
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

  private static async scanRootPackage(): Promise<Map<string, Package>> {
    const json: PackageJson = await Bun.file("package.json").json();
    const pkg = Package.fromJson(json, "package.json");

    return new Map([[pkg.name, pkg]]);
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

async function readUnitMember(id: string, file: string): Promise<{ member: ReleaseUnitMember; version: string }> {
  const hint = `Fix units.${id}.members in .sisyphus/config.json or the manifest it names`;
  let manifest: unknown;
  try {
    manifest = await Bun.file(file).json();
  } catch (error) {
    throw new Exit(`Release unit ${id} member ${file} cannot be read`, hint, 1, { cause: error });
  }

  const name = readField(manifest, "name");
  const version = readField(manifest, "version");
  const isPrivate = readField(manifest, "private") ?? false;
  if (typeof name !== "string" || !name || typeof version !== "string" || !version || typeof isPrivate !== "boolean") {
    throw new Exit(`Release unit ${id} member ${file} needs a string name and version and a boolean private`, hint);
  }

  return { member: { file, isPrivate, name }, version };
}

function readField(manifest: unknown, key: string): unknown {
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) return undefined;
  return Reflect.get(manifest, key);
}

function stripRelativePrefix(path: string): string {
  return path.startsWith(RELATIVE_PREFIX) ? path.slice(RELATIVE_PREFIX.length) : path;
}
