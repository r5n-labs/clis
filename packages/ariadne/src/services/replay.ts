import { matchesAny } from "../domain/glob";
import type { CheckEvidence, CheckExpectation, CheckSpec, Task } from "../domain/types";
import { type CommandSpec, runSpecs, type StageExpectation } from "./evidence";
import { changedFilesSince, resolveCommit } from "./repo";
import { listKnowledge, outsideAri, readConfig, listTasks as storedTasks } from "./store";

export type CheckRun = {
  name: string;
  command: string;
  expect: StageExpectation;
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  outputTail: string;
};
export type ReplayedTask = { task: string; ok: boolean; checks: CheckRun[]; knowledge: string[] };
export type ReplayReport = {
  since: string;
  commit: string;
  changed: number;
  tasks: ReplayedTask[];
  regressed: string[];
};
export type ReplayOptions = { since?: string };

export const DEFAULT_REPLAY_SINCE = "HEAD~1";

const UNRECORDED_EXPECTATIONS: Readonly<Record<CheckExpectation, StageExpectation>> = {
  fail: "fail",
  pass: "pass",
  regression: "pass",
};

export async function replay(root: string, options: ReplayOptions = {}): Promise<ReplayReport> {
  const config = readConfig(root);
  const since = options.since ?? DEFAULT_REPLAY_SINCE;
  const commit = await resolveCommit(root, since);
  const changed = outsideAri(await changedFilesSince(root, commit));
  const { tasks } = storedTasks(root, config);
  const affected = tasks.filter(
    (task) => task.record.status === "done" && changed.some((path) => matchesAny(path, task.contract.scope)),
  );
  const entries = listKnowledge(root);
  const replayed: ReplayedTask[] = [];
  for (const task of affected) {
    const checks = await rerunChecks(root, task);
    const knowledge = entries.filter((entry) => entry.sources.includes(task.contract.id)).map((entry) => entry.id);
    replayed.push({ checks, knowledge, ok: checks.every((check) => check.ok), task: task.contract.id });
  }
  return {
    changed: changed.length,
    commit,
    regressed: replayed.filter((task) => !task.ok).map((task) => task.task),
    since,
    tasks: replayed,
  };
}

export function checkRun(evidence: CheckEvidence): CheckRun {
  return {
    command: evidence.command,
    exitCode: evidence.exitCode,
    expect: evidence.expect,
    name: evidence.name,
    ok: evidence.ok,
    outputTail: evidence.outputTail,
    timedOut: evidence.timedOut,
  };
}

async function rerunChecks(root: string, task: Task): Promise<CheckRun[]> {
  const runs: CheckRun[] = [];
  for (const check of task.contract.checks) {
    const [evidence] = await runSpecs([specOf(check)], finalExpectation(task, check), root);
    if (evidence !== undefined) runs.push(checkRun(evidence));
  }
  return runs;
}

function finalExpectation(task: Task, check: CheckSpec): StageExpectation {
  const recorded = task.record.evidence.at(-1)?.gates.flatMap((gate) => gate.checks) ?? [];
  return recorded.findLast((evidence) => evidence.name === check.name)?.expect ?? UNRECORDED_EXPECTATIONS[check.expect];
}

function specOf(check: CheckSpec): CommandSpec {
  return { name: check.name, run: check.run, timeoutSeconds: check.timeoutSeconds };
}
