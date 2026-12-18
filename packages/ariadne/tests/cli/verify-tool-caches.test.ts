import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { CHECK, entryOf, findingsOf, finishedTask, SEED, sourceTask, verifyIn } from "../helpers/verify";

const SELF_IGNORING = "'# Created by a tool automatically.\\n*\\n'";
const IGNORED_DIRECTORIES = ".pytest_cache/\nbuild/\n";

const repo = perTestRepo(() => seededRepo({ ...SEED, ".gitignore": IGNORED_DIRECTORIES }));

function cacheCheck(directory: string): string {
  return `mkdir -p ${directory} && printf ${SELF_IGNORING} > ${directory}/.gitignore && ${CHECK}`;
}

describe("ari verify --base and a check that writes a tool cache with its own .gitignore", () => {
  test.each([
    ["a cache directory that the repository ignores, as pytest, mypy and ruff write it", ".pytest_cache"],
    ["a directory below one that the repository ignores", "build/cache/v1"],
  ])("passes for %s in a fresh checkout", async (_name, directory) => {
    const base = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, sourceTask({ checks: { works: { run: cacheCheck(directory) } } }));
    expect(await repo.git("status", "--porcelain")).toBe("");
    rmSync(join(repo.root, directory.split("/")[0] ?? directory), { force: true, recursive: true });

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);

    expect(findingsOf(entryOf(report, id))).toEqual([]);
    expect(exitCode).toBe(0);
  });

  test("still fails a check that leaves a .gitignore ignoring itself in a directory that the repository does not ignore", async () => {
    const base = await repo.git("rev-parse", "HEAD");
    const { id } = await finishedTask(repo, sourceTask({ checks: { works: { run: cacheCheck(".tool_cache") } } }));
    rmSync(join(repo.root, ".tool_cache"), { force: true, recursive: true });

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);

    expect(findingsOf(entryOf(report, id))).toEqual([
      "works changed the checkout (the ignore rules); verify ran no command after it",
    ]);
    expect(exitCode).toBe(1);
  });
});
