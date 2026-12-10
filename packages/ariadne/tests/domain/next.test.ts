import { describe, expect, test } from "bun:test";
import { type InvalidTask, type NextInput, nextAction, startableTasks } from "../../src/domain/next";
import { availablePacks } from "../../src/domain/packs";
import { newRecord } from "../../src/domain/record";
import type { Contract, Task, TaskRecord, TaskStatus } from "../../src/domain/types";

const AT = "2026-11-29T10:00:00.000Z";
const PACKS = availablePacks([]);

function task(
  id: string,
  status: TaskStatus,
  options: { contract?: Partial<Contract>; depends?: string[]; pack?: string; record?: Partial<TaskRecord> } = {},
): Task {
  return {
    contract: {
      body: "",
      budget: { attempts: 3 },
      checks: [{ expect: "pass", name: "works", run: "true", timeoutSeconds: 300 }],
      criteria: [{ checks: ["works"], id: "AC-1", text: "It works" }],
      depends: options.depends ?? [],
      id,
      invariants: [],
      lock: [],
      pack: options.pack ?? "basic",
      scope: ["src/**"],
      title: `Title of ${id}`,
      ...options.contract,
    },
    record: { ...newRecord(id, AT), status, ...options.record },
  };
}

function input(
  tasks: Task[],
  active: string | null = null,
  options: { claimed?: string[]; invalid?: InvalidTask[]; uncoveredLocks?: [string, string][] } = {},
): NextInput {
  return {
    active: active === null ? null : { since: AT, task: active },
    claimed: new Set(options.claimed ?? []),
    invalid: options.invalid ?? [],
    packs: PACKS,
    tasks,
    uncoveredLocks: new Map(options.uncoveredLocks ?? []),
  };
}

describe("nextAction", () => {
  test("continues the active task with its stage instruction", () => {
    const tasks = [task("login", "active", { pack: "sdlc", record: { stage: 0 } }), task("aaa", "ready")];

    expect(nextAction(input(tasks, "login"))).toEqual({
      action: "continue",
      commands: ["ari check", "ari done"],
      instruction: "Write the design to .ari/designs/login.md, then ask a human to approve it.",
      stage: "design",
      task: "login",
    });
  });

  test("asks for an answer to this worktree's blocked task", () => {
    const tasks = [task("login", "blocked", { pack: "tdd", record: { question: "Which API?", stage: 1 } })];

    expect(nextAction(input(tasks, "login"))).toEqual({
      action: "resolve",
      commands: ['ari approve login --answer "<answer>"'],
      instruction: "A person must answer: Which API?",
      stage: "green",
      task: "login",
    });
  });

  test("ignores blocked and active tasks that other worktrees hold", () => {
    const tasks = [task("aaa", "blocked"), task("bbb", "active"), task("ccc", "ready")];

    expect(nextAction(input(tasks, null, { claimed: ["aaa", "bbb"] })).task).toBe("ccc");
  });

  test("offers to adopt an active or blocked task that no worktree holds", () => {
    const tasks = [task("aaa", "ready"), task("login", "blocked", { pack: "tdd", record: { stage: 1 } })];

    expect(nextAction(input(tasks))).toEqual({
      action: "start",
      commands: ["ari task login --start"],
      instruction: 'Task "Title of login" is blocked, but no worktree holds it; adopt it here.',
      stage: "green",
      task: "login",
    });
  });

  test("skips ready tasks that another worktree has started", () => {
    const tasks = [task("alpha", "ready"), task("beta", "ready")];

    expect(nextAction(input(tasks, null, { claimed: ["alpha"] })).task).toBe("beta");
    expect(nextAction(input(tasks, null, { claimed: ["alpha", "beta"] })).action).toBe("new");
  });

  test("asks to fix an invalid contract or a dependency deadlock before completing drafts", () => {
    const tasks = [
      task("xray", "ready", { depends: ["yankee"] }),
      task("yankee", "ready", { depends: ["xray"] }),
      task("zulu", "ready", { depends: ["gone"] }),
      task("draft", "draft"),
    ];
    const invalid = [
      { hint: "Fix the front matter of .ari/tasks/broken.md", id: "broken", problem: "Invalid contract" },
    ];

    expect(nextAction(input(tasks, null, { invalid }))).toEqual({
      action: "fix",
      commands: ["ari next"],
      instruction: "Invalid contract. Fix the front matter of .ari/tasks/broken.md",
      stage: null,
      task: "broken",
    });
    expect(nextAction(input(tasks))).toMatchObject({
      action: "fix",
      instruction: "depends forms a cycle: xray -> yankee -> xray. Remove one of these dependencies",
      task: "xray",
    });
    expect(nextAction(input(tasks.slice(2)))).toMatchObject({
      action: "fix",
      instruction: 'depends names the unknown task "gone". Fix the depends of .ari/tasks/zulu.md',
      task: "zulu",
    });
  });

  test("asks to fix a ready task whose contract can no longer start, and never offers to start it", () => {
    const tasks = [
      task("alpha", "ready", { contract: { criteria: [] } }),
      task("beta", "ready", { pack: "gone" }),
      task("draft", "draft"),
    ];

    expect(nextAction(input([...tasks, task("zulu", "ready")])).task).toBe("zulu");
    expect(nextAction(input(tasks))).toEqual({
      action: "fix",
      commands: ["ari next"],
      instruction:
        'The contract can no longer start: criteria must list at least one criterion for pack "basic". Fix .ari/tasks/alpha.md',
      stage: null,
      task: "alpha",
    });
  });

  test("an adoptable task whose pack changed under it asks for a fix and stops no other task", () => {
    const orphans = [
      task("lost", "active", { pack: "gone" }),
      task("past", "blocked", { pack: "basic", record: { stage: 4 } }),
    ];

    expect(nextAction(input([...orphans, task("tidy", "active")]))).toMatchObject({ action: "start", task: "tidy" });
    expect(nextAction(input([...orphans, task("zulu", "ready")]))).toMatchObject({ action: "start", task: "zulu" });
    expect(nextAction(input(orphans))).toMatchObject({
      action: "fix",
      instruction: 'Unknown pack "gone" in task "lost". Fix the contract\'s pack',
      task: "lost",
    });
    expect(nextAction(input(orphans.slice(1)))).toMatchObject({
      action: "fix",
      instruction:
        'Task "past" is at stage 4, but pack "basic" has 1. Restore the stages of pack "basic" in .ari/packs/basic.yaml',
      task: "past",
    });
  });

  test("starts the shallowest ready task whose dependencies are done, then by id", () => {
    const tasks = [
      task("api", "done"),
      task("alpha", "ready", { depends: ["api"] }),
      task("waiting", "ready", { depends: ["schema"] }),
      task("schema", "draft"),
      task("zulu", "ready"),
      task("missing-dependency", "ready", { depends: ["nowhere"] }),
    ];

    expect(nextAction(input(tasks))).toEqual({
      action: "start",
      commands: ["ari task zulu --start"],
      instruction: 'Start "Title of zulu".',
      stage: "implement",
      task: "zulu",
    });
    expect(nextAction(input(tasks.filter((candidate) => candidate.contract.id !== "zulu"))).task).toBe("alpha");
  });

  test("falls back to the first draft, then to a new task", () => {
    const drafts = [task("zeta", "draft"), task("beta", "draft"), task("done", "done")];

    expect(nextAction(input(drafts))).toEqual({
      action: "ready",
      commands: ["ari task beta --start"],
      instruction: 'Complete the contract of "Title of beta", then start it; starting marks it ready first.',
      stage: null,
      task: "beta",
    });
    expect(nextAction(input([task("done", "done")]))).toEqual({
      action: "new",
      commands: ['ari task --new "<title>"'],
      instruction: "Create a task and write its contract: scope, criteria and checks.",
      stage: null,
      task: null,
    });
  });

  test("skips a stale pointer to a finished task", () => {
    const tasks = [task("old", "done"), task("next", "ready")];

    expect(nextAction(input(tasks, "old")).task).toBe("next");
    expect(nextAction(input(tasks, "deleted")).task).toBe("next");
  });

  test("gives the same answer for any task order", () => {
    const tasks = [
      task("c", "ready", { depends: ["a"] }),
      task("a", "done"),
      task("d", "ready", { depends: ["c"] }),
      task("b", "ready", { depends: ["a"] }),
    ];
    const reversed = [...tasks].reverse();

    expect(nextAction(input(reversed))).toEqual(nextAction(input(tasks)));
    expect(nextAction(input(tasks)).task).toBe("b");
  });

  test("names a fix for the held task when its pack is unknown", () => {
    expect(nextAction(input([task("login", "active", { pack: "gone" })], "login"))).toEqual({
      action: "fix",
      commands: ["ari next"],
      instruction: `Unknown pack "gone" in task "login". Fix the contract's pack`,
      stage: null,
      task: "login",
    });
  });
});

describe("startableTasks", () => {
  test("orders candidates by dependency depth, then id, and leaves out those with unfinished dependencies", () => {
    const tasks = [
      task("a", "done"),
      task("b", "ready", { depends: ["a"] }),
      task("c", "ready"),
      task("d", "ready", { depends: ["e"] }),
      task("e", "ready"),
    ];

    expect(startableTasks(tasks, tasks.slice(1)).map((candidate) => candidate.contract.id)).toEqual(["c", "e", "b"]);
  });

  test("returns nothing when no candidate can start", () => {
    const tasks = [task("a", "ready", { depends: ["b"] }), task("b", "draft")];

    expect(startableTasks(tasks, [tasks[0] as Task])).toEqual([]);
  });
});
