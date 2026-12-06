import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { absolutePathEnvironment } from "./absolute-path";
import { DETACHED_GIT_ENVIRONMENT } from "./git-environment";
import { onInterrupt } from "./interrupts";
import { gitErrors, runGit } from "./repo";
import { BASE_WORKTREE_PREFIX } from "./temporary";

type BaseWorktree = { directory: string; admin: string | null };

const SUCCESS = 0;
const FATAL = 128;
const ADMIN_LINK = "gitdir";
const WORKTREE_LINK = ".git";
const WITHOUT_HOOKS = ["-c", "core.hooksPath=/dev/null"];
export async function withBaseWorktree<T>(
  root: string,
  base: string,
  use: (directory: string) => Promise<T>,
  settings: readonly string[] = [],
): Promise<T> {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), BASE_WORKTREE_PREFIX)));
  const worktree: BaseWorktree = { admin: null, directory };
  const release = onInterrupt(() => removeBaseWorktree(root, worktree));
  try {
    await addBaseWorktree(root, base, worktree, settings);
    return await use(directory);
  } finally {
    removeBaseWorktree(root, worktree);
    release();
  }
}

async function addBaseWorktree(
  root: string,
  base: string,
  worktree: BaseWorktree,
  settings: readonly string[],
): Promise<void> {
  const { directory } = worktree;
  const added = await runGit(root, [...WITHOUT_HOOKS, ...settings, "worktree", "add", "--detach", directory, base], {
    allowedExitCodes: [SUCCESS, FATAL],
    env: { GIT_INDEX_FILE: undefined },
  });
  if (added.exitCode !== SUCCESS) {
    throw new Error(`git worktree add ${directory} ${base} failed in ${root}: ${gitErrors(added.stderr)}`);
  }
  const admin = await runGit(directory, ["rev-parse", "--absolute-git-dir"], {
    allowedExitCodes: [SUCCESS, FATAL],
    env: DETACHED_GIT_ENVIRONMENT,
  });
  const path = admin.stdout.trim();
  if (admin.exitCode === SUCCESS && administers(path, directory)) worktree.admin = path;
}

function removeBaseWorktree(root: string, worktree: BaseWorktree): void {
  const { admin, directory } = worktree;
  const removed = Bun.spawnSync(["git", "worktree", "remove", "--force", directory], {
    cwd: root,
    env: { ...process.env, ...absolutePathEnvironment(), GIT_INDEX_FILE: undefined },
    stderr: "ignore",
    stdin: "ignore",
    stdout: "ignore",
  });
  rmSync(directory, { force: true, recursive: true });
  if (removed.exitCode === SUCCESS || admin === null) return;
  if (administers(admin, directory)) rmSync(admin, { force: true, recursive: true });
}

function administers(admin: string, directory: string): boolean {
  const link = join(admin, ADMIN_LINK);
  return existsSync(link) && resolve(admin, readFileSync(link, "utf8").trim()) === join(directory, WORKTREE_LINK);
}
