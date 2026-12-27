import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { PackageManifest, RootManifest, WorkspaceVersionMap } from "./publish-manifest";
import {
  extractCatalogs,
  extractWorkspaceGlobs,
  PublishManifestError,
  renderPublishManifest,
} from "./publish-manifest";

const HINT_INDENT = "    ";

const [pkg, ...extraArguments] = Bun.argv.slice(2);

if (!pkg || extraArguments.length > 0) {
  console.error("Exactly one package is required. Usage: bun ./prepare-publish.ts ./packages/ariadne");
  process.exit(1);
}

async function loadRootPackage(packagePath: string): Promise<{ rootDir: string; rootPkg: RootManifest }> {
  let currentPath = resolve(packagePath);

  while (currentPath !== dirname(currentPath)) {
    const rootPkgPath = resolve(currentPath, "package.json");
    if (existsSync(rootPkgPath)) {
      const rootPkg = (await Bun.file(rootPkgPath).json()) as RootManifest;

      if (rootPkg.workspaces) {
        return { rootDir: currentPath, rootPkg };
      }
    }
    currentPath = dirname(currentPath);
  }

  throw new Error("Could not find root package.json with workspaces");
}

async function collectWorkspaceVersions(rootDir: string, rootPkg: RootManifest): Promise<WorkspaceVersionMap> {
  const versions = new Map<string, WorkspaceVersionMap[string]>();

  for (const workspaceGlob of extractWorkspaceGlobs(rootPkg)) {
    const glob = new Bun.Glob(`${workspaceGlob}/package.json`);

    for await (const match of glob.scan({ cwd: rootDir })) {
      const manifest = (await Bun.file(resolve(rootDir, match)).json()) as PackageManifest;
      if (!manifest.name) continue;
      versions.set(manifest.name, { isPrivate: manifest.private === true, version: manifest.version ?? null });
    }
  }

  return Object.fromEntries(versions);
}

function describeFailure(error: unknown): string {
  if (error instanceof PublishManifestError) return `${error.message}\n${HINT_INDENT}${error.hint}`;
  return error instanceof Error ? error.message : String(error);
}

console.info("Preparing 1 package for publish");

try {
  const pkgPath = resolve(pkg);
  const pkgFilePath = `${pkgPath}/package.json`;
  if (!existsSync(pkgFilePath)) throw new Error(`package.json not found at ${pkgFilePath}`);

  const { rootDir, rootPkg } = await loadRootPackage(pkgPath);
  const catalogs = extractCatalogs(rootPkg);
  const workspaceVersions = await collectWorkspaceVersions(rootDir, rootPkg);
  const publishText = renderPublishManifest(await Bun.file(pkgFilePath).text(), catalogs, workspaceVersions);

  await Bun.write(pkgFilePath, publishText);
  console.info(`✅ Processed ${pkg}`);
} catch (error) {
  console.error(`\n❌ Errors occurred:\n  - ${pkg}: ${describeFailure(error)}`);
  process.exit(1);
}
