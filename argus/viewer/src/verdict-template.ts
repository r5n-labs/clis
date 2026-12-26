const SUBMISSION_VERSION = 2;
export const REVIEW_PROTOCOL = "argus-handoff-v1";

export function verdictTemplate(snapshotId: string, reviewIds: string[]) {
  return {
    version: SUBMISSION_VERSION,
    snapshotId,
    reviewer: { model: "unknown", promptVersion: REVIEW_PROTOCOL },
    verdicts: reviewIds.map((reviewId) => ({ reviewId, verdict: "", rationale: "", evidence: [] })),
  };
}
