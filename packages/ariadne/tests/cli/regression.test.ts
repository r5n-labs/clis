import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CLI_ENTRY, cliEnv, expectOk, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

test("the regression gate leaves the repository alone when git's location variables are inherited", async () => {
  const seen = join(repo.parent, "seen");
  await startedTask(repo, {
    checks: {
      probe: {
        expect: "regression",
        run: `case "$PWD" in *ari-base-*) git rev-parse --show-toplevel > '${seen}'; rm -f .git;; esac; exit 1`,
      },
    },
    criteria: [{ checks: ["probe"], id: "AC-1", text: "The bug stays fixed" }],
    pack: "bugfix",
    scope: ["src/**"],
    title: "Inherit the git directory",
  });
  await expectOk(repo, ["done"]);
  const gitDirectory = join(repo.root, ".git");
  const index = readFileSync(join(gitDirectory, "index"));

  const done = Bun.spawnSync([process.execPath, CLI_ENTRY, "done", "--json"], {
    cwd: repo.root,
    env: { ...cliEnv(repo), GIT_DIR: gitDirectory, GIT_INDEX_FILE: join(gitDirectory, "index") },
    stdin: "ignore",
  });

  expect(existsSync(join(gitDirectory, "HEAD"))).toBe(true);
  expect(JSON.parse(done.stdout.toString())).toMatchObject({ outcome: "failed", stage: "fix" });
  expect(readFileSync(seen, "utf8")).toContain("ari-base-");
  expect(readFileSync(join(gitDirectory, "index"))).toEqual(index);
});
