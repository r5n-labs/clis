import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { changedFilesSince, repositoryRoot, treeHash, withBaseWorktree } from "../../src/services/repo";
import { RECORD_GLOB } from "../../src/services/store";
import { createRepo, type TestRepo } from "../helpers/git-repo";

const TREE_HASH = /^[0-9a-f]{40}$/;

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
});

afterEach(() => {
  repo.dispose();
});

describe("changedFilesSince", () => {
  test("lists staged, unstaged, deleted and untracked files, but not ignored ones", async () => {
    repo.write(".gitignore", "ignored.txt\n");
    repo.write("unstaged.txt", "one\n");
    repo.write("staged.txt", "one\n");
    repo.write("deleted.txt", "one\n");
    repo.write("same.txt", "one\n");
    const base = await repo.commitAll("base");
    repo.write("unstaged.txt", "two\n");
    repo.write("staged.txt", "two\n");
    await repo.git("add", "staged.txt");
    rmSync(join(repo.root, "deleted.txt"));
    repo.write("untracked/new.txt", "new\n");
    repo.write("ignored.txt", "ignored\n");

    expect(await changedFilesSince(repo.root, base)).toEqual([
      "deleted.txt",
      "staged.txt",
      "unstaged.txt",
      "untracked/new.txt",
    ]);
  });

  test("lists both paths of a staged or committed rename", async () => {
    repo.write("docs/spec.md", "spec\n");
    repo.write("docs/plan.md", "plan\n");
    repo.write("src/index.md", "index\n");
    const base = await repo.commitAll("base");
    await repo.git("mv", "docs/spec.md", "src/spec.md");
    await repo.commitAll("move the spec");
    await repo.git("mv", "docs/plan.md", "src/plan.md");

    expect(await changedFilesSince(repo.root, base)).toEqual([
      "docs/plan.md",
      "docs/spec.md",
      "src/plan.md",
      "src/spec.md",
    ]);
  });

  test("includes changes committed after the base", async () => {
    repo.write("a.txt", "one\n");
    const base = await repo.commitAll("base");
    repo.write("a.txt", "two\n");
    await repo.commitAll("later");

    expect(await changedFilesSince(repo.root, base)).toEqual(["a.txt"]);
  });
});

describe("treeHash", () => {
  test("hashes the working tree without the excluded globs and without touching the real index", async () => {
    repo.write("src/a.txt", "one\n");
    await repo.commitAll("base");
    repo.write("src/untracked.txt", "new\n");
    const indexPath = join(repo.root, ".git", "index");
    const index = readFileSync(indexPath);

    const first = await treeHash(repo.root, [RECORD_GLOB]);
    repo.write(".ari/tasks/task.json", "{}\n");
    const withRecord = await treeHash(repo.root, [RECORD_GLOB]);
    repo.write(".ari/tasks/task.md", "contract\n");
    const withContract = await treeHash(repo.root, [RECORD_GLOB]);

    expect(first).toMatch(TREE_HASH);
    expect(withRecord).toBe(first);
    expect(withContract).not.toBe(first);
    expect(readFileSync(indexPath)).toEqual(index);
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe(
      "?? .ari/tasks/task.json\n?? .ari/tasks/task.md\n?? src/untracked.txt",
    );
  });
});

describe("withBaseWorktree", () => {
  test("checks out the base commit and removes the worktree even when the callback throws", async () => {
    repo.write("app.txt", "base\n");
    const base = await repo.commitAll("base");
    repo.write("app.txt", "head\n");
    await repo.commitAll("head");
    let seen = "";
    let checkedOut = "";

    const run = withBaseWorktree(repo.root, base, async (directory) => {
      checkedOut = directory;
      seen = readFileSync(join(directory, "app.txt"), "utf8");
      throw new Error("callback failed");
    });

    await expect(run).rejects.toThrow("callback failed");
    expect(seen).toBe("base\n");
    expect(checkedOut.startsWith(`${repo.root}/`)).toBe(false);
    expect(existsSync(checkedOut)).toBe(false);
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain(checkedOut);
  });

  test("removes only its own worktree and leaves a temporarily missing one registered", async () => {
    repo.write("app.txt", "base\n");
    const base = await repo.commitAll("base");
    const linked = join(repo.parent, "linked");
    const moved = join(repo.parent, "moved");
    await repo.git("worktree", "add", "--quiet", "-b", "side", linked);
    renameSync(linked, moved);

    await withBaseWorktree(repo.root, base, async () => undefined);

    renameSync(moved, linked);
    expect(await repo.gitIn(linked, "rev-parse", "--abbrev-ref", "HEAD")).toBe("side");
  });
});

describe("repositoryRoot", () => {
  test("returns the top level from a subdirectory and rejects a directory outside git", async () => {
    repo.write("nested/deep/file.txt", "x\n");

    expect(await repositoryRoot(join(repo.root, "nested", "deep"))).toBe(repo.root);
    const outside = repositoryRoot(repo.parent);
    await expect(outside).rejects.toBeInstanceOf(Exit);
    await expect(outside).rejects.toThrow("is not inside a git working tree");
  });
});
