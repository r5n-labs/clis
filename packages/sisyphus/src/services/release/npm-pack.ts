import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Exit } from "@r5n/cli-core";
import { parseNpmPackOutput } from "@r5n/tools/scripts/npm-pack-output";
import type { Package } from "../../domain";
import { isEscapingPath } from "../ReleaseSource";
import { type BuildOutputMatcher, EMPTY_BUILD_OUTPUT_MATCHER } from "./build-output-matcher";

export { packNpmArtifact, readPackedManifest, sameJsonDocument } from "@r5n/tools/scripts/npm-pack-artifact";

const MAX_REPORTED_IGNORED_INPUTS = 20;
const GITLINK_MODE = "160000";
const SELF_ENTRY_PATH = "./";

async function listPackFilePaths(pkg: Package, packageDirectory: string): Promise<string[]> {
  const result = await Bun.$`npm pack --dry-run --ignore-scripts --json`.cwd(packageDirectory).quiet();
  const files = parseNpmPackOutput(result.stdout.toString())?.files;
  if (!Array.isArray(files)) throw new Error(`npm pack did not return a file list for ${pkg.name}`);

  return files.map((file) => {
    if (typeof file !== "object" || file === null || Array.isArray(file) || !("path" in file)) {
      throw new Error(`npm pack returned an invalid file entry for ${pkg.name}`);
    }
    const path = (file as { path?: unknown }).path;
    if (typeof path !== "string" || !path) {
      throw new Error(`npm pack returned an invalid file path for ${pkg.name}`);
    }
    if (isEscapingPath(relative(packageDirectory, resolve(packageDirectory, path)))) {
      throw new Exit(`Package ${pkg.name} includes a file outside its directory: ${path}`);
    }
    return path;
  });
}

export async function stagePackageForPack(
  pkg: Package,
  packageDirectory: string,
  publishManifest: string,
): Promise<string> {
  const paths = await listPackFilePaths(pkg, packageDirectory);
  const stagingDirectory = await mkdtemp(join(tmpdir(), "sisyphus-package-stage-"));

  try {
    for (const path of paths) {
      const destination = resolve(stagingDirectory, path);
      await mkdir(dirname(destination), { recursive: true });
      await cp(resolve(packageDirectory, path), destination, {
        errorOnExist: true,
        force: false,
        recursive: false,
        verbatimSymlinks: true,
      });
    }
    await writeFile(join(stagingDirectory, "package.json"), publishManifest, "utf-8");
    return stagingDirectory;
  } catch (error) {
    try {
      await rm(stagingDirectory, { force: true, recursive: true });
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Failed to clean staged npm package");
    }
    throw error;
  }
}

export async function validateExistingPackInputs(
  pkg: Package,
  packageDirectory: string,
  repositoryRoot: string,
  matcher: BuildOutputMatcher = EMPTY_BUILD_OUTPUT_MATCHER,
): Promise<void> {
  const [paths, trackedPaths] = await Promise.all([
    listPackFilePaths(pkg, packageDirectory),
    collectTrackedPaths(repositoryRoot),
  ]);

  for (const path of paths) {
    const repositoryPath = relative(repositoryRoot, resolve(packageDirectory, path)).split(sep).join("/");
    if (!trackedPaths.has(repositoryPath) && !matcher.isOutput(repositoryPath)) {
      throw new Exit(`Package ${pkg.name} includes an untracked or ignored pre-build file: ${path}`);
    }
  }
}

export async function listIgnoredInputs(root: string, prefix: string): Promise<string[]> {
  const result = await Bun.$`git ls-files --others --ignored --exclude-standard -z`.cwd(root).quiet();

  return result.stdout
    .toString()
    .split("\0")
    .filter(Boolean)
    .filter((path) => !path.split("/").includes("node_modules"))
    .map((path) => `${prefix}${path}`);
}

export async function validateRepositoryIgnoredInputs(
  root: string,
  prefix: string,
  matcher: BuildOutputMatcher = EMPTY_BUILD_OUTPUT_MATCHER,
): Promise<void> {
  const [ignoredPaths, indexResult] = await Promise.all([
    listIgnoredInputs(root, prefix),
    Bun.$`git ls-files --stage -z --cached`.cwd(root).quiet(),
  ]);
  const ignoredInputs = ignoredPaths.filter((path) => !matcher.isOutput(path));
  if (ignoredInputs.length > 0) {
    const shown = ignoredInputs.slice(0, MAX_REPORTED_IGNORED_INPUTS);
    const hidden = ignoredInputs.length - shown.length;
    throw new Exit(
      `Repository contains ${ignoredInputs.length} ignored build input(s) outside node_modules`,
      `Remove ignored source and stale build outputs before preparing npm artifacts (preview with git clean -ndX):\n${shown.join("\n")}${hidden > 0 ? `\n...and ${hidden} more` : ""}`,
    );
  }

  for (const path of parseNestedGitlinkPaths(indexResult.stdout.toString())) {
    await validateRepositoryIgnoredInputs(resolve(root, path), `${prefix}${path}/`, matcher);
  }
}

export function parseNestedGitlinkPaths(stdout: string): string[] {
  return parseIndexRecords(stdout)
    .filter(({ mode, path }) => mode === GITLINK_MODE && path !== SELF_ENTRY_PATH)
    .map(({ path }) => path);
}

function parseIndexRecords(stdout: string): Array<{ mode: string; stage: string; path: string }> {
  return stdout
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const separatorIndex = record.indexOf("\t");
      const fields = separatorIndex < 0 ? [] : record.slice(0, separatorIndex).split(" ");
      const [mode, , stage, ...unexpected] = fields;
      const path = separatorIndex < 0 ? "" : record.slice(separatorIndex + 1);
      if (!mode || !stage || unexpected.length > 0 || !path) {
        throw new Error("Unable to parse Git index while collecting tracked package inputs");
      }
      return { mode, path, stage };
    });
}

export async function collectTrackedPaths(repositoryRoot: string, prefix = ""): Promise<Set<string>> {
  const result = await Bun.$`git ls-files --stage -z --cached`.cwd(repositoryRoot).quiet();
  const paths = new Set<string>();

  for (const { mode, stage, path } of parseIndexRecords(result.stdout.toString())) {
    if (stage !== "0") throw new Exit(`Repository has an unresolved index entry: ${path}`);
    if (path === SELF_ENTRY_PATH) continue;
    const prefixedPath = `${prefix}${path}`;
    paths.add(prefixedPath);
    if (mode !== GITLINK_MODE) continue;
    const nestedPaths = await collectTrackedPaths(resolve(repositoryRoot, path), `${prefixedPath}/`);
    for (const nestedPath of nestedPaths) paths.add(nestedPath);
  }
  return paths;
}
