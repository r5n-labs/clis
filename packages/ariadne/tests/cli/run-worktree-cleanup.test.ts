import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { waitForRecordedGroup } from "../helpers/agent-group";
import { spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  type GitShim,
  gitShim,
  type QueueAgent,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";
import { waitFor } from "../helpers/workers";

const RUN_TIMEOUT_MS = 240_000;
const QUESTION = "Which API?";
const VOLUME = "volume";
const TREES = `${VOLUME}/trees`;
const WORKTREE_LINE = "worktree ";
const AWAY_RUNS = 2;
const SIGKILL = 9;
const LONG_SLEEP_SECONDS = 120;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));
const started: number[] = [];

afterEach(() => {
  for (const pid of started.splice(0)) {
    if (alive(pid)) process.kill(pid, SIGKILL);
  }
});

function marker(name: string): string {
  return join(repo.parent, name);
}

async function waitingAgent(before: string): Promise<QueueAgent> {
  const first = marker("first-turn");
  const agent = queueAgent(
    repo,
    `if [ ! -e '${first}' ]; then : > '${first}'; ${before} echo $$ > '${marker("leader")}'; until [ -e '${marker("release")}' ]; do sleep 0.1; done; exit 0; fi; ${WRITE_OWN_FILE}`,
  );
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("a")]);
  return agent;
}

async function killedRun(): Promise<number> {
  const child = spawnAri(repo, ["run", "--all", "--json"]);
  await waitFor(() => existsSync(marker("leader")), "the first agent turn");
  const leader = await waitForRecordedGroup(repo, "a", marker("leader"), [child.pid]);
  child.kill(SIGKILL);
  await child.exited;
  started.push(leader);
  expect(alive(leader)).toBe(true);
  return leader;
}

async function blockingTaskA(): Promise<void> {
  const blocked = marker("blocked");
  queueAgent(
    repo,
    `if [ "$id" = a ] && [ ! -e '${blocked}' ]; then : > '${blocked}'; ari task a --block "${QUESTION}"; exit 0; fi; ${WRITE_OWN_FILE}`,
  );
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("a")]);
}

function onVolume(): void {
  repo.write(".gitignore", `/${VOLUME}/\n`);
  editConfig(repo, (config) => {
    config.run = { worktrees: TREES };
  });
}

async function registered(): Promise<string[]> {
  const listing = await repo.git("worktree", "list", "--porcelain");
  return listing
    .split("\n")
    .filter((line) => line.startsWith(WORKTREE_LINE))
    .map((line) => line.slice(WORKTREE_LINE.length));
}

function worktreeCalls(shim: GitShim, verbs: readonly string[]): string[] {
  return shim
    .calls()
    .map((call) => call.args)
    .filter((args) => verbs.some((verb) => args.includes(`worktree ${verb}`)));
}

describe("the clean-up of a task worktree whose directory is gone", () => {
  test(
    "starts the task afresh after a person deletes its worktree, without pruning another missing worktree",
    async () => {
      await blockingTaskA();
      const userWorktree = join(repo.parent, "user-wt");
      await repo.git("worktree", "add", "--quiet", "-b", "user-work", userWorktree);
      expect(taskOf((await runAll(repo)).report, "a").outcome).toBe("blocked");
      rmSync(worktreeOf(repo, "a"), { force: true, recursive: true });
      renameSync(userWorktree, join(repo.parent, "user-wt-away"));
      const shim = gitShim(repo);

      const second = await runAll(repo, { env: shimmedEnv(repo, shim) });

      expect(taskOf(second.report, "a")).toMatchObject({ outcome: "integrated", reason: null });
      expect(worktreeCalls(shim, ["prune"])).toEqual([]);
      const listed = await registered();
      expect(listed).toContain(userWorktree);
      expect(listed).not.toContain(worktreeOf(repo, "a"));
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "keeps the lease and creates nothing while the worktrees location is missing, and resumes once it is back",
    async () => {
      onVolume();
      await blockingTaskA();
      const location = join(repo.root, TREES);
      const worktree = join(location, "a");
      expect(taskOf((await runAll(repo)).report, "a").outcome).toBe("blocked");
      renameSync(join(repo.root, VOLUME), join(repo.parent, "volume-away"));
      await readyTasks(repo, [basicContract("b")]);
      const shim = gitShim(repo);

      for (let pass = 0; pass < AWAY_RUNS; pass++) {
        const away = await runAll(repo, { env: shimmedEnv(repo, shim) });

        expect(away.report.state).toBe("finished");
        expect(readLeaseFile(repo, "a")).toMatchObject({ action: null, state: "skipped", worktree });
        const kept = away.report.kept.find((entry) => entry.worktree === worktree);
        expect(kept?.reason).toContain(`the worktree location ${location} is missing`);
        expect(kept?.reason).toContain("if the location is on a volume that is not mounted, mount it again");
        expect(kept?.reason).toContain(
          `remove the registration with 'git worktree remove ${worktree}' in ${repo.root}`,
        );
        expect(taskOf(away.report, "a")).toMatchObject({ action: null, outcome: "skipped" });
        const b = taskOf(away.report, "b");
        expect(b.outcome).toBe("skipped");
        expect(b.reason).toContain(`the worktree location ${location} is missing while git still lists the worktree`);
        expect(b.reason).toContain(worktree);
        expect(existsSync(join(repo.root, VOLUME))).toBe(false);
        expect(await registered()).toContain(worktree);
      }
      expect(worktreeCalls(shim, ["remove", "prune"])).toEqual([]);
      renameSync(join(repo.parent, "volume-away"), join(repo.root, VOLUME));

      const back = await runAll(repo);

      expect(taskOf(back.report, "a")).toMatchObject({
        action: { command: 'ari approve a --answer "<answer>"', cwd: worktree },
        outcome: "blocked",
        reason: QUESTION,
      });
      expect(taskOf(back.report, "b").outcome).toBe("integrated");
      expect(back.report.kept.find((entry) => entry.worktree === worktree)).toBeUndefined();
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "starts the task afresh once a person removes the registration of a worktree whose location is missing",
    async () => {
      onVolume();
      await blockingTaskA();
      const worktree = join(repo.root, TREES, "a");
      expect(taskOf((await runAll(repo)).report, "a").outcome).toBe("blocked");
      renameSync(join(repo.root, VOLUME), join(repo.parent, "volume-away"));
      await repo.git("worktree", "remove", worktree);

      const next = await runAll(repo);

      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(next.report.kept).toEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "judges a location reached through a symbolic link whose volume is away, and skips a start it cannot create",
    async () => {
      const volume = join(repo.parent, VOLUME);
      const link = join(repo.parent, "link");
      mkdirSync(volume);
      symlinkSync(volume, link);
      editConfig(repo, (config) => {
        config.run = { worktrees: join(link, "trees") };
      });
      await blockingTaskA();
      const temporary = join(repo.parent, "tmp");
      mkdirSync(temporary);
      const env = { TMPDIR: temporary };
      const worktree = join(volume, "trees", "a");
      expect(taskOf((await runAll(repo, { env })).report, "a")).toMatchObject({ outcome: "blocked", worktree });
      renameSync(volume, join(repo.parent, "volume-away"));
      await readyTasks(repo, [basicContract("b")]);

      const away = await runAll(repo, { env });

      expect(away.report.state).toBe("finished");
      expect(readLeaseFile(repo, "a")).toMatchObject({ state: "skipped", worktree });
      expect(taskOf(away.report, "b").reason).toContain(
        `the worktree location ${join(link, "trees")} is missing while git still lists the worktree ${worktree} in it`,
      );
      await repo.git("worktree", "remove", worktree);

      const removed = await runAll(repo, { env });

      expect(removed.report.state).toBe("finished");
      for (const id of ["a", "b"]) {
        expect(taskOf(removed.report, id)).toMatchObject({ outcome: "skipped" });
        expect(taskOf(removed.report, id).reason).toContain(
          `the worktree location ${join(link, "trees")} cannot be created`,
        );
      }
      expect(existsSync(volume)).toBe(false);
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
    },
    RUN_TIMEOUT_MS,
  );
});

describe("the clean-up of a deleted worktree whose agent group outlived a killed run", () => {
  test(
    "stops the proven group before the task starts afresh, so only one agent runs at a time",
    async () => {
      const agent = await waitingAgent("");
      const leader = await killedRun();
      rmSync(worktreeOf(repo, "a"), { force: true, recursive: true });

      const next = await runAll(repo);

      expect(alive(leader)).toBe(false);
      expect(next.report.recovered.map((entry) => entry.kind)).toContain("agent-stopped");
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(2);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "leaves the lease and the registration while a member of the group lives, and goes on once it is empty",
    async () => {
      const member = marker("member");
      const agent = await waitingAgent(`sleep ${LONG_SLEEP_SECONDS} & echo $! > '${member}';`);
      const leader = await killedRun();
      process.kill(leader, SIGKILL);
      await waitFor(() => !alive(leader), "the leader to die");
      const memberPid = Number(readFileSync(member, "utf8").trim());
      started.push(memberPid);
      const worktree = worktreeOf(repo, "a");
      rmSync(worktree, { force: true, recursive: true });

      const held = await runAll(repo);

      expect(taskOf(held.report, "a")).toMatchObject({ outcome: "leftover" });
      expect(taskOf(held.report, "a").reason).toContain(`pgrep -l -g ${leader}`);
      expect(alive(memberPid)).toBe(true);
      expect(await registered()).toContain(worktree);
      expect(agent.turns()).toHaveLength(1);

      process.kill(memberPid, SIGKILL);
      await waitFor(() => !alive(memberPid), "the member to die");
      const later = await runAll(repo);

      expect(taskOf(later.report, "a").outcome).toBe("integrated");
      expect(agent.turns()).toHaveLength(2);
    },
    RUN_TIMEOUT_MS,
  );
});
