export type SleepFacts = {
  journaled: readonly string[];
  activeBytes: number;
  maxBytes: number;
  clusters: number;
  notes: number;
  decisions: number;
  stale: number;
};
export type SleepDueReason = "journals" | "budget" | "stale" | "candidates";
export type SleepDue = {
  due: boolean;
  reasons: SleepDueReason[];
  journaled: string[];
  activeBytes: number;
  maxBytes: number;
  stale: number;
  candidates: { clusters: number; notes: number; decisions: number };
};

export function sleepDue(facts: SleepFacts): SleepDue {
  const { activeBytes, clusters, decisions, journaled, maxBytes, notes, stale } = facts;
  const reasons: SleepDueReason[] = [
    ...(journaled.length > 0 ? (["journals"] as const) : []),
    ...(activeBytes > maxBytes ? (["budget"] as const) : []),
    ...(stale > 0 ? (["stale"] as const) : []),
    ...(clusters + notes + decisions > 0 ? (["candidates"] as const) : []),
  ];
  return {
    activeBytes,
    candidates: { clusters, decisions, notes },
    due: reasons.length > 0,
    journaled: [...journaled],
    maxBytes,
    reasons,
    stale,
  };
}
