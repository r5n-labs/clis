import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waitForRecordedGroup } from "../helpers/agent-group";
import { ari, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { PASS_VERDICT } from "../helpers/run";
import {
  EXIT_KEYS,
  LAUNCH_KEYS,
  type LedgerLine,
  ledgerAgent,
  ledgerReviewer,
  logsDirectory,
  modeOf,
  PRIVATE_DIRECTORY,
  PRIVATE_FILE,
  rawTurns,
  reviewedContract,
  SETTLED_KEYS,
  turnsDirectory,
  turnsOf,
  turnsPath,
} from "../helpers/run-ledger";
import { readyTasks, runAll, taskOf, WRITE_OWN_FILE, worktreeOf } from "../helpers/run-queue";

const POLL_MS = 50;
const POLLS = 600;
const SIGKILL = 9;
const SEALED = 0o000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));
const children: Bun.Subprocess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill(SIGKILL);
});

function marker(name: string): string {
  return join(repo.parent, name);
}

async function waitFor(condition: () => boolean, what: string): Promise<void> {
  for (let poll = 0; poll < POLLS; poll++) {
    if (condition()) return;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function shape(lines: readonly LedgerLine[]): string[] {
  return lines.map((line) => `${line.type}:${String(line.role ?? "-")}:${String(line.n ?? line.turn)}`);
}

describe("the turns file of a run", () => {
  test("records every task turn and review agent, the agent's own ari done included, in order", async () => {
    const agent = ledgerAgent(repo, `${WRITE_OWN_FILE}; if [ "$id" = b ]; then ari done >/dev/null 2>&1; fi`);
    ledgerReviewer(repo);
    await repo.commitAll("agents");
    await readyTasks(repo, [reviewedContract("a"), reviewedContract("b")]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    const { run } = result.report;
    expect(agent.seen().map((entry) => entry.run)).toEqual([run, run]);
    const path = turnsPath(repo, run);
    expect(modeOf(path)).toBe(PRIVATE_FILE);
    expect(modeOf(turnsDirectory(repo))).toBe(PRIVATE_DIRECTORY);
    const raw = rawTurns(repo, run);
    expect(raw.every((line) => line.value !== null)).toBe(true);
    for (const { value } of raw) {
      expect(value).toMatchObject({ run, v: 1 });
      expect(typeof value?.at).toBe("string");
      expect(["a", "b"]).toContain(String(value?.task));
    }

    expect(shape(turnsOf(repo, run, "a"))).toEqual([
      "launch:task:1",
      "exit:task:1",
      "launch:review:2",
      "exit:review:2",
      "settled:-:1",
    ]);
    expect(shape(turnsOf(repo, run, "b"))).toEqual([
      "launch:task:1",
      "launch:review:2",
      "exit:review:2",
      "exit:task:1",
      "settled:-:1",
    ]);
    for (const id of ["a", "b"]) {
      const [launch, ...rest] = turnsOf(repo, run, id);
      const exit = rest.find((line) => line.type === "exit" && line.role === "task");
      const review = rest.find((line) => line.type === "launch");
      const settled = rest.at(-1);
      expect(Object.keys(launch ?? {}).sort()).toEqual(LAUNCH_KEYS);
      expect(launch).toMatchObject({
        attempts: 0,
        cwd: worktreeOf(repo, id),
        n: 1,
        role: "task",
        stage: "implement",
        turn: null,
        type: "launch",
      });
      expect(launch?.command).toContain("{prompt}");
      expect(launch?.log).toBe(join(logsDirectory(repo, run), `${id}-1.log`));
      expect(Object.keys(exit ?? {}).sort()).toEqual(EXIT_KEYS);
      expect(exit).toMatchObject({
        error: null,
        exitCode: 0,
        interrupted: false,
        n: 1,
        signal: null,
        timedOut: false,
        truncated: false,
        usage: null,
      });
      expect(typeof exit?.pid).toBe("number");
      expect(exit?.pgid).toBe(exit?.pid);
      expect(typeof exit?.durationMs).toBe("number");
      expect(typeof exit?.outputBytes).toBe("number");
      expect(review).toMatchObject({ n: 2, role: "review", turn: 1 });
      expect(review?.log).toBe(join(logsDirectory(repo, run), `${id}-2-review.log`));
      expect(Object.keys(settled ?? {}).sort()).toEqual(SETTLED_KEYS);
      expect(settled).toMatchObject({ failing: [], fault: null, outcome: "done", turn: 1 });
      expect(typeof settled?.tree).toBe("string");
      expect(typeof settled?.attempts).toBe("number");
    }
    expect(readFileSync(path, "utf8")).not.toContain("Current stage");
  });

  test("ends a partial line that an agent left before it appends the next record", async () => {
    const append = `printf '{"v":1,"broken' >> "$(git rev-parse --path-format=absolute --git-common-dir)/ari/run/turns/$ARI_RUN.jsonl"`;
    ledgerAgent(repo, `${WRITE_OWN_FILE}; ${append}`);
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("c", { pack: "basic" })]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    const raw = rawTurns(repo, result.report.run);
    const broken = raw.findIndex((line) => line.value === null);
    expect(raw[broken]?.text).toBe('{"v":1,"broken');
    expect(raw.slice(broken + 1).every((line) => line.value !== null)).toBe(true);
    expect(shape(raw.slice(broken + 1).map((line) => line.value as LedgerLine))).toEqual([
      "exit:task:1",
      "settled:-:1",
    ]);
  });

  test("records a plain ari run --task under the run id its agent saw", async () => {
    const agent = ledgerAgent(repo, "mkdir -p d && echo done > d/file.txt");
    await repo.commitAll("agent");
    const [id = ""] = await readyTasks(repo, [reviewedContract("d", { pack: "basic" })]);

    const result = await ari(repo, ["run", "--task", id, "--json"]);

    expect(result.exitCode).toBe(0);
    const [seen] = agent.seen();
    expect(seen?.cwd).toBe(repo.root);
    const run = seen?.run ?? "";
    expect(shape(turnsOf(repo, run, id))).toEqual(["launch:task:1", "exit:task:1", "settled:-:1"]);
    expect(turnsOf(repo, run, id)[0]?.cwd).toBe(repo.root);
  });

  test("leaves an open launch after SIGKILL that the next run reports as interruptedLog", async () => {
    const release = marker("release");
    const script = `if [ "$id" = a ] && [ ! -e '${marker("a.slept")}' ]; then echo $$ > '${marker("a.leader")}'; : > '${marker("a.slept")}'; until [ -e '${release}' ]; do sleep 0.1; done; fi; ${WRITE_OWN_FILE}`;
    ledgerAgent(repo, script);
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("a", { pack: "basic" })]);
    const child = spawnAri(repo, ["run", "--all", "--json"]);
    children.push(child);
    await waitFor(() => existsSync(marker("a.slept")), "the sleeping agent");
    await waitForRecordedGroup(repo, "a", marker("a.leader"), [child.pid]);
    child.kill(SIGKILL);
    await child.exited;
    const [killedRun = ""] = readdirSync(turnsDirectory(repo)).map((name) => name.replace(/\.jsonl$/, ""));
    const open = turnsOf(repo, killedRun, "a");
    expect(shape(open)).toEqual(["launch:task:1"]);
    await readyTasks(repo, [reviewedContract("b", { pack: "basic" })]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    expect(taskOf(result.report, "a")).toMatchObject({ interruptedLog: open[0]?.log, outcome: "integrated" });
    expect(taskOf(result.report, "b")).toMatchObject({ interruptedLog: null, outcome: "integrated" });
    expect(turnsOf(repo, killedRun)).toEqual(open);
  });
});

describe("ari done inside a run", () => {
  const RUN = "20261209T120000000Z";

  function writeOpenLaunch(task: string): string {
    const path = turnsPath(repo, RUN);
    const line = {
      agent: "worker",
      at: "2026-12-09T12:00:00.000Z",
      attempts: 0,
      command: ["{prompt}"],
      cwd: repo.root,
      log: "x",
      model: null,
      n: 1,
      role: "task",
      run: RUN,
      stage: "implement",
      task,
      turn: null,
      type: "launch",
      v: 1,
    };
    mkdirSync(turnsDirectory(repo), { recursive: true });
    writeFileSync(path, `${JSON.stringify(line)}\n`);
    return path;
  }

  test.each([
    ["a value that is not a run id", "../x"],
    ["a run without an open task turn", RUN],
  ])("records nothing for %s", async (_name, value) => {
    ledgerAgent(repo, WRITE_OWN_FILE);
    ledgerReviewer(repo);
    await repo.commitAll("agents");
    const [id = ""] = await readyTasks(repo, [reviewedContract("e")]);
    expect((await ari(repo, ["task", id, "--start"])).exitCode).toBe(0);
    repo.write("e/file.txt", "done\n");
    const closed = writeOpenLaunch("other");
    const before = readFileSync(closed, "utf8");

    const result = await ari(repo, ["done", "--json"], { env: { ARI_RUN: value } });

    expect(JSON.parse(result.stdout).outcome).toBe("done");
    expect(readdirSync(turnsDirectory(repo))).toEqual([`${RUN}.jsonl`]);
    expect(readFileSync(closed, "utf8")).toBe(before);
    expect(existsSync(logsDirectory(repo))).toBe(false);
  });

  test.skipIf(process.getuid?.() === 0)(
    "records nothing and still settles when the turns file cannot be read",
    async () => {
      ledgerAgent(repo, WRITE_OWN_FILE);
      ledgerReviewer(repo);
      await repo.commitAll("agents");
      const [id = ""] = await readyTasks(repo, [reviewedContract("u")]);
      expect((await ari(repo, ["task", id, "--start"])).exitCode).toBe(0);
      repo.write("u/file.txt", "done\n");
      const path = writeOpenLaunch(id);
      const before = readFileSync(path, "utf8");
      chmodSync(path, SEALED);

      const result = await ari(repo, ["done", "--json"], { env: { ARI_RUN: RUN } }).finally(() =>
        chmodSync(path, PRIVATE_FILE),
      );

      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout).outcome).toBe("done");
      expect(readFileSync(path, "utf8")).toBe(before);
      expect(existsSync(logsDirectory(repo))).toBe(false);
    },
  );

  test("starts no review agent and records the failure when its log cannot be opened", async () => {
    const started = marker("reviewer-started");
    ledgerAgent(repo, WRITE_OWN_FILE);
    ledgerReviewer(repo, `touch '${started}'; echo '${PASS_VERDICT}'`);
    await repo.commitAll("agents");
    const [id = ""] = await readyTasks(repo, [reviewedContract("g")]);
    expect((await ari(repo, ["task", id, "--start"])).exitCode).toBe(0);
    repo.write("g/file.txt", "done\n");
    writeOpenLaunch(id);
    const taken = join(logsDirectory(repo, RUN), `${id}-2-review.log`);
    mkdirSync(taken, { recursive: true });

    const result = await ari(repo, ["done", "--json"], { env: { ARI_RUN: RUN } });

    expect(existsSync(started)).toBe(false);
    expect(JSON.stringify(JSON.parse(result.stdout))).toContain(taken);
    const review = turnsOf(repo, RUN, id).filter((line) => line.role === "review");
    expect(review.map((line) => line.type)).toEqual(["launch", "exit"]);
    expect(review[1]).toMatchObject({ exitCode: null, n: 2, pgid: null, pid: null });
    expect(String(review[1]?.error)).toContain("EEXIST");
  });
});
