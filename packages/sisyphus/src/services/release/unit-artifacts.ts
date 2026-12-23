import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { DEPENDENCY_KINDS, type Package, prebuiltOutputs, type ReleaseUnit } from "../../domain";
import { createBuildOutputMatcher } from "./build-output-matcher";
import { assertBuildOutputsUntracked, cleanBuildOutputs, runBuildCommand } from "./build-outputs";
import { getHeadCommit, validatePublishSources } from "./git-state";
import { readPackedManifest, validateRepositoryIgnoredInputs } from "./npm-pack";
import { assertSourceUnchanged, validatePublishCommitBinding } from "./publish-source";
import { runInContext } from "./run";
import { getBuildConfig, getRepositoryRoot, type ReleaseSession, requireLedger } from "./session";

export const PREBUILT_DIRECTORY_ENV = "SIS_PREBUILT_DIR";
export const PREBUILT_DIRECTORY_MISSING_TAG = "PrebuiltDirectoryMissing";
export const UNIT_TARBALL_MISMATCH_TAG = "ReleaseUnitTarballMismatch";

const TARBALL_EXTENSION = ".tgz";

type PackedTarball = { file: string; manifest: Record<string, unknown>; path: string };

export async function requirePrebuiltDirectory(unit: ReleaseUnit): Promise<string> {
  const configured = process.env[PREBUILT_DIRECTORY_ENV];
  const directory = configured ? resolve(configured) : undefined;
  const isDirectory = directory
    ? await stat(directory).then(
        (entry) => entry.isDirectory(),
        () => false,
      )
    : false;
  if (directory && isDirectory) return directory;

  throw new Exit(
    `Release unit ${unit.id} needs ${PREBUILT_DIRECTORY_ENV} to name a directory of prebuilt binaries`,
    `Download the unit's binaries and export ${PREBUILT_DIRECTORY_ENV} before publishing`,
    1,
    { tag: PREBUILT_DIRECTORY_MISSING_TAG },
  );
}

export async function prepareUnitArtifacts(
  session: ReleaseSession,
  unitPackage: Package,
  members: readonly Package[],
): Promise<void> {
  const { unit } = unitPackage;
  if (!unit) throw new Error(`Package ${unitPackage.name} is not a release unit`);
  const version = unitPackage.newVersion ?? unitPackage.version;
  const ledger = requireLedger(session, `prepare the artifacts of release unit ${unit.id}`);
  const directory = await requirePrebuiltDirectory(unit);
  const repositoryRoot = await getRepositoryRoot(session);
  const build = getBuildConfig(session);
  const sourceCommit = await getHeadCommit();

  await validatePublishCommitBinding(session, sourceCommit);
  await validatePublishSources(repositoryRoot);
  await assertBuildOutputsUntracked(repositoryRoot, build.matcher);
  await cleanBuildOutputs(repositoryRoot, "", createBuildOutputMatcher(prebuiltOutputs(unit.prebuilt)));
  await validateRepositoryIgnoredInputs(repositoryRoot, "", build.matcher);
  await runBuildCommand(
    unit.prebuilt.command,
    repositoryRoot,
    `Failed to run the prebuilt command of release unit ${unit.id}`,
    { ...process.env, [PREBUILT_DIRECTORY_ENV]: directory },
  );
  await runInContext(
    () =>
      assertSourceUnchanged(
        session,
        sourceCommit,
        "the release commit or tracked source changed",
        `Nothing was recorded or published; keep the command's writes inside units.${unit.id}.prebuilt.outputs`,
      ),
    `Prebuilt command of release unit ${unit.id} changed repository source files`,
  );

  const tarballs = await readTarballs(repositoryRoot, unit.prebuilt.tarballs);
  const matched = matchTarballs(unit, version, tarballs, members);
  for (const [name, tarball] of matched) await ledger.setArtifact(name, tarball.path);
}

async function readTarballs(repositoryRoot: string, tarballs: string): Promise<PackedTarball[]> {
  const directory = join(repositoryRoot, tarballs);
  const entries = await readdir(directory).catch(() => []);
  const files = entries.filter((entry) => entry.endsWith(TARBALL_EXTENSION)).sort();
  return Promise.all(
    files.map(async (entry) => {
      const path = join(directory, entry);
      const manifest = JSON.parse(await readPackedManifest(path)) as Record<string, unknown>;
      return { file: `${tarballs}/${entry}`, manifest, path };
    }),
  );
}

function matchTarballs(
  unit: ReleaseUnit,
  version: string,
  tarballs: readonly PackedTarball[],
  members: readonly Package[],
): Map<string, PackedTarball> {
  const memberNames = new Set(unit.members.map((member) => member.name));
  const refuse = (message: string): never => {
    throw new Exit(
      `Release unit ${unit.id} ${message}`,
      `Fix units.${unit.id}.prebuilt so its command writes one tarball per member at the release version; nothing was recorded or published`,
      1,
      { tag: UNIT_TARBALL_MISMATCH_TAG },
    );
  };

  for (const tarball of tarballs) {
    const { name, version: packedVersion } = tarball.manifest;
    if (typeof name !== "string" || !memberNames.has(name) || packedVersion !== version) {
      refuse(`produced ${tarball.file}, which is not a member at ${version}`);
    }
  }

  const matched = new Map<string, PackedTarball>();
  for (const member of members) {
    const candidates = tarballs.filter((tarball) => tarball.manifest.name === member.name);
    const [tarball] = candidates;
    if (!tarball) refuse(`produced no tarball for ${member.name}@${version} in ${unit.prebuilt.tarballs}`);
    if (candidates.length > 1) {
      refuse(`produced ${candidates.length} tarballs for ${member.name}@${version} in ${unit.prebuilt.tarballs}`);
    }
    if (tarball) matched.set(member.name, tarball);
  }

  for (const [name, tarball] of matched) {
    for (const kind of DEPENDENCY_KINDS) {
      const dependencies = tarball.manifest[kind];
      if (typeof dependencies !== "object" || dependencies === null) continue;
      for (const [dependency, specifier] of Object.entries(dependencies)) {
        if (!memberNames.has(dependency) || specifier === version) continue;
        refuse(`packed ${name} with ${kind}.${dependency} at ${String(specifier)}, expected ${version}`);
      }
    }
  }

  return matched;
}
