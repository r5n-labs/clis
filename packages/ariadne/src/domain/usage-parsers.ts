export const USAGE_PARSERS = [
  "claude-json",
  "claude-stream-json",
  "codex-jsonl",
  "gemini-json",
  "gemini-stream-json",
] as const;
export const USAGE_STATUSES = ["finished", "turn-limit", "budget-limit", "error", "unknown"] as const;

export type UsageParserName = (typeof USAGE_PARSERS)[number];
export type UsageStatus = (typeof USAGE_STATUSES)[number];
