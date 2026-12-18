import type { AriConfig } from "./types";

export type ReviewLimit = { seconds: number; source: string };
export type ReviewLimitAgent = { name: string; config: { timeoutSeconds?: number } };

export const DEFAULT_REVIEW_TIMEOUT_SECONDS = 1800;

const REVIEW_LIMIT_KEY = "review.timeoutSeconds";
const CHECK_LIMIT_KEY = "checkTimeoutSeconds";
const DEFAULT_SOURCE = "the default";

export function reviewLimit(
  config: Pick<AriConfig, "review" | "checkTimeoutSeconds">,
  agent: ReviewLimitAgent | null,
): ReviewLimit {
  const configured = config.review.timeoutSeconds;
  if (configured !== undefined) return { seconds: configured, source: REVIEW_LIMIT_KEY };
  const own = agent?.config.timeoutSeconds;
  if (agent !== null && own !== undefined) return { seconds: own, source: `agents.${agent.name}.timeoutSeconds` };
  return config.checkTimeoutSeconds > DEFAULT_REVIEW_TIMEOUT_SECONDS
    ? { seconds: config.checkTimeoutSeconds, source: CHECK_LIMIT_KEY }
    : { seconds: DEFAULT_REVIEW_TIMEOUT_SECONDS, source: DEFAULT_SOURCE };
}

export function reviewLimitDetail(limit: ReviewLimit): string {
  return `the review limit of ${limit.seconds} seconds comes from ${limit.source}; ask a person to raise ${REVIEW_LIMIT_KEY} in .ari/config.json, which changes neither the frozen gates of started tasks nor the trust record`;
}
