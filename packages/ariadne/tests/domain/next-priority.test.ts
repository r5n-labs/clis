import { describe, expect, test } from "bun:test";
import { type NextInput, nextAction, startableTasks } from "../../src/domain/next";
import { availablePacks } from "../../src/domain/packs";
import type { Task } from "../../src/domain/types";
import { domainTask, ids } from "../helpers/priority";

const PACKS = availablePacks([]);

function input(tasks: Task[], claimed: string[] = []): NextInput {
  return { active: null, claimed: new Set(claimed), invalid: [], packs: PACKS, tasks, uncoveredLocks: new Map() };
}

describe("startableTasks with priorities", () => {
  test("sorts by effective priority, then dependency depth, then id", () => {
    const tasks = [
      domainTask("done-base", "done"),
      domainTask("a-normal", "ready"),
      domainTask("b-low", "ready", { contract: { priority: "low" } }),
      domainTask("c-high-deep", "ready", { contract: { priority: "high" }, depends: ["done-base"] }),
      domainTask("d-high", "ready", { contract: { priority: "high" } }),
      domainTask("z-critical", "ready", { contract: { priority: "critical" } }),
    ];

    expect(ids(startableTasks(tasks, tasks))).toEqual(["z-critical", "d-high", "c-high-deep", "a-normal", "b-low"]);
  });

  test("a low prerequisite of a critical ready task goes first", () => {
    const tasks = [
      domainTask("a-normal", "ready"),
      domainTask("m-high", "ready", { contract: { priority: "high" } }),
      domainTask("z-prerequisite", "ready", { contract: { priority: "low" } }),
      domainTask("zz-critical", "ready", { contract: { priority: "critical" }, depends: ["z-prerequisite"] }),
    ];

    expect(ids(startableTasks(tasks, tasks))).toEqual(["z-prerequisite", "m-high", "a-normal"]);
    expect(nextAction(input(tasks)).task).toBe("z-prerequisite");
  });
});

describe("nextAction with priorities", () => {
  test("starts a high task before a normal one whatever their ids", () => {
    const tasks = [domainTask("aaa", "ready"), domainTask("zzz", "ready", { contract: { priority: "high" } })];

    expect(nextAction(input(tasks))).toMatchObject({ action: "start", task: "zzz" });
  });

  test("the adopt step keeps id order whatever the priorities", () => {
    const tasks = [
      domainTask("aaa", "active", { contract: { priority: "low" } }),
      domainTask("zzz", "blocked", { contract: { priority: "critical" } }),
      domainTask("ready", "ready", { contract: { priority: "critical" } }),
    ];

    expect(nextAction(input(tasks))).toMatchObject({ action: "start", task: "aaa" });
  });

  test("the draft step sorts by effective priority, then id", () => {
    const tasks = [
      domainTask("a-draft", "draft"),
      domainTask("b-draft", "draft", { contract: { priority: "low" } }),
      domainTask("c-draft", "draft", { contract: { priority: "high" } }),
    ];
    expect(nextAction(input(tasks))).toMatchObject({ action: "ready", task: "c-draft" });

    const inherited = [
      ...tasks,
      domainTask("d-draft", "draft", { contract: { priority: "critical" }, depends: ["b-draft"] }),
    ];
    expect(nextAction(input(inherited))).toMatchObject({ action: "ready", task: "b-draft" });
  });

  test("without priorities the order stays dependency depth, then id", () => {
    const tasks = [
      domainTask("base", "done"),
      domainTask("a-deep", "ready", { depends: ["base"] }),
      domainTask("b-shallow", "ready"),
    ];

    expect(ids(startableTasks(tasks, tasks))).toEqual(["b-shallow", "a-deep"]);
  });
});
