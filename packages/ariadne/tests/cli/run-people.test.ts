import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { TaskRecord } from "../../src/domain/types";
import { unwrapped } from "../helpers/approve-prompt";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import { designWriter, featureContract, PASS_VERDICT, standInReviewer } from "../helpers/run";
import {
  basicContract,
  gitShim,
  type QueueAgent,
  queueAgent,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  worktreeOf,
} from "../helpers/run-queue";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

const AGENT_SCRIPT = [
  'case "$id" in',
  `  g) ari task g --block "Which API?" ;;`,
  `  *) case "$1" in *"Current stage: design."*) ${designWriter('"$id"')} ;; *) mkdir -p "$id" && echo done > "$id/file.txt" ;; esac ;;`,
  "esac",
].join("\n");

function digest(directory: string): Record<string, string> {
  const entries = readdirSync(directory, { recursive: true })
    .map(String)
    .filter((entry) => !entry.startsWith(".git"));
  return Object.fromEntries(
    entries
      .map((entry) => join(directory, entry))
      .filter((path) => statSync(path).isFile())
      .map((path) => [relative(directory, path), createHash("sha256").update(readFileSync(path)).digest("hex")]),
  );
}

function launchFiles(): Record<string, string> {
  const worktrees = `${relative(repo.root, dirname(worktreeOf(repo, "d")))}/`;
  return Object.fromEntries(Object.entries(digest(repo.root)).filter(([path]) => !path.startsWith(worktrees)));
}

function approvalsOf(id: string): TaskRecord["approvals"] {
  const path = join(worktreeOf(repo, id), ".ari", "tasks", `${id}.json`);
  return (JSON.parse(readFileSync(path, "utf8")) as TaskRecord).approvals;
}

function checkRuns(fixture: TestRepo): number {
  const log = join(fixture.parent, "d-checks.log");
  return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).length : 0;
}

async function peopleFixture(): Promise<QueueAgent> {
  const agent = queueAgent(repo, AGENT_SCRIPT);
  standInReviewer(repo, `echo '${PASS_VERDICT}'`);
  await repo.commitAll("agents");
  const check = `ls d/file.txt && echo run >> '${join(repo.parent, "d-checks.log")}'`;
  await readyTasks(repo, [
    featureContract({ checks: { feature: { run: check } }, scope: ["d/**"], title: "d" }),
    basicContract("e"),
    basicContract("f", { depends: ["d"] }),
    basicContract("g"),
  ]);
  return agent;
}

function promptsFor(agent: QueueAgent, id: string): string[] {
  const turns = agent.turns();
  return agent.prompts().filter((_, index) => turns[index]?.cwd === worktreeOf(repo, id));
}

describe("ari run --all with tasks that wait for people", () => {
  test("goes on past a waiting design, a blocked task and a dependant, names each person action and resumes after the approval", async () => {
    const agent = await peopleFixture();
    const launch = await repo.git("rev-parse", "HEAD");

    const first = await runAll(repo);

    expect(first.exitCode).toBe(1);
    const { report } = first;
    expect(taskOf(report, "e").outcome).toBe("integrated");
    expect(taskOf(report, "d")).toMatchObject({
      action: { command: "ari approve d", cwd: worktreeOf(repo, "d") },
      design: ".ari/designs/d.md",
      outcome: "waiting",
      stage: "design",
    });
    expect(taskOf(report, "g")).toMatchObject({
      action: { command: 'ari approve g --answer "<answer>"', cwd: worktreeOf(repo, "g") },
      outcome: "blocked",
    });
    expect(taskOf(report, "g").reason).toContain("Which API?");
    expect(report.waitingOn).toEqual([{ dependsOn: ["d"], id: "f" }]);

    const text = await ari(repo, ["run", "--report"]);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain(`In ${worktreeOf(repo, "d")}: ari approve d`);
    expect(text.stdout).toContain(
      "wait for a person: cd into the task worktree, then approve with the command shown under each task.",
    );
    expect(text.stdout.trimEnd().split("\n").at(-1)).toBe(
      "Merge ari/integration into your branch when you want its work; ari never pushes.",
    );

    const before = launchFiles();
    expect(Object.keys(before)).toContain("README.md");
    const approved = await ari(repo, ["approve", "d"]);
    expect(approved.exitCode).toBe(0);
    expect(unwrapped(approved.stderr)).toContain(unwrapped(`Worktree ${worktreeOf(repo, "d")}`));
    expect(launchFiles()).toEqual(before);
    expect(approvalsOf("d")).toEqual([expect.objectContaining({ stage: "design" })]);
    const designPrompts = promptsFor(agent, "d").filter((prompt) => prompt.includes("Current stage: design.")).length;
    const checksBefore = checkRuns(repo);
    const shim = gitShim(repo);

    const second = await runAll(repo, { env: shimmedEnv(repo, shim) });

    expect(promptsFor(agent, "d").filter((prompt) => prompt.includes("Current stage: design.")).length).toBe(
      designPrompts,
    );
    expect(taskOf(second.report, "d").outcome).toBe("integrated");
    expect(taskOf(second.report, "f").outcome).toBe("integrated");
    expect(second.report.tasks.map((task) => task.id).filter((id) => id !== "g")).toEqual(["d", "f"]);
    expect(
      shim.calls().some((call) => call.cwd === worktreeOf(repo, "d") && call.args.includes("rebase --quiet --onto")),
    ).toBe(true);
    expect(checkRuns(repo) - checksBefore).toBe(3);
    const tip = await repo.git("rev-parse", "ari/integration");
    expect(await repo.git("log", "--format=%s", `${launch}..${tip}`)).toBe(["f", "d", "e"].join("\n"));
    expect(JSON.parse(await repo.git("show", `${tip}~1:.ari/tasks/d.json`)).attempts).toBe(0);
    const g = await ariJson<{ task: { record: { status: string; attempts: number } } }>(repo, ["task", "g"], {
      cwd: worktreeOf(repo, "g"),
    });
    expect(g.task.record).toMatchObject({ attempts: 0, status: "blocked" });
    expect(taskOf(second.report, "g").outcome).toBe("blocked");
  });
});
