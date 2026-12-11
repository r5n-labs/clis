import { Exit } from "@r5n/cli-core";
import { answerCommand, NEW_TASK_COMMAND, startCommand } from "./commands";
import { compareStrings } from "./compare";
import { contractProblems } from "./contract";
import { cycleProblem, cycleThrough } from "./dependencies";
import { isWaiting, waitingInstruction } from "./outcomes";
import { stageInstruction } from "./packs";
import { effectivePriorities, priorityRank } from "./priority";
import type { ActivePointer, NextAction, Pack, Stage, Task, TaskStatus } from "./types";

export type InvalidTask = { id: string; problem: string; hint: string };

export type NextInput = {
  active: ActivePointer | null;
  tasks: readonly Task[];
  invalid: readonly InvalidTask[];
  claimed: ReadonlySet<string>;
  uncoveredLocks: ReadonlyMap<string, string>;
  packs: readonly Pack[];
};

type Problem = { id: string; instruction: string };
type StageProblem = { message: string; hint: string };

const CONTINUE_COMMANDS = ["ari check", "ari done"];
const FIX_COMMANDS = ["ari next"];
const OCCUPYING_STATUSES: readonly TaskStatus[] = ["active", "blocked"];

export function nextAction(input: NextInput): NextAction {
  const tasks = [...input.tasks].sort((left, right) => compareStrings(left.contract.id, right.contract.id));
  const pointed = input.active ? tasks.find((task) => task.contract.id === input.active?.task) : undefined;
  const held = pointed !== undefined && OCCUPYING_STATUSES.includes(pointed.record.status) ? pointed : undefined;
  const heldProblem = held === undefined ? null : stageProblem(held, input.packs);

  if (held !== undefined && heldProblem !== null) {
    return fixAction({ id: held.contract.id, instruction: `${heldProblem.message}. ${heldProblem.hint}` });
  }
  if (held?.record.status === "active") return activeAction(held, input.packs);
  if (held?.record.status === "blocked") return resolveAction(held, input.packs);

  const free = tasks.filter((task) => !input.claimed.has(task.contract.id));
  const orphans = free.filter((task) => OCCUPYING_STATUSES.includes(task.record.status));
  const orphan = orphans.find((task) => stageProblem(task, input.packs) === null);
  if (orphan) return adoptAction(orphan, input.packs);

  const broken = brokenContracts(free, input);
  const startable = startableTasks(
    tasks,
    free.filter((task) => !broken.has(task.contract.id)),
  )[0];
  if (startable) return startAction(startable, input.packs);

  const problem = firstProblem(tasks, free, input, broken);
  if (problem) return fixAction(problem);

  const draft = firstDraft(tasks);
  if (draft) return readyAction(draft);

  return {
    action: "new",
    commands: [NEW_TASK_COMMAND],
    instruction: "Create a task and write its contract: scope, criteria and checks.",
    stage: null,
    task: null,
  };
}

function activeAction(task: Task, packs: readonly Pack[]): NextAction {
  const stage = currentStage(task, packs);
  if (!isWaiting(task.record, stage.name)) return continueAction(task, stage);
  return {
    action: "wait",
    commands: [],
    instruction: waitingInstruction(task.contract.id, stage.name),
    stage: stage.name,
    task: task.contract.id,
  };
}

function continueAction(task: Task, stage: Stage): NextAction {
  return {
    action: "continue",
    commands: [...CONTINUE_COMMANDS],
    instruction: stageInstruction(stage, task.contract.id),
    stage: stage.name,
    task: task.contract.id,
  };
}

function resolveAction(task: Task, packs: readonly Pack[]): NextAction {
  const question = task.record.question ?? "the task was blocked without a recorded question";
  return {
    action: "resolve",
    commands: [answerCommand(task.contract.id, '"<answer>"')],
    instruction: `A person must answer: ${question}`,
    stage: currentStage(task, packs).name,
    task: task.contract.id,
  };
}

function adoptAction(task: Task, packs: readonly Pack[]): NextAction {
  return {
    action: "start",
    commands: [startCommand(task.contract.id)],
    instruction: `Task "${task.contract.title}" is ${task.record.status}, but no worktree holds it; adopt it here.`,
    stage: currentStage(task, packs).name,
    task: task.contract.id,
  };
}

function fixAction(problem: Problem): NextAction {
  return {
    action: "fix",
    commands: [...FIX_COMMANDS],
    instruction: problem.instruction,
    stage: null,
    task: problem.id,
  };
}

function startAction(task: Task, packs: readonly Pack[]): NextAction {
  const firstStage = packs.find((pack) => pack.name === task.contract.pack)?.stages[0];
  return {
    action: "start",
    commands: [startCommand(task.contract.id)],
    instruction: `Start "${task.contract.title}".`,
    stage: firstStage?.name ?? null,
    task: task.contract.id,
  };
}

function readyAction(task: Task): NextAction {
  return {
    action: "ready",
    commands: [startCommand(task.contract.id)],
    instruction: `Complete the contract of "${task.contract.title}", then start it; starting marks it ready first.`,
    stage: null,
    task: task.contract.id,
  };
}

function currentStage(task: Task, packs: readonly Pack[]): Stage {
  const problem = stageProblem(task, packs);
  if (problem !== null) throw new Exit(problem.message, problem.hint);
  const stage = packs.find((candidate) => candidate.name === task.contract.pack)?.stages[task.record.stage];
  if (stage) return stage;
  throw new Error(`Task "${task.contract.id}" has no stage ${task.record.stage}`);
}

function stageProblem(task: Task, packs: readonly Pack[]): StageProblem | null {
  const pack = packs.find((candidate) => candidate.name === task.contract.pack);
  if (!pack) {
    return {
      hint: "Fix the contract's pack",
      message: `Unknown pack "${task.contract.pack}" in task "${task.contract.id}"`,
    };
  }
  if (task.record.stage < pack.stages.length) return null;
  return {
    hint: `Restore the stages of pack "${pack.name}" in .ari/packs/${pack.name}.yaml`,
    message: `Task "${task.contract.id}" is at stage ${task.record.stage}, but pack "${pack.name}" has ${pack.stages.length}`,
  };
}

function brokenContracts(free: readonly Task[], { packs, uncoveredLocks }: NextInput): Map<string, string[]> {
  const ready = free.filter((task) => task.record.status === "ready");
  const problems = ready.map((task): [string, string[]] => {
    const glob = uncoveredLocks.get(task.contract.id);
    const uncovered =
      glob === undefined ? [] : [`lock glob ${JSON.stringify(glob)} matches no file that git tracks or would track`];
    return [task.contract.id, [...contractProblems(task.contract, packs), ...uncovered]];
  });
  return new Map(problems.filter(([, found]) => found.length > 0));
}

function firstProblem(
  tasks: readonly Task[],
  free: readonly Task[],
  { invalid, packs }: NextInput,
  broken: ReadonlyMap<string, readonly string[]>,
): Problem | undefined {
  const byId = new Map(tasks.map((task) => [task.contract.id, task]));
  const invalidIds = new Set(invalid.map((task) => task.id));
  const dependsOf = (id: string): readonly string[] => byId.get(id)?.contract.depends ?? [];
  const dependencyProblems = free
    .filter((task) => task.record.status === "ready")
    .flatMap((task): Problem[] => {
      const id = task.contract.id;
      const unknown = task.contract.depends.find((dependency) => !byId.has(dependency) && !invalidIds.has(dependency));
      if (unknown !== undefined) {
        return [
          { id, instruction: `depends names the unknown task "${unknown}". Fix the depends of .ari/tasks/${id}.md` },
        ];
      }
      const cycle = cycleThrough(id, dependsOf);
      return cycle ? [{ id, instruction: `${cycleProblem(cycle)}. Remove one of these dependencies` }] : [];
    });
  const contractFaults = [...broken].map(([id, problems]) => ({
    id,
    instruction: `The contract can no longer start: ${problems.join("; ")}. Fix .ari/tasks/${id}.md`,
  }));
  const orphanFaults = free
    .filter((task) => OCCUPYING_STATUSES.includes(task.record.status))
    .flatMap((task): Problem[] => {
      const problem = stageProblem(task, packs);
      return problem === null ? [] : [{ id: task.contract.id, instruction: `${problem.message}. ${problem.hint}` }];
    });
  const invalidProblems = invalid.map((task) => ({ id: task.id, instruction: `${task.problem}. ${task.hint}` }));
  return [...invalidProblems, ...orphanFaults, ...contractFaults, ...dependencyProblems].sort((left, right) =>
    compareStrings(left.id, right.id),
  )[0];
}

function firstDraft(tasks: readonly Task[]): Task | undefined {
  const rank = effectiveRank(tasks);
  return tasks
    .filter((task) => task.record.status === "draft")
    .sort(
      (left, right) =>
        rank(left.contract.id) - rank(right.contract.id) || compareStrings(left.contract.id, right.contract.id),
    )[0];
}

function effectiveRank(tasks: readonly Task[]): (id: string) => number {
  const effective = effectivePriorities(tasks);
  return (id) => priorityRank(effective(id));
}

export function startableTasks(tasks: readonly Task[], candidates: readonly Task[]): Task[] {
  const byId = new Map(tasks.map((task) => [task.contract.id, task]));
  const depths = new Map<string, number>();
  const depthOf = (id: string, visiting: ReadonlySet<string>): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const task = byId.get(id);
    if (!task || visiting.has(id)) return 0;
    const nested = new Set([...visiting, id]);
    const depth = Math.max(-1, ...task.contract.depends.map((dependency) => depthOf(dependency, nested))) + 1;
    depths.set(id, depth);
    return depth;
  };
  for (const task of tasks) depthOf(task.contract.id, new Set());

  const dependenciesDone = (task: Task): boolean =>
    task.contract.depends.every((dependency) => byId.get(dependency)?.record.status === "done");
  const rank = effectiveRank(tasks);

  return candidates
    .filter((task) => task.record.status === "ready" && dependenciesDone(task))
    .sort(
      (left, right) =>
        rank(left.contract.id) - rank(right.contract.id) ||
        (depths.get(left.contract.id) ?? 0) - (depths.get(right.contract.id) ?? 0) ||
        compareStrings(left.contract.id, right.contract.id),
    );
}
