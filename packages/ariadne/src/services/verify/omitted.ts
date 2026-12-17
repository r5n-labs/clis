import type { GateKind, Stage, Task } from "../../domain/types";
import { DONE } from "./context";
import { type References, stageOf } from "./reference";

const RECOMPUTED_KINDS: readonly GateKind[] = [
  "criteria",
  "artifact",
  "approval",
  "review",
  "regression",
  "command",
  "tests-unchanged",
];

export function omittedGateProblems(task: Task, references: References): string[] {
  const { exact, pack, pairs } = references;
  const [first] = pairs;
  if (exact !== null || first === undefined) return [];
  const { evidence, status } = task.record;
  const passed = status === DONE ? first.pack.stages.map((stage) => stage.name) : evidence.map((entry) => entry.stage);
  return [...new Set(passed)].flatMap((stage) =>
    RECOMPUTED_KINDS.flatMap((kind) => {
      const defined = Math.min(...pairs.map((pair) => countOf(stageOf(pair, stage), kind)));
      const recorded = evidence
        .filter((entry) => entry.stage === stage)
        .flatMap((entry) => entry.gates)
        .filter((gate) => gate.gate === kind && gate.ok).length;
      if (recorded >= defined) return [];
      return [
        `the evidence of stage "${stage}" lacks a passed ${kind} gate that the pack "${pack}" defines at every commit that verify reads`,
      ];
    }),
  );
}

function countOf(stage: Stage | null, kind: GateKind): number {
  return stage === null ? 0 : stage.gates.filter((gate) => gate.kind === kind).length;
}
