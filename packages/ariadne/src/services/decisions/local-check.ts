import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { acceptCommand, answerCommand } from "../../domain/commands";
import type { Approval, AriConfig, DecisionKind, TaskRecord } from "../../domain/types";
import { approvalIndex, backingOf, backingReason, judgedDecisions, lastAmendedBefore, type Verifier } from "./backing";
import { inForceOf, startIndex } from "./payload";
import { type DecisionPolicy, decisionPolicy } from "./policy";
import { verifySignature } from "./verify-signature";

export type LocalDecisions = { root: string; config: AriConfig; record: TaskRecord };

type CheckedKind = Exclude<DecisionKind, "stage">;

const DECIDE_AGAIN: Record<CheckedKind, (id: string) => string> = { answer: answerCommand, contract: acceptCommand };

export async function countedApprovals(
  local: LocalDecisions,
  approvals: readonly Approval[],
): Promise<Approval[] | null> {
  const { record } = local;
  const policy = await decisionPolicy(local.root, local.config, record);
  if (!policy.required) return null;
  const verify = verifierOf(policy);
  const lastAmended = lastAmendedBefore(record.history, record.history.length);
  const inForce = inForceOf(record);
  const counted: Approval[] = [];
  for (const approval of approvals) {
    const index = approvalIndex(record, approval);
    if (index <= lastAmended) continue;
    const backing = await backingOf(record, index, "stage", verify, { approval, inForce });
    if (backing.problem === null) counted.push(approval);
  }
  return counted;
}

export async function requireSignedDecisions(local: LocalDecisions): Promise<void> {
  const { record } = local;
  const policy = await decisionPolicy(local.root, local.config, record);
  if (!policy.required) return;
  const verify = verifierOf(policy);
  const started = startIndex(record.history);
  const decisions = await judgedDecisions(record, ({ index, kind }, inForce) =>
    backingOf(record, index, kind, verify, { inForce }),
  );
  for (const { backing, event, index, kind } of decisions) {
    if (index <= started || kind === "stage" || backing.problem === null) continue;
    throw new Exit(
      `the ${kind} decision of "${record.id}" at ${event.at} carries no valid signature, but decisions.signing is required by ${policy.label}: ${backingReason(backing.problem)}`,
      `Restore .ari/tasks/${record.id}.json from git, and have a person make the decision again with '${DECIDE_AGAIN[kind](record.id)}'`,
      FAILURE_EXIT_CODE,
      { tag: "DecisionUnsigned" },
    );
  }
}

function verifierOf(policy: DecisionPolicy): Verifier {
  return (entry) => verifySignature({ allowedSigners: policy.signers, entry, where: policy.label });
}
