import { readAnswers } from "./argus-answers";
import type { ArgusEvidence, ArgusEvidenceInput, ArgusVerdictSummary } from "./argus-evidence";
import { importAnswers } from "./argus-import";
import { requireUnchangedTree } from "./argus-state";

export type VerdictsRequest = {
  input: Pick<ArgusEvidenceInput, "argus" | "config" | "root" | "base">;
  found: ArgusEvidence;
  offered: ReadonlyMap<string, string>;
  written: unknown;
  clean: boolean;
  model: string | null;
  before: string;
};
export type VerdictsOutcome = { verdicts: ArgusVerdictSummary; warnings: string[] };

const UNCLEAN = "argus verdicts: the review did not finish cleanly, so no answer was sent";

export async function sendVerdicts(request: VerdictsRequest): Promise<VerdictsOutcome | null> {
  const { before, clean, found, input, model, offered, written } = request;
  const { offer } = found;
  if (offer === null) return null;
  const read = readAnswers(written, offered);
  const summary = {
    answered: read.answers.length,
    offered: offered.size,
    saved: 0,
    sent: 0,
    snapshotId: offer.snapshotId,
  };
  if (!clean)
    return { verdicts: summary, warnings: [...read.warnings, ...(read.answers.length === 0 ? [] : [UNCLEAN])] };
  const seconds = input.argus.timeoutSeconds ?? input.config.checkTimeoutSeconds;
  const sent = await importAnswers({ answers: read.answers, base: input.base, context: input, model, offer, seconds });
  if (sent.sent > 0) await requireUnchangedTree(input.root, before, "imported the verdicts");
  return {
    verdicts: { ...summary, saved: sent.saved, sent: sent.sent },
    warnings: [...read.warnings, ...sent.warnings],
  };
}
