import { PROMPT_PLACEHOLDER } from "../../domain/agents-config";
import { reviewSummary } from "../../domain/outcomes";
import type { GateResult, Task } from "../../domain/types";
import { type AgentInvocation, agentArgv } from "../agent-process";
import { treeHash } from "../repo";
import { RECORD_GLOB } from "../store";

const STANDS_HEAD = "the tree has not changed since the review at ";
const STANDS_TAIL = "; that verdict stands";

export async function storedReview(
  root: string,
  task: Task,
  stage: string,
  reviewer: AgentInvocation,
): Promise<GateResult | null> {
  const { history, lastFailure } = task.record;
  if (lastFailure === null || lastFailure.stage !== stage) return null;
  const stored = lastFailure.gates.find((gate) => gate.gate === "review" && !gate.ok);
  const [evidence, ...more] = stored?.checks ?? [];
  if (stored === undefined || evidence === undefined || more.length > 0) return null;
  if (stored.summary !== reviewSummary(reviewer.name, "failed")) return null;
  if (evidence.timedOut || evidence.exitCode !== 0) return null;
  if (evidence.command !== agentArgv(reviewer, PROMPT_PLACEHOLDER).join(" ")) return null;
  if (history.some((event) => event.at > lastFailure.at)) return null;
  if ((await treeHash(root, [RECORD_GLOB])) !== lastFailure.treeHash) return null;
  const earlier = stored.details.find(isStandsDetail);
  const reviewedAt = earlier === undefined ? lastFailure.at : earlier.slice(STANDS_HEAD.length, -STANDS_TAIL.length);
  const details = [...stored.details.filter((detail) => !isStandsDetail(detail)), standsDetail(reviewedAt)];
  return { ...stored, details };
}

function standsDetail(at: string): string {
  return `${STANDS_HEAD}${at}${STANDS_TAIL}`;
}

function isStandsDetail(detail: string): boolean {
  return detail.startsWith(STANDS_HEAD) && detail.endsWith(STANDS_TAIL);
}
