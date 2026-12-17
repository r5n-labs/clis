import type {
  Approval,
  CheckEvidence,
  GateKind,
  GateResult,
  HistoryEvent,
  StageEvidence,
  TaskRecord,
} from "../../src/domain/types";
import type { AttestedGate } from "../../src/services/verify";
import { startedTask } from "./cli";
import type { TestRepo } from "./git-repo";
import type { ContractFields } from "./tasks";
import { recordPath, rewriteRecord } from "./verify";

export type Extras = { approvals?: Approval[]; events?: HistoryEvent[] };

export const FORGED_AT = "2026-12-01T00:00:00.000Z";
export const APPROVER = "Ari Tester";
export const LONG_DESIGN = `# Design\n\n${"The change is designed with care and every step is explained. ".repeat(6)}\n`;
export const NOT_TRUSTED = "the configuration is not trusted here; set ARI_TRUST_CONFIG=1 in CI to recompute it";

const ZERO_TREE = "0".repeat(40);
const ZERO_OUTPUT = "0".repeat(64);
const FAILED_EXIT_CODE = 1;

export function passedCheck(name: string, command: string, expect: CheckEvidence["expect"] = "pass"): CheckEvidence {
  return {
    command,
    durationMs: 1,
    exitCode: expect === "pass" ? 0 : FAILED_EXIT_CODE,
    expect,
    name,
    ok: true,
    outputSha256: ZERO_OUTPUT,
    outputTail: "",
    timedOut: false,
  };
}

export function passedGate(
  gate: GateKind,
  summary = `the ${gate} gate passed`,
  checks: readonly CheckEvidence[] = [],
): GateResult {
  return { checks: [...checks], details: [], gate, ok: true, summary };
}

export function stageEvidence(stage: string, gates: readonly GateResult[]): StageEvidence {
  return { at: FORGED_AT, gates: [...gates], stage, testHashes: {}, treeHash: ZERO_TREE };
}

export function checksGate(check: string, expect: CheckEvidence["expect"] = "pass"): GateResult {
  return passedGate("checks", "1 of 1 check passed", [passedCheck("works", check, expect)]);
}

export function implementGates(check: string): GateResult[] {
  return [checksGate(check), passedGate("invariants"), passedGate("scope"), passedGate("locked")];
}

export function sdlcEvidence(check: string, review: GateResult = passedGate("review")): StageEvidence[] {
  return [
    stageEvidence("design", [passedGate("artifact"), passedGate("approval")]),
    stageEvidence("implement", [passedGate("criteria"), ...implementGates(check)]),
    stageEvidence("review", [review, ...implementGates(check)]),
  ];
}

export function approvalOf(stage: string, at = FORGED_AT): Approval {
  return { artifactHashes: {}, at, by: APPROVER, stage, treeHash: ZERO_TREE };
}

export function approvedEvent(stage: string, at = FORGED_AT): HistoryEvent {
  return { at, by: APPROVER, detail: null, stage, type: "approved" };
}

export function approvedStages(...stages: string[]): Required<Extras> {
  return { approvals: stages.map((stage) => approvalOf(stage)), events: stages.map((stage) => approvedEvent(stage)) };
}

export function forgeDone(root: string, id: string, evidence: readonly StageEvidence[], extras: Extras = {}): void {
  rewriteRecord(root, id, (record) => {
    record.status = "done";
    record.stage = evidence.length - 1;
    record.evidence = [...evidence];
    record.approvals = extras.approvals ?? [];
    record.history = [...record.history, ...(extras.events ?? [])];
  });
}

export async function forgedTask(
  repo: TestRepo,
  fields: ContractFields,
  files: Record<string, string>,
  forge: (id: string) => void,
): Promise<string> {
  const id = await startedTask(repo, fields);
  await repo.commitAll(`start ${id}`);
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  forge(id);
  return id;
}

export function recordOf(repo: TestRepo, id: string): TaskRecord {
  return JSON.parse(repo.read(recordPath(id))) as TaskRecord;
}

export function attested(gate: GateKind, stage: string, reason: string): AttestedGate {
  return { gate, reason, stage };
}

export function attestedApprovals(record: TaskRecord): AttestedGate[] {
  return record.approvals.map((approval) =>
    attested(
      approval.stage === "review" ? "review" : "approval",
      approval.stage,
      `approved by ${approval.by} at ${approval.at}; the approval is not signed`,
    ),
  );
}
