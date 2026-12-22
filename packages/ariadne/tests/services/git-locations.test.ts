import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GIT_POINTER_MAX_BYTES,
  gitLocations,
  mainCheckoutOf,
  readPointer,
  repositoryDirectory,
  worktreeRoots,
} from "../../src/services/git-locations";
import { createRepo, type TestRepo } from "../helpers/git-repo";

let repo: TestRepo;
let scratch: string;

beforeEach(async () => {
  repo = await createRepo();
  await repo.commitAll("base");
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "ari-locations-")));
});

afterEach(() => {
  rmSync(scratch, { force: true, recursive: true });
  repo.dispose();
});

function handWritten(name: string, files: Record<string, string>): string {
  const root = join(scratch, name);
  for (const [path, text] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, text);
  }
  return root;
}

describe("the repository of a checkout", () => {
  test("is the real path of .git in the main checkout", () => {
    expect(repositoryDirectory(repo.root)).toBe(join(repo.root, ".git"));
    expect(mainCheckoutOf(join(repo.root, ".git"))).toBe(repo.root);
    expect(worktreeRoots(join(repo.root, ".git"))).toEqual([repo.root]);
  });

  test("is the main checkout's .git in a linked worktree, which worktreeRoots lists", async () => {
    const linked = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", linked);

    expect(repositoryDirectory(linked)).toBe(join(repo.root, ".git"));
    expect(gitLocations(linked)).toMatchObject({ common: join(repo.root, ".git"), mainCheckout: repo.root });
    expect(worktreeRoots(join(repo.root, ".git"))).toEqual([repo.root, linked]);
  });

  test("is a separate clone's own .git", async () => {
    const clone = join(repo.parent, "clone");
    await repo.gitIn(repo.parent, "clone", "--quiet", repo.root, clone);

    expect(repositoryDirectory(clone)).toBe(join(clone, ".git"));
  });

  test("is read from hand-written .git, commondir and gitdir files with no git process", () => {
    const common = handWritten("common", { HEAD: "ref: refs/heads/main\n", "worktrees/side/commondir": "../..\n" });
    const side = handWritten("side", { ".git": `gitdir: ${join(common, "worktrees", "side")}\n` });
    writeFileSync(join(common, "worktrees", "side", "gitdir"), `${join(side, ".git")}\n`);

    expect(repositoryDirectory(side)).toBe(common);
    expect(worktreeRoots(common)).toEqual([side]);
  });

  test("is none without a readable .git", () => {
    expect(repositoryDirectory(handWritten("plain", { "README.md": "# plain\n" }))).toBeNull();
    expect(repositoryDirectory(handWritten("pointer", { ".git": "not a pointer\n" }))).toBeNull();
  });

  test("is none for a .git file that points at another checkout's own .git", () => {
    const claimed = handWritten("claimed", { ".git": `gitdir: ${join(repo.root, ".git")}\n` });

    expect(repositoryDirectory(claimed)).toBeNull();
  });

  test("is none for a .git file whose worktree back-link names another worktree", async () => {
    const linked = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", linked);
    const pointer = realpathSync(join(repo.root, ".git", "worktrees", "linked"));
    const intruder = handWritten("intruder", { ".git": `gitdir: ${pointer}\n` });

    expect(repositoryDirectory(intruder)).toBeNull();
  });

  test("is none when the .git file is larger than the pointer cap", () => {
    const large = handWritten("large", { ".git": `gitdir: ${"x".repeat(GIT_POINTER_MAX_BYTES)}\n` });

    expect(() => readPointer(join(large, ".git"))).toThrow(`larger than ${GIT_POINTER_MAX_BYTES} bytes`);
    expect(repositoryDirectory(large)).toBeNull();
  });
});

describe("the locations suggest reads", () => {
  test("go through the reader it passes, so its own caps apply", async () => {
    const linked = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", linked);
    const read: string[] = [];

    const locations = gitLocations(linked, (path) => {
      read.push(path);
      return readPointer(path);
    });

    expect(locations.common).toBe(join(repo.root, ".git"));
    expect(read).toEqual([join(linked, ".git"), join(repo.root, ".git", "worktrees", "linked", "commondir")]);
  });
});
