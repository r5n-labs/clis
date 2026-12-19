import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  counterLines,
  countingCheck,
  docsTask,
  entryOf,
  findingsOf,
  finishedTask,
  SEED,
  sourceTask,
  verifyIn,
  withOrigin,
} from "../helpers/verify";

const SNEAKED = "docs/readme.md";
const OLDER_MODEL = "gpt 5 mini";
const FIXED_MODEL = "gpt-5-mini";

const repo = perTestRepo(() => seededRepo(SEED));

async function requireTask(value = true): Promise<string> {
  editConfig(repo, (config) => {
    config.requireTask = value;
  });
  return repo.commitAll(`requireTask ${value}`);
}

async function sneak(): Promise<string> {
  repo.write(SNEAKED, "# changed outside every task\n");
  await repo.git("add", "--all");
  await repo.git("commit", "--quiet", "--no-verify", "--message", "sneak");
  return repo.git("rev-parse", "HEAD");
}

function withModel(model: string): void {
  editConfig(repo, (config) => {
    config.agents = { local: { command: ["local-agent", "{prompt}"], model, modelFlag: "--model" } };
  });
}

describe("plain ari verify after a branch merged pushed work", () => {
  test("does not re-check the pushed work that a branch merged", async () => {
    await withOrigin(repo);
    const counter = join(repo.parent, "counter");
    await repo.git("checkout", "--quiet", "-b", "other");
    await finishedTask(repo, docsTask({ checks: { works: { run: countingCheck(counter, "true") } } }), {
      "docs/done.md": "done\n",
    });
    await repo.git("push", "--quiet", "origin", "other");
    await repo.git("checkout", "--quiet", "-b", "feature", "main");
    const { id } = await finishedTask(repo, sourceTask(), undefined, { "docs/outside.md": "outside the scope\n" });
    await repo.git("merge", "--quiet", "--no-edit", "origin/other");
    const ran = counterLines(counter);

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(1);
    expect(report.tasks.map((task) => [task.task, task.ok])).toEqual([[id, false]]);
    expect(findingsOf(entryOf(report, id))).toEqual(["outside the scope: docs/outside.md"]);
    expect(counterLines(counter)).toBe(ran);
  });

  test("reads requireTask at the pushed upstream that the branch merged, as --base does", async () => {
    await requireTask();
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    await sneak();
    await repo.git("checkout", "--quiet", "main");
    await requireTask(false);
    await repo.git("push", "--quiet", "origin", "main");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-edit", "origin/main");

    for (const argv of [["--base", "origin/main"], []]) {
      const { exitCode, report } = await verifyIn(repo, argv);

      expect(report.uncovered, argv.join(" ")).toEqual([]);
      expect(exitCode, argv.join(" ")).toBe(0);
    }
  });
});

describe("the configuration at <ref>", () => {
  test("is read only for requireTask and decisions, so a key that this ari rejects there does not block", async () => {
    editConfig(repo, (config) => {
      config.requireTask = true;
    });
    withModel(OLDER_MODEL);
    await repo.commitAll("a configuration that an older ari accepted");
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    withModel(FIXED_MODEL);
    await repo.commitAll("fix the model name");
    const sneaked = await sneak();

    for (const argv of [["--base", "main"], []]) {
      const { exitCode, report } = await verifyIn(repo, argv);

      expect(
        report.uncovered.map(({ commit, path }) => [commit, path]),
        argv.join(" "),
      ).toEqual([[sneaked, SNEAKED]]);
      expect(exitCode, argv.join(" ")).toBe(1);
    }
  });
});
