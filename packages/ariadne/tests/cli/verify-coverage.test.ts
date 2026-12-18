import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VerifyReport } from "../../src/services/verify";
import { ari, cliEnv, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  branchHead,
  queueAgent,
  readyTasks,
  runAll,
  taskOf,
  WRITE_OWN_FILE,
} from "../helpers/run-queue";
import {
  contractPath,
  DONE_FILE,
  deletedProblem,
  docsTask,
  entryOf,
  finishedTask,
  ignoredSubmodule,
  LOCKED_FILE,
  recordPath,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  TAMPERED,
  verifyFailure,
  verifyIn,
  withOrigin,
} from "../helpers/verify";

const EXECUTABLE_MODE = 0o755;
const REPORT_KEYS = ["configChanges", "failed", "mode", "ref", "tasks", "uncovered"];
const OLD_GIT_VERSION = "git version 2.35.1";
const SNEAKED = "docs/readme.md";
const CONFIG = ".ari/config.json";
const COMMIT_MARK = "\u0001";
const LINE_LEADING = "\n:sneaky";
const PLANTED_RECORD = `.ari/tasks/${COMMIT_MARK}.json`;
const SNEAK_AFTER_OWN_DONE = [
  `${WRITE_OWN_FILE} && ari done >/dev/null 2>&1`,
  "git add --all && git commit --quiet --no-verify --message finish",
  "mkdir -p docs && echo sneak > docs/sneak.md",
  "git add docs/sneak.md && git commit --quiet --no-verify --message sneak",
].join(" && ");
const OCTOPUS_AFTER_OWN_DONE = [
  `${WRITE_OWN_FILE} && ari done >/dev/null 2>&1`,
  '[ "$id" = a ] || exit 0',
  "git add --all && git commit --quiet --no-verify --message finish",
  ...["one", "two"].map(
    (side) =>
      `git checkout --quiet -b ${side} "ari/task/$id" && echo ${side} > "$id/${side}.txt" && git add --all && git commit --quiet --no-verify --message ${side}`,
  ),
  'git checkout --quiet "ari/task/$id" && git merge --quiet --no-ff --no-edit one two',
].join("\n");

const repo = perTestRepo(() => seededRepo(SEED));

async function requireTask(value = true): Promise<string> {
  editConfig(repo, (config) => {
    config.requireTask = value;
  });
  return repo.commitAll(`requireTask ${value}`);
}

async function sneak(path = SNEAKED, extra: readonly string[] = []): Promise<string> {
  repo.write(path, "# changed outside every task\n");
  for (const name of extra) writeFileSync(join(repo.root, name), "planted\n");
  await repo.git("add", "--all");
  await repo.git("commit", "--quiet", "--no-verify", "--message", "sneak");
  return repo.git("rev-parse", "HEAD");
}

function plantedNames(covered: string): string[] {
  return [COMMIT_MARK, `${COMMIT_MARK}${covered}`, LINE_LEADING];
}

async function moveMain(): Promise<void> {
  await repo.git("checkout", "--quiet", "main");
  repo.write("config/prod.json", '{"moved":true}\n');
  await repo.commitAll("upstream work");
  await repo.git("checkout", "--quiet", "feature");
}

async function squashOnto(branch: string): Promise<void> {
  await repo.git("checkout", "--quiet", "-b", branch, "main");
  await repo.git("merge", "--quiet", "--squash", "feature");
  await repo.git("commit", "--quiet", "--no-verify", "--message", "squash the feature");
}

async function sideBranch(name: string, path: string): Promise<void> {
  await repo.git("checkout", "--quiet", "-b", name, "main");
  repo.write(path, `${name}\n`);
  await repo.commitAll(name);
  await repo.git("checkout", "--quiet", "feature");
}

function oldGit(): string {
  const bin = join(repo.parent, "old-git");
  const real = Bun.which("git");
  if (real === null) throw new Error("git is not on PATH");
  mkdirSync(bin, { recursive: true });
  const script = [
    "#!/bin/sh",
    'for argument in "$@"; do last="$argument"; done',
    `if [ "$last" = "version" ]; then echo "${OLD_GIT_VERSION}"; exit 0; fi`,
    `exec "${real}" "$@"`,
    "",
  ].join("\n");
  writeFileSync(join(bin, "git"), script);
  chmodSync(join(bin, "git"), EXECUTABLE_MODE);
  return `${bin}:${cliEnv(repo).PATH ?? ""}`;
}

function changesOf(report: VerifyReport, commit: string): string[] {
  return report.uncovered.filter((change) => change.commit === commit).map(({ path }) => path);
}

function configPaths(report: VerifyReport): string[] {
  return report.configChanges.map(({ path }) => path);
}

describe("ari verify --base when <ref> requires a task", () => {
  test("lists a change committed with --no-verify after the task's finishing commit", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { id } = await finishedTask(repo, sourceTask());
    const sneaked = await sneak();

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);
    const text = await ari(repo, ["verify", "--base", "main"]);

    expect(exitCode).toBe(1);
    expect(report.failed).toEqual([]);
    expect(report.tasks.map((task) => [task.task, task.ok])).toEqual([[id, true]]);
    expect(report.uncovered).toMatchObject([{ commit: sneaked, path: SNEAKED }]);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain(
      `uncovered ${short(sneaked)} ${SNEAKED}: no task's scope and window covers it (requireTask is true at main)`,
    );
  });

  test("lists every path of a commit whose file names imitate git's log output", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { finish } = await finishedTask(repo, sourceTask());
    const sneaked = await sneak(SNEAKED, plantedNames(finish));

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(exitCode).toBe(1);
    expect(changesOf(report, sneaked)).toEqual([...plantedNames(finish), SNEAKED]);
    expect(report.uncovered.every((change) => change.commit === sneaked)).toBe(true);
  });

  test("lists a submodule that git is told to ignore, moved by a commit or by a merge", async () => {
    await requireTask();
    const submodule = await ignoredSubmodule(repo);
    await repo.commitAll("an ignored submodule");
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await submodule.stageMove();
    await repo.git("commit", "--quiet", "--no-verify", "--message", "move the submodule");
    const moved = await repo.git("rev-parse", "HEAD");
    await moveMain();
    await repo.git("merge", "--quiet", "--no-commit", "--no-ff", "main");
    await submodule.stageMove();
    await repo.git("commit", "--quiet", "--no-verify", "--message", "merge main and move the submodule");
    const merge = await repo.git("rev-parse", "HEAD");

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(changesOf(report, moved)).toEqual([submodule.path]);
    expect(changesOf(report, merge)).toEqual([submodule.path]);
    expect(exitCode).toBe(1);
  });

  test("passes a finished task, an active task and commits of ari's state or configuration alone", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    repo.write(".ari/knowledge/a-note.md", "A note\n");
    await repo.commitAll("a note");
    editConfig(repo, (config) => {
      config.checkTimeoutSeconds = 120;
    });
    await repo.commitAll("a configuration change");
    await startedTask(repo, docsTask());
    repo.write("docs/done.md", "done\n");
    await repo.commitAll("work of the active task");

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.uncovered).toEqual([]);
    expect(configPaths(report)).toEqual([CONFIG]);
    expect(report.failed).toEqual([]);
    expect(exitCode).toBe(0);
  });

  test("verifies a task that <ref> already holds active when it covers a commit that names no task", async () => {
    await requireTask();
    const id = await startedTask(repo, sourceTask());
    repo.write("src/wip.txt", "work in progress\n");
    await repo.commitAll("work in progress, merged to main");
    await repo.git("checkout", "--quiet", "-b", "feature");
    await sneak("src/evil.txt");

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);
    const text = await ari(repo, ["verify", "--base", "main"]);

    expect(report.uncovered).toEqual([]);
    expect(report.tasks.map((task) => task.task)).toEqual([id]);
    expect(entryOf(report, id)).toMatchObject({ ok: true, status: "active" });
    expect(exitCode).toBe(0);
    expect(text.stdout).toContain(`ok ${id}`);
  });

  test.each([
    ["one task", [sourceTask()]],
    ["two tasks", [sourceTask(), docsTask()]],
  ])("passes a squash merge of %s", async (_name, tasks) => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    for (const task of tasks) {
      const done = task.scope.includes("docs/**") ? "docs/done.md" : DONE_FILE;
      await finishedTask(repo, task, { [done]: "done\n" });
    }
    await squashOnto("squashed");

    const { report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.uncovered).toEqual([]);
    expect(report.failed).toEqual([]);
  });

  test("passes a branch that merges <ref> back after <ref> took the branch's task as a squash merge", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await repo.git("checkout", "--quiet", "main");
    await repo.git("merge", "--quiet", "--squash", "feature");
    await repo.git("commit", "--quiet", "--no-verify", "--message", "squash the feature");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-edit", "main");

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.uncovered).toEqual([]);
    expect(exitCode).toBe(0);
  });

  test("passes a merge whose first parent is <ref> after <ref> took the branch's task as a squash merge", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await repo.git("checkout", "--quiet", "main");
    await repo.git("merge", "--quiet", "--squash", "feature");
    await repo.git("commit", "--quiet", "--no-verify", "--message", "squash the feature");
    await repo.git("checkout", "--quiet", "feature");
    await finishedTask(repo, docsTask(), { "docs/done.md": "done\n" });
    await repo.git("checkout", "--quiet", "-b", "pull", "main");
    await repo.git("merge", "--quiet", "--no-ff", "--no-edit", "feature");

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.uncovered).toEqual([]);
    expect(report.failed).toEqual([]);
    expect(exitCode).toBe(0);
  });

  test("lists a change in the scope of a task done at <ref> whose record the range changes only in its notes", async () => {
    await requireTask();
    const { id } = await finishedTask(repo, docsTask(), { "docs/done.md": "done\n" });
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    const sneaked = await sneak(SNEAKED);
    rewriteRecord(repo.root, id, (record) => {
      record.notes.push({ at: "2026-12-01T00:00:00.000Z", promoted: false, text: "Noted on the branch" });
    });
    await repo.commitAll("a note on the done task");

    for (const argv of [["--base", "main"], []]) {
      const { exitCode, report } = await verifyIn(repo, argv);

      expect(report.uncovered, argv.join(" ")).toMatchObject([{ commit: sneaked, path: SNEAKED }]);
      expect(exitCode, argv.join(" ")).toBe(1);
    }
  });

  test("passes a rebase onto newer work of <ref>", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await moveMain();
    await repo.git("rebase", "--quiet", "main");

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.uncovered).toEqual([]);
    expect(exitCode).toBe(0);
  });

  test("passes a merge of <ref> into the branch and lists what an evil merge adds", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await moveMain();
    await repo.git("merge", "--quiet", "--no-edit", "main");

    const clean = await verifyIn(repo, ["--base", "main"]);
    expect(clean.report.uncovered).toEqual([]);
    expect(clean.exitCode).toBe(0);

    await repo.git("checkout", "--quiet", "main");
    repo.write("config/staging.json", "{}\n");
    await repo.commitAll("more upstream work");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-commit", "--no-ff", "main");
    repo.write("docs/evil.md", "added by the merge\n");
    await repo.git("add", "--all");
    await repo.git("commit", "--quiet", "--no-verify", "--message", "merge main");
    const merge = await repo.git("rev-parse", "HEAD");

    const evil = await verifyIn(repo, ["--base", "main"]);
    expect(evil.report.uncovered).toMatchObject([{ commit: merge, path: "docs/evil.md" }]);
    expect(evil.exitCode).toBe(1);
  });

  test("fails an octopus merge, whose remerge diff git does not show", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await sideBranch("one", "docs/one.md");
    await sideBranch("two", "docs/two.md");
    await repo.git("merge", "--quiet", "--no-edit", "one", "two");
    const octopus = await repo.git("rev-parse", "HEAD");

    const { error, exitCode } = await verifyFailure(repo, ["--base", "main"]);

    expect(exitCode).toBe(1);
    expect(error._tag).toBe("VerifyOctopusMerge");
    expect(error.message).toContain(`merge ${short(octopus)} joins 3 parents`);
    expect(error.hint).toContain("ari verify --base main");
  });

  test("fails a merge on git older than 2.36", async () => {
    await requireTask();
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await moveMain();
    await repo.git("merge", "--quiet", "--no-edit", "main");

    const result = await ari(repo, ["verify", "--base", "main", "--json"], { env: { PATH: oldGit() } });
    const { error } = JSON.parse(result.stdout) as { error: { _tag: string; message: string } };

    expect(result.exitCode).toBe(1);
    expect(error._tag).toBe("VerifyGitTooOld");
    expect(error.message).toContain("git 2.35.1 cannot show what merge");
    expect(error.message).toContain("ari verify needs git 2.36 or later while requireTask is true at main");
  });

  test("fails when the configuration at <ref> cannot be read", async () => {
    editConfig(repo, (config) => {
      config.requireTask = "yes";
    });
    await repo.commitAll("a broken configuration");
    await repo.git("checkout", "--quiet", "-b", "feature");
    editConfig(repo, (config) => {
      config.requireTask = true;
    });
    await repo.commitAll("repair the configuration");

    const { error, exitCode } = await verifyFailure(repo, ["--base", "main"]);

    expect(exitCode).toBe(1);
    expect(error._tag).toBe("VerifyRefConfigInvalid");
    expect(error.message).toContain("the configuration at main cannot be read: ");
  });

  test("reads only requireTask and decisions at <ref>, so a key that this ari rejects there does not block", async () => {
    editConfig(repo, (config) => {
      config.requireTask = true;
      config.agents = { local: { command: ["local-agent", "{prompt}"], model: "gpt 5 mini", modelFlag: "--model" } };
    });
    await repo.commitAll("a configuration that an older ari accepted");
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    editConfig(repo, (config) => {
      config.agents = { local: { command: ["local-agent", "{prompt}"], model: "gpt-5-mini", modelFlag: "--model" } };
    });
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

describe("the policy comes from <ref>", () => {
  test("lists nothing when <ref> does not require a task, also when HEAD does", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await sneak();

    expect((await verifyIn(repo, ["--base", "main"])).report.uncovered).toEqual([]);

    await requireTask();
    await sneak("docs/more.md");
    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.uncovered).toEqual([]);
    expect(configPaths(report)).toEqual([CONFIG]);
    expect(exitCode).toBe(0);
  });
});

describe("plain ari verify over the unpushed commits", () => {
  test("lists a change committed with --no-verify after the finishing commit", async () => {
    await requireTask();
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { finish } = await finishedTask(repo, sourceTask());
    const sneaked = await sneak();
    const planted = await sneak("docs/planted.md", plantedNames(finish));

    const { exitCode, report } = await verifyIn(repo, []);
    const text = await ari(repo, ["verify"]);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ failed: [], mode: "local", ref: null });
    expect(changesOf(report, sneaked)).toEqual([SNEAKED]);
    expect(changesOf(report, planted)).toEqual([...plantedNames(finish), "docs/planted.md"]);
    expect(text.stdout).toContain(
      `uncovered ${short(sneaked)} ${SNEAKED}: no task's scope and window covers it (requireTask is true at the pushed commits that the unpushed ones build on)`,
    );
  });

  test("leaves out the commits of a pushed upstream that the branch merged", async () => {
    await requireTask();
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await repo.git("push", "--quiet", "origin", "feature");
    await repo.git("checkout", "--quiet", "main");
    editConfig(repo, (config) => {
      config.checkTimeoutSeconds = 120;
    });
    repo.write("config/bot.json", "{}\n");
    await repo.git("add", "--all");
    await repo.git("commit", "--quiet", "--no-verify", "--message", "pushed by someone else");
    await repo.git("push", "--quiet", "origin", "main");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-edit", "origin/main");

    const { exitCode, report } = await verifyIn(repo, []);

    expect(report.uncovered).toEqual([]);
    expect(report.configChanges).toEqual([]);
    expect(exitCode).toBe(0);
  });

  test("lists an unpushed configuration change", async () => {
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    editConfig(repo, (config) => {
      config.checkTimeoutSeconds = 120;
    });
    await repo.commitAll("a configuration change");

    const { exitCode, report } = await verifyIn(repo, []);

    expect(configPaths(report)).toEqual([CONFIG]);
    expect(exitCode).toBe(0);
  });

  test("lists an unpushed merge that drops a pushed configuration change", async () => {
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());
    await repo.git("push", "--quiet", "origin", "feature");
    await repo.git("checkout", "--quiet", "main");
    editConfig(repo, (config) => {
      config.checkTimeoutSeconds = 120;
    });
    await repo.commitAll("a stricter configuration");
    await repo.git("push", "--quiet", "origin", "main");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-commit", "--no-ff", "origin/main");
    await repo.git("checkout", "HEAD", "--", CONFIG);
    await repo.git("commit", "--quiet", "--no-verify", "--message", "merge main and keep the old configuration");

    const { report } = await verifyIn(repo, []);

    expect(configPaths(report)).toEqual([CONFIG]);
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

  test("reads requireTask at the fork, not in an unpushed commit", async () => {
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    await requireTask();
    await finishedTask(repo, sourceTask());
    await sneak();

    const { exitCode, report } = await verifyIn(repo, []);

    expect(report.uncovered).toEqual([]);
    expect(configPaths(report)).toEqual([CONFIG]);
    expect(exitCode).toBe(0);
  });
});

describe("a deleted done task beside a file name that imitates git's log output", () => {
  test("fails --all and --base when the erasing commit also deletes .ari/tasks/\\u0001.json", async () => {
    const before = await repo.git("rev-parse", "HEAD");
    repo.write(PLANTED_RECORD, "{}\n");
    await repo.commitAll("plant a record name");
    const { id } = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    for (const path of [recordPath(id), contractPath(id), PLANTED_RECORD]) rmSync(join(repo.root, path));
    repo.write(LOCKED_FILE, TAMPERED);
    const erase = await repo.commitAll("erase the task");

    for (const mode of [["--all"], ["--base", before]]) {
      const { exitCode, report } = await verifyIn(repo, mode);

      expect(exitCode, mode.join(" ")).toBe(1);
      expect(report.failed, mode.join(" ")).toEqual([id]);
      expect(entryOf(report, id).problems, mode.join(" ")).toEqual([deletedProblem(id, erase)]);
    }
  });
});

describe("the verify report", () => {
  test("has the same keys in every mode", async () => {
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask());

    for (const argv of [["--base", "main"], ["--all"], []]) {
      const { report } = await verifyIn(repo, argv);
      expect(Object.keys(report).sort()).toEqual(REPORT_KEYS);
    }
  });
});

describe("the run queue under requireTask", () => {
  test("fails an integration whose task branch carries a commit that no task covers", async () => {
    queueAgent(repo, SNEAK_AFTER_OWN_DONE);
    editConfig(repo, (config) => {
      config.requireTask = true;
    });
    await repo.commitAll("agent and requireTask");
    await readyTasks(repo, [basicContract("a")]);
    const launch = await repo.git("rev-parse", "HEAD");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    const task = taskOf(result.report, "a");
    expect(task.outcome).toBe("integration");
    const sneaked = await repo.git("rev-parse", "ari/task/a");
    expect(task.reason).toContain(`uncovered: ${short(sneaked)} docs/sneak.md`);
    expect(await branchHead(repo)).toBe(launch);
  });

  test("fails the integration of a task branch that holds an octopus merge and goes on with the next task", async () => {
    queueAgent(repo, OCTOPUS_AFTER_OWN_DONE);
    editConfig(repo, (config) => {
      config.requireTask = true;
    });
    await repo.commitAll("agent and requireTask");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    expect(await repo.git("rev-list", "--min-parents=3", "ari/integration")).toBe("");
    expect(taskOf(result.report, "a")).toMatchObject({ outcome: "integration" });
    expect(taskOf(result.report, "a").reason).toMatch(
      /^verify cannot judge the combined tree of ari\/integration: merge [0-9a-f]{12} joins 3 parents/,
    );
    expect(taskOf(result.report, "a").reason).toContain("Merge the branches one at a time");
    expect(taskOf(result.report, "a").reason).toMatch(/reproduce it with 'ari verify --base [0-9a-f]{40}' in /);
    expect(taskOf(result.report, "b")).toMatchObject({ outcome: "integrated" });
  });
});
