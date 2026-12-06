import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GitRunner } from "../repo";
import { type GitSetting, REPOSITORY } from "./copy-git";

type Origin = { admin: string; common: string; format: string; refs: string };

const COPIED_REFS = ["refs/heads", "refs/tags", "refs/remotes"];
const PACKED_REF_FORMAT = "%(objectname) %(refname)";
const PACKED_REF_STORAGE = { GIT_DEFAULT_REF_FORMAT: "files" };
const SHARED_INDEX_PREFIX = "sharedindex.";

export async function withIsolatedRepository<T>(
  git: GitRunner,
  settings: readonly GitSetting[],
  directory: string,
  snapshot: string,
  use: () => Promise<T>,
): Promise<T> {
  const located = await git(directory, [
    "rev-parse",
    "--path-format=absolute",
    "--git-dir",
    "--git-common-dir",
    "--show-object-format",
  ]);
  const [admin = "", common = "", format = ""] = located.stdout.split("\n");
  const refs = await git(directory, ["for-each-ref", `--format=${PACKED_REF_FORMAT}`, ...COPIED_REFS]);
  const repository = join(directory, REPOSITORY);
  const worktreeLink = readFileSync(repository, "utf8");
  rmSync(repository);
  try {
    await initialiseRepository(git, settings, directory, { admin, common, format, refs: refs.stdout }, snapshot);
    return await use();
  } finally {
    rmSync(repository, { force: true, recursive: true });
    writeFileSync(repository, worktreeLink, { flag: "wx" });
  }
}

async function initialiseRepository(
  git: GitRunner,
  settings: readonly GitSetting[],
  directory: string,
  origin: Origin,
  snapshot: string,
): Promise<void> {
  const { admin, common, format, refs } = origin;
  const repository = join(directory, REPOSITORY);
  await git(directory, ["init", "--quiet", "--template=", `--object-format=${format}`], {
    env: { ...PACKED_REF_STORAGE, GIT_WORK_TREE: undefined },
  });
  writeFileSync(join(repository, "objects", "info", "alternates"), `${join(common, "objects")}\n`);
  writeFileSync(join(repository, "packed-refs"), refs);
  const sharedIndexes = readdirSync(admin).filter((name) => name.startsWith(SHARED_INDEX_PREFIX));
  for (const name of ["index", ...sharedIndexes]) copyFileSync(join(admin, name), join(repository, name));
  const shallow = join(common, "shallow");
  if (existsSync(shallow)) copyFileSync(shallow, join(repository, "shallow"));
  await git(directory, ["update-ref", "--no-deref", "HEAD", snapshot]);
  for (const [key, value] of settings) {
    await git(directory, ["config", "--file", join(repository, "config"), key, value]);
  }
}
