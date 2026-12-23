import { selectChecks } from "../domain/contract";
import { changesAfterDone } from "../domain/record";
import type {
  CheckEvidence,
  CheckSpec,
  Contract,
  Gate,
  GateKind,
  GateResult,
  Pack,
  Stage,
  StageEvidence,
  Task,
} from "../domain/types";
import { plural } from "./evidence";
import type { GateReference } from "./finished-gates";

export type CheckKind = "checks" | "invariants";

type CommandLine = { name: string; command: string; expect: string };

const REPRODUCIBLE: readonly GateKind[] = ["checks", "invariants", "scope", "locked"];
const CHECK_KINDS: readonly CheckKind[] = ["checks", "invariants"];

export function evidenceProblems(task: Task, { exact, pack }: GateReference): string[] {
  if (pack === null) return [`the pack "${task.contract.pack}" is not a built-in or project pack`];
  const done = task.record.status === "done";
  const accepted = isAcceptedAfterDone(task);
  const frozen = done ? gatesHashProblems(task) : [];
  const failing = task.record.evidence.flatMap(failingGateProblems);
  if (!exact) return [...frozen, ...coverageProblems(task, pack, accepted), ...failing];
  const commands = done && !accepted ? finalCommandProblems(task, pack) : [];
  return [...frozen, ...structureProblems(task, pack), ...failing, ...commands];
}

export function reproducibleGates(task: Task, { exact }: GateReference, selecting: Pack | null): GateResult[] {
  const listed = exact
    ? (task.record.evidence.at(-1)?.gates ?? [])
    : REPRODUCIBLE.flatMap((kind) => lastGate(task, kind));
  const kinds = new Set(listed.map((gate) => gate.gate));
  const earlier = CHECK_KINDS.filter((kind) => !kinds.has(kind)).flatMap((kind) => lastGate(task, kind));
  const accepted = isAcceptedAfterDone(task);
  return [...listed, ...earlier].map((gate) => {
    if (!isCheckKind(gate.gate)) return gate;
    return {
      ...gate,
      checks: accepted ? acceptedChecks(task.contract, gate.gate, selecting) : checksToRerun(task, gate.gate),
    };
  });
}

function isAcceptedAfterDone(task: Task): boolean {
  return changesAfterDone(task.record).length > 0;
}

function acceptedChecks(contract: Contract, kind: CheckKind, pack: Pack | null): CheckEvidence[] {
  if (kind === "invariants") {
    return contract.invariants.map((run, index) => acceptedCheck(`invariants[${index}]`, run, "pass"));
  }
  const last = (pack?.stages.length ?? 0) - 1;
  const selections =
    pack === null
      ? [{ checks: selectChecks(contract, "expect:pass"), expect: "pass" as const, final: true }]
      : pack.stages.flatMap((stage, index) =>
          stage.gates.flatMap((gate) =>
            gate.kind === "checks"
              ? [{ checks: selectChecks(contract, gate.select), expect: gate.expect, final: index === last }]
              : [],
          ),
        );
  const expectations = new Map<string, { run: string; expect: "pass" | "fail" }>();
  const kept = new Set<string>();
  for (const { checks, expect, final } of selections) {
    for (const check of checks) {
      expectations.set(check.name, { expect, run: check.run });
      if (final || expect === "pass") kept.add(check.name);
    }
  }
  return [...expectations]
    .filter(([name]) => kept.has(name))
    .map(([name, { expect, run }]) => acceptedCheck(name, run, expect));
}

function acceptedCheck(name: string, command: string, expect: "pass" | "fail"): CheckEvidence {
  return {
    command,
    durationMs: 0,
    exitCode: null,
    expect,
    name,
    ok: true,
    outputSha256: "",
    outputTail: "",
    timedOut: false,
  };
}

function lastGate(task: Task, kind: GateKind): GateResult[] {
  return gatesOf(task, kind).slice(-1);
}

export function isCheckKind(kind: GateKind): kind is CheckKind {
  return CHECK_KINDS.some((candidate) => candidate === kind);
}

function checksToRerun(task: Task, kind: CheckKind): CheckEvidence[] {
  const recorded = gatesOf(task, kind).flatMap((gate) => gate.checks);
  const last = [...new Map(recorded.map((check) => [check.name, check])).values()];
  if (task.record.status !== "done") return last.filter((check) => check.expect === "pass");
  const final = new Set(finalGatesOf(task, kind).flatMap((gate) => gate.checks.map((check) => check.name)));
  const expectedToPass = new Set(recorded.filter((check) => check.expect === "pass").map((check) => check.name));
  return last.filter((check) => final.has(check.name) || expectedToPass.has(check.name));
}

function finalGatesOf(task: Task, kind: GateKind): GateResult[] {
  return (task.record.evidence.at(-1)?.gates ?? []).filter((gate) => gate.gate === kind);
}

function coverageProblems(task: Task, pack: Pack, accepted: boolean): string[] {
  const gates = pack.stages.flatMap((stage) => stage.gates);
  const kinds = REPRODUCIBLE.filter((kind) => gates.some((gate) => gate.kind === kind));
  const missing = kinds
    .filter((kind) => gatesOf(task, kind).length === 0)
    .map((kind) => `the record holds no ${kind} evidence, but pack "${pack.name}" runs that gate`);
  if (accepted) return missing;
  const required = new Set(gates.flatMap((gate) => requiredChecks(task.contract, gate)));
  const ran = passingChecks(gatesOf(task, "checks"));
  const unproven = [...required]
    .filter((check) => !ran.some((evidence) => evidence.name === check.name && evidence.command === check.run))
    .map((check) => `the record holds no evidence that ${check.name} (${JSON.stringify(check.run)}) passed`);
  const invariants = gatesOf(task, "invariants")
    .at(-1)
    ?.checks.map((check) => check.command);
  const changed =
    invariants === undefined || sameList(invariants, task.contract.invariants)
      ? []
      : [
          `the invariants evidence ran ${JSON.stringify(invariants)}, but the contract asks for ${JSON.stringify(task.contract.invariants)}`,
        ];
  return [...missing, ...unproven, ...changed];
}

function requiredChecks(contract: Contract, gate: Gate): CheckSpec[] {
  return gate.kind === "checks" && gate.expect === "pass" ? selectChecks(contract, gate.select) : [];
}

function gatesOf(task: Task, kind: GateKind): GateResult[] {
  return task.record.evidence.flatMap((entry) => entry.gates.filter((gate) => gate.gate === kind));
}

function passingChecks(gates: readonly GateResult[]): CheckEvidence[] {
  const checks = gates.flatMap((gate) => gate.checks).filter((check) => check.expect === "pass");
  return [...new Map(checks.map((check) => [commandText(check), check])).values()];
}

function gatesHashProblems(task: Task): string[] {
  return task.record.gatesHash === null ? ["the record has no frozen gates hash"] : [];
}

function structureProblems(task: Task, pack: Pack): string[] {
  const { record } = task;
  const expected = record.status === "done" ? pack.stages.length : record.stage;
  const count = record.evidence.length;
  const counted =
    count === expected
      ? []
      : [
          `the record holds evidence for ${count} ${plural(count, "stage", "stages")}, but pack "${pack.name}" expects ${expected} at this point`,
        ];
  return [...counted, ...record.evidence.flatMap((entry, index) => stageProblems(entry, pack, index))];
}

function stageProblems(entry: StageEvidence, pack: Pack, index: number): string[] {
  const stage = pack.stages[index];
  if (stage === undefined) return [];
  if (entry.stage !== stage.name) {
    return [
      `evidence ${index + 1} is for stage "${entry.stage}", but stage ${index + 1} of pack "${pack.name}" is "${stage.name}"`,
    ];
  }
  const recorded = entry.gates.map((gate) => gate.gate);
  const expected = stage.gates.map((gate) => gate.kind);
  if (sameList(recorded, expected)) return [];
  return [
    `the evidence of stage "${stage.name}" records the gates [${recorded.join(", ")}], but the pack runs [${expected.join(", ")}]`,
  ];
}

function failingGateProblems(entry: StageEvidence): string[] {
  return entry.gates
    .filter((gate) => !gate.ok || gate.checks.some((check) => !check.ok))
    .map((gate) => `the evidence of stage "${entry.stage}" records a failing ${gate.gate} gate`);
}

function finalCommandProblems(task: Task, pack: Pack): string[] {
  const index = task.record.evidence.length - 1;
  const evidence = task.record.evidence[index];
  const stage = pack.stages[index];
  if (evidence === undefined || stage === undefined || evidence.stage !== stage.name) return [];
  return evidence.gates.flatMap((gate, position) => gateCommandProblems(task.contract, stage, gate, position));
}

function gateCommandProblems(contract: Contract, stage: Stage, gate: GateResult, position: number): string[] {
  const definition = stage.gates[position];
  if (definition === undefined || definition.kind !== gate.gate) return [];
  const expected = expectedCommands(contract, definition);
  if (expected === null) return [];
  const recorded = gate.checks.map(recordedCommand);
  if (sameList(recorded.map(commandText), expected.map(commandText))) return [];
  return [
    `the ${gate.gate} evidence of stage "${stage.name}" ran ${describe(recorded)}, but the contract asks for ${describe(expected)}`,
  ];
}

function expectedCommands(contract: Contract, gate: Gate): CommandLine[] | null {
  switch (gate.kind) {
    case "checks":
      return selectChecks(contract, gate.select).map((check) => ({
        command: check.run,
        expect: gate.expect,
        name: check.name,
      }));
    case "invariants":
      return contract.invariants.map((run, index) => ({ command: run, expect: "pass", name: `invariants[${index}]` }));
    default:
      return null;
  }
}

function recordedCommand(check: CheckEvidence): CommandLine {
  return { command: check.command, expect: check.expect, name: check.name };
}

function commandText(line: CommandLine): string {
  return JSON.stringify([line.name, line.command, line.expect]);
}

function describe(lines: readonly CommandLine[]): string {
  if (lines.length === 0) return "nothing";
  return lines.map((line) => `${line.name} (${JSON.stringify(line.command)}, expect ${line.expect})`).join(", ");
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}
