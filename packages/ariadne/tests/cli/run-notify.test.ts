import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { designWriter, featureContract, PASS_VERDICT, standInReviewer } from "../helpers/run";
import {
  appendingNotifier,
  eventsFile,
  noOutcomes,
  notifyEvents,
  runEvents,
  setNotify,
  taskEvents,
} from "../helpers/run-notify";
import {
  basicContract,
  type QueueTask,
  queueAgent,
  readyTasks,
  runAll,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";
import { waitFor } from "../helpers/workers";

const SIGTERM_EXIT_CODE = 143;
const AGENT_POLLS = 600;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function notified(entry: QueueTask) {
  const { action, design, id, outcome, reason, stage, worktree } = entry;
  return { action, design, id, outcome, reason, stage, worktree };
}

function holdUntilReleased(started: string): string {
  return `: > '${marker(started)}'; n=0; until [ -e '${marker("release")}' ] || [ $n -ge ${AGENT_POLLS} ]; do sleep 0.1; n=$((n+1)); done`;
}

async function divergedTaskBranch(id: string): Promise<void> {
  await repo.git("switch", "--quiet", "-c", `ari/task/${id}`);
  await repo.commitAll(`work on ${id} outside the run`);
  await repo.git("switch", "--quiet", "main");
}

describe("ari run --all with run.notify", () => {
  test("announces a waiting design with the person's action, an integrated task before the next turn and a skipped task, then the run's end, and only the end when nothing changed", async () => {
    queueAgent(
      repo,
      [
        'case "$id" in',
        `  d) case "$1" in *"Current stage: design."*) ${designWriter('"$id"')} ;; *) ${WRITE_OWN_FILE} ;; esac ;;`,
        `  e) if grep -q '"id":"d"' '${eventsFile(repo)}'; then : > '${marker("e-saw-d")}'; fi; ${WRITE_OWN_FILE} ;;`,
        `  *) ${WRITE_OWN_FILE} ;;`,
        "esac",
      ].join("\n"),
    );
    standInReviewer(repo, `echo '${PASS_VERDICT}'`);
    setNotify(repo, { command: appendingNotifier(repo) });
    await repo.commitAll("agents");
    await readyTasks(repo, [featureContract({ scope: ["d/**"], title: "d" }), basicContract("e"), basicContract("s")]);
    await divergedTaskBranch("s");

    const first = await runAll(repo);

    expect(first.exitCode).toBe(1);
    expect(taskOf(first.report, "s").outcome).toBe("skipped");
    const events = notifyEvents(repo);
    expect(taskEvents(events)).toEqual([
      notified(taskOf(first.report, "d")),
      notified(taskOf(first.report, "e")),
      notified(taskOf(first.report, "s")),
    ]);
    expect(taskEvents(events)[0]).toMatchObject({
      action: { command: "ari approve d", cwd: worktreeOf(repo, "d") },
      design: ".ari/designs/d.md",
      outcome: "waiting",
      stage: "design",
      worktree: worktreeOf(repo, "d"),
    });
    for (const event of events) {
      expect(event).toMatchObject({ branch: "ari/integration", root: repo.root, run: first.report.run, version: 1 });
    }
    expect(taskEvents(events)[2]).toMatchObject({ action: null, outcome: "skipped", stage: null, worktree: null });
    expect(events.map((event) => event.kind)).toEqual(["task", "task", "task", "run"]);
    expect(events[0]?.summary).toBeNull();
    expect(events[3]).toMatchObject({
      summary: {
        outcomes: { ...noOutcomes(), integrated: 1, skipped: 1, waiting: 1 },
        reason: null,
        state: "finished",
      },
      task: null,
    });
    expect(existsSync(marker("e-saw-d"))).toBe(true);

    const second = await runAll(repo);

    const added = notifyEvents(repo).slice(events.length);
    expect(added).toEqual([
      {
        branch: "ari/integration",
        kind: "run",
        root: repo.root,
        run: second.report.run,
        summary: { outcomes: { ...noOutcomes(), skipped: 1, waiting: 1 }, reason: null, state: "finished" },
        task: null,
        version: 1,
      },
    ]);
  });

  test("announces a task that the recovery at run start finds blocked", async () => {
    queueAgent(repo, `ari task g --block "Which API?"; ${holdUntilReleased("g-started")}`);
    setNotify(repo, { command: appendingNotifier(repo) });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("g")]);
    const crashed = spawnAri(repo, ["run", "--all", "--json"]);
    await waitFor(() => existsSync(marker("g-started")), "the agent of g");
    crashed.kill("SIGKILL");
    await crashed.exited;
    expect(notifyEvents(repo)).toEqual([]);

    const { report } = await runAll(repo);

    const events = notifyEvents(repo);
    expect(events.map((event) => event.kind)).toEqual(["task", "run"]);
    expect(taskEvents(events)).toEqual([notified(taskOf(report, "g"))]);
    expect(taskEvents(events)[0]).toMatchObject({
      action: { command: 'ari approve g --answer "<answer>"', cwd: worktreeOf(repo, "g") },
      outcome: "blocked",
      reason: "Which API?",
    });
    expect(runEvents(events)[0]?.summary).toMatchObject({
      outcomes: { ...noOutcomes(), blocked: 1 },
      state: "finished",
    });
  });

  test("sends no run event for an interrupted run", async () => {
    queueAgent(
      repo,
      ['case "$id" in', `  a) ${WRITE_OWN_FILE} ;;`, `  *) ${holdUntilReleased("b-started")} ;;`, "esac"].join("\n"),
    );
    setNotify(repo, { command: appendingNotifier(repo) });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);
    const run = spawnAri(repo, ["run", "--all", "--json"]);
    await waitFor(() => existsSync(marker("b-started")), "the agent of b");

    run.kill("SIGTERM");

    expect(await run.exited).toBe(SIGTERM_EXIT_CODE);
    const events = notifyEvents(repo);
    expect(taskEvents(events).map((task) => [task.id, task.outcome])).toEqual([["a", "integrated"]]);
    expect(runEvents(events)).toEqual([]);
  });
});

describe("the documentation of run.notify", () => {
  const PACKAGE = join(import.meta.dir, "..", "..");
  const read = (path: string): string => readFileSync(join(PACKAGE, path), "utf8");
  const EVENT_FIELDS = ["version", "kind", "run", "root", "branch", "task", "summary", "outcomes", "state", "reason"];
  const TASK_FIELDS = ["id", "outcome", "stage", "action", "worktree", "design"];

  test("the reference names the key, every event field, the send points and the log", () => {
    const reference = read("docs/reference.md");
    for (const text of ["`run.notify`", "`run.notify.env`", "`run.notify.timeoutSeconds`", "notify.log"]) {
      expect(reference).toContain(text);
    }
    for (const field of [...EVENT_FIELDS, ...TASK_FIELDS]) expect(reference).toContain(`\`${field}\``);
    expect(reference).toContain("#### Notifications");
  });

  test("the design notes and the security policy say what an event carries and that the trust record pins it", () => {
    const design = read("docs/design.md");
    const security = readFileSync(join(PACKAGE, "..", "..", "SECURITY.md"), "utf8");
    for (const text of [design, security]) {
      expect(text).toContain("run.notify");
      expect(text).toContain("notify.log");
      expect(text).toContain("untrusted");
    }
    expect(security).toContain("`run.setup`, `run.notify`");
  });
});
