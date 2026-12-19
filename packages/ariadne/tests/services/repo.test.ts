import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { withBaseWorktree } from "../../src/services/base-worktree";
import {
  changedFilesBetween,
  changedFilesSince,
  fileHashes,
  repositoryRoot,
  treeBlobs,
  treeHash,
  unpushedBoundary,
} from "../../src/services/repo";
import { RECORD_GLOB } from "../../src/services/store";
import { createRepo, perTestRepo } from "../helpers/git-repo";

const TREE_HASH = /^[0-9a-f]{40}$/;
const SECOND_MS = 1000;
const CLOCK_MARGIN_MS = 10;
const EXECUTABLE_MODE = 0o755;
const HIDE_FLAGS = ["--skip-worktree", "--assume-unchanged"];

function nextSecond(): Promise<void> {
  return Bun.sleep(SECOND_MS - (Date.now() % SECOND_MS) + CLOCK_MARGIN_MS);
}

const repo = perTestRepo(() => createRepo({ initialise: false }));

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

  test.each(HIDE_FLAGS)("lists a tracked edit and a tracked deletion hidden with %s", async (flag) => {
    repo.write("docs/plan.md", "plan\n");
    repo.write("docs/rules.md", "rules\n");
    const base = await repo.commitAll("base");
    const tree = await treeHash(repo.root, []);
    await repo.git("update-index", flag, "docs/plan.md", "docs/rules.md");

    expect(await changedFilesSince(repo.root, base)).toEqual([]);
    repo.write("docs/plan.md", "another plan\n");
    const edited = await treeHash(repo.root, []);
    rmSync(join(repo.root, "docs/rules.md"));

    expect(await changedFilesSince(repo.root, base)).toEqual(["docs/plan.md", "docs/rules.md"]);
    expect(edited).not.toBe(tree);
    expect(await treeHash(repo.root, [])).not.toBe(edited);
    expect(await repo.git("ls-files", "-v", "docs")).not.toMatch(/^H/m);
  });

  test("leaves out the paths that a sparse checkout does not check out", async () => {
    repo.write("kept/a.txt", "a\n");
    repo.write("left-out/b.txt", "b\n");
    const base = await repo.commitAll("base");
    const tree = await treeHash(repo.root, []);
    await repo.git("sparse-checkout", "set", "kept");
    expect(existsSync(join(repo.root, "left-out"))).toBe(false);

    expect(await changedFilesSince(repo.root, base)).toEqual([]);
    expect(await treeHash(repo.root, [])).toBe(tree);
    repo.write("left-out/new.txt", "new\n");

    expect(await changedFilesSince(repo.root, base)).toEqual(["left-out/new.txt"]);
    expect(await treeHash(repo.root, [])).not.toBe(tree);
  });

  test("compares contents when an edit keeps the size and the second of a tracked file", async () => {
    await nextSecond();
    repo.write("a.txt", "one\n");
    const base = await repo.commitAll("base");
    const tree = await treeHash(repo.root, []);
    repo.write("a.txt", "two\n");
    await nextSecond();

    expect(await changedFilesSince(repo.root, base)).toEqual(["a.txt"]);
    expect(await treeHash(repo.root, [])).not.toBe(tree);
  });

  test("does not trust a file system monitor that reports no edits", async () => {
    repo.write("a.txt", "one\n");
    const base = await repo.commitAll("base");
    const tree = await treeHash(repo.root, []);
    const monitor = join(repo.parent, "monitor.sh");
    writeFileSync(monitor, "#!/bin/sh\nprintf 'token\\0'\n", { mode: EXECUTABLE_MODE });
    await repo.git("config", "core.fsmonitor", monitor);
    await repo.git("config", "core.fsmonitorHookVersion", "2");
    await repo.git("status");
    await repo.git("update-index", "--fsmonitor-valid", "a.txt");
    repo.write("a.txt", "another\n");
    expect(await repo.git("status", "--porcelain")).toBe("");

    expect(await changedFilesSince(repo.root, base)).toEqual(["a.txt"]);
    expect(await treeHash(repo.root, [])).not.toBe(tree);
  });

  test("compares with the base commit itself when a replacement ref points elsewhere", async () => {
    repo.write("a.txt", "one\n");
    const base = await repo.commitAll("base");
    repo.write("a.txt", "two\n");
    await repo.commitAll("later");
    await repo.git("replace", base, "HEAD");
    expect(await repo.git("diff", "--name-only", base, "HEAD")).toBe("");

    expect(await changedFilesSince(repo.root, base)).toEqual(["a.txt"]);
    expect(await changedFilesBetween(repo.root, base, "HEAD")).toEqual(["a.txt"]);
  });

  test("lists a moved submodule whose configuration asks git to ignore it", async () => {
    const library = join(repo.parent, "library");
    const identity = ["-c", "user.name=Ari Tester", "-c", "user.email=ari@example.test"];
    const commitIn = async (directory: string, text: string): Promise<void> => {
      writeFileSync(join(directory, "lib.txt"), text);
      await repo.gitIn(directory, "add", "--all");
      await repo.gitIn(directory, ...identity, "commit", "--quiet", "--no-gpg-sign", "--message", text.trim());
    };
    mkdirSync(library);
    await repo.gitIn(library, "init", "--quiet");
    await commitIn(library, "one\n");
    await repo.git("-c", "protocol.file.allow=always", "submodule", "--quiet", "add", library, "lib");
    await repo.git("config", "--file", ".gitmodules", "submodule.lib.ignore", "all");
    const base = await repo.commitAll("base");

    await commitIn(join(repo.root, "lib"), "two\n");
    expect(await changedFilesSince(repo.root, base)).toEqual(["lib"]);

    await repo.git(
      "update-index",
      "--cacheinfo",
      `160000,${await repo.gitIn(join(repo.root, "lib"), "rev-parse", "HEAD")},lib`,
    );
    await repo.git("commit", "--quiet", "--message", "move the submodule");
    expect(await changedFilesBetween(repo.root, base, "HEAD")).toEqual(["lib"]);
  });

  test("includes changes committed after the base", async () => {
    repo.write("a.txt", "one\n");
    const base = await repo.commitAll("base");
    repo.write("a.txt", "two\n");
    await repo.commitAll("later");

    expect(await changedFilesSince(repo.root, base)).toEqual(["a.txt"]);
  });
});

describe("fileHashes", () => {
  test("does not read a tracked file through a directory that became a symbolic link", async () => {
    repo.write("tests/app.test.ts", "expect(1)\n");
    await repo.commitAll("base");
    expect(Object.keys(await fileHashes(repo.root, ["tests/**"]))).toEqual(["tests/app.test.ts"]);
    const outside = join(repo.parent, "outside");
    renameSync(join(repo.root, "tests"), outside);
    symlinkSync(outside, join(repo.root, "tests"));

    expect(await fileHashes(repo.root, ["tests/**"])).toEqual({});
  });

  test("leaves out a tracked file whose directory became a file", async () => {
    repo.write("tests/app.test.ts", "expect(1)\n");
    await repo.commitAll("base");
    rmSync(join(repo.root, "tests"), { recursive: true });
    repo.write("tests", "not a directory\n");

    expect(await fileHashes(repo.root, ["tests/**"])).toEqual({});
  });

  test("tells a symbolic link apart from a file that holds the text of its target", async () => {
    repo.write("real.snap", "one\n");
    symlinkSync("real.snap", join(repo.root, "app.snap"));
    const linked = await fileHashes(repo.root, ["app.snap"]);
    rmSync(join(repo.root, "app.snap"));
    repo.write("app.snap", "real.snap");
    const written = await fileHashes(repo.root, ["app.snap"]);

    expect(written["app.snap"]).not.toBe(linked["app.snap"]);
  });
});

describe("treeBlobs", () => {
  test("lists the blobs of the matching paths of a commit, tells links apart and ignores the file mode", async () => {
    repo.write("config/app.json", "{}\n");
    repo.write("config/other.txt", "x\n");
    repo.write("src/app.ts", "code\n");
    symlinkSync("app.json", join(repo.root, "config", "link.json"));
    const commit = await repo.commitAll("base");
    chmodSync(join(repo.root, "config/app.json"), EXECUTABLE_MODE);
    const changedMode = await repo.commitAll("make it executable");
    const blob = await repo.git("rev-parse", `${commit}:config/app.json`);
    const link = await repo.git("rev-parse", `${commit}:config/link.json`);

    const blobs = await treeBlobs(repo.root, commit, ["config/*.json"]);

    expect(blobs).toEqual({ "config/app.json": blob, "config/link.json": `symlink ${link}` });
    expect(await treeBlobs(repo.root, changedMode, ["config/*.json"])).toEqual(blobs);
  });

  test("skips a submodule entry", async () => {
    const inner = join(repo.parent, "inner");
    await repo.gitIn(repo.parent, "init", "--quiet", inner);
    await repo.gitIn(
      inner,
      "-c",
      "user.name=Ari Tester",
      "-c",
      "user.email=ari@example.test",
      "commit",
      "--quiet",
      "--no-gpg-sign",
      "--allow-empty",
      "--message",
      "inner",
    );
    const head = await repo.gitIn(inner, "rev-parse", "HEAD");
    await repo.git("update-index", "--add", "--cacheinfo", `160000,${head},vendor/inner`);
    repo.write("vendor/readme.md", "vendored\n");
    const commit = await repo.commitAll("vendor a submodule");

    expect(Object.keys(await treeBlobs(repo.root, commit, ["vendor/**"]))).toEqual(["vendor/readme.md"]);
  });
});

describe("unpushedBoundary", () => {
  test("is null without a remote-tracking ref and with nothing to push", async () => {
    repo.write("a.txt", "a\n");
    await repo.commitAll("base");
    expect(await unpushedBoundary(repo.root)).toBeNull();
    const origin = join(repo.parent, "origin.git");
    await repo.gitIn(repo.parent, "init", "--quiet", "--bare", origin);
    await repo.git("remote", "add", "origin", origin);
    await repo.git("push", "--quiet", "origin", "HEAD:refs/heads/main");

    expect(await unpushedBoundary(repo.root)).toBeNull();
  });

  test("names the commits that the unpushed ones grow from, or none when they share no history", async () => {
    repo.write("a.txt", "a\n");
    const pushed = await repo.commitAll("base");
    const origin = join(repo.parent, "origin.git");
    await repo.gitIn(repo.parent, "init", "--quiet", "--bare", origin);
    await repo.git("remote", "add", "origin", origin);
    await repo.git("push", "--quiet", "origin", "HEAD:refs/heads/main");
    repo.write("b.txt", "b\n");
    await repo.commitAll("unpushed");

    expect(await unpushedBoundary(repo.root)).toEqual([pushed]);
    await repo.git("checkout", "--quiet", "--orphan", "unrelated");
    await repo.commitAll("unrelated");
    expect(await unpushedBoundary(repo.root)).toEqual([]);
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

describe("git hooks", () => {
  test("neither the tree hash nor the change listing runs one, whatever core.hooksPath names", async () => {
    const marker = join(repo.parent, "hooks.txt");
    repo.write("docs/plan.md", "plan\n");
    repo.write(".githooks/post-index-change", `#!/bin/sh\necho hook >> '${marker}'\n`);
    chmodSync(join(repo.root, ".githooks/post-index-change"), EXECUTABLE_MODE);
    const base = await repo.commitAll("base");
    await repo.git("config", "core.hooksPath", ".githooks");
    await repo.git("update-index", "--skip-worktree", "docs/plan.md");
    repo.write("untracked.txt", "new\n");
    rmSync(marker, { force: true });

    await treeHash(repo.root, []);
    await changedFilesSince(repo.root, base);

    expect(existsSync(marker)).toBe(false);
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
