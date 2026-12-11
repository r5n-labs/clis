import { newRecord } from "../../src/domain/record";
import type { Contract, Task, TaskStatus } from "../../src/domain/types";
import { AT, type ContractFields } from "./tasks";

export type PriorityFields = ContractFields & { priority?: string; labels?: string[] };

export type TaskOptions = { contract?: Partial<Contract>; depends?: string[] };

export function domainTask(id: string, status: TaskStatus, options: TaskOptions = {}): Task {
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
      pack: "basic",
      scope: ["src/**"],
      title: `Title of ${id}`,
      ...options.contract,
    },
    record: { ...newRecord(id, AT), status },
  };
}

export function ids(tasks: readonly Task[]): string[] {
  return tasks.map((task) => task.contract.id);
}
