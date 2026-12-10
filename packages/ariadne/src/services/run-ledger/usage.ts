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
export type UsageTokens = {
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  reasoning: number | null;
};
export type Usage = {
  parser: UsageParserName;
  sessionId: string | null;
  status: UsageStatus;
  agentTurns: number | null;
  tokens: UsageTokens | null;
  costUsd: number | null;
};
export type UsageParser = { feed: (chunk: Uint8Array) => void; finish: (exitCode: number | null) => Usage | null };

type Json = Record<string, unknown>;
type LineReader = { feed: (chunk: Uint8Array) => void; end: () => void };

const MAX_LINE_BYTES = 1_048_576;
const MAX_WHOLE_BYTES = 1_048_576;
const NEWLINE = 10;
const GEMINI_TURN_LIMIT_EXIT = 53;
const CLAUDE_RESULT = "result";
const CLAUDE_SUCCESS = "success";
const CLAUDE_STATUS: Record<string, UsageStatus> = {
  error_max_budget_usd: "budget-limit",
  error_max_turns: "turn-limit",
};
const CODEX_EVENTS = new Set(["thread.started", "turn.started", "turn.completed", "turn.failed", "error"]);
const CODEX_ITEM_PREFIX = "item.";

export function isUsageParser(name: string): name is UsageParserName {
  return (USAGE_PARSERS as readonly string[]).includes(name);
}

export function usageParser(name: UsageParserName): UsageParser {
  switch (name) {
    case "claude-json":
      return wholeParser((value) => (isClaudeResult(value) ? claudeUsage(name, value) : null));
    case "claude-stream-json":
      return claudeStream();
    case "codex-jsonl":
      return codexStream();
    case "gemini-json":
      return wholeParser((value, exitCode) => geminiUsage(value, exitCode));
    case "gemini-stream-json":
      return geminiStream();
  }
}

function wholeParser(read: (value: unknown, exitCode: number | null) => Usage | null): UsageParser {
  const state = { chunks: [] as Uint8Array[], dropped: false, size: 0 };
  return {
    feed: (chunk) => {
      if (state.dropped) return;
      if (state.size + chunk.length > MAX_WHOLE_BYTES) {
        state.dropped = true;
        state.chunks = [];
        return;
      }
      state.chunks.push(chunk.slice());
      state.size += chunk.length;
    },
    finish: (exitCode) => {
      if (state.dropped) return null;
      return read(parsed(new TextDecoder().decode(Buffer.concat(state.chunks))), exitCode);
    },
  };
}

function claudeStream(): UsageParser {
  const state: { sessionId: string | null; result: Json | null } = { result: null, sessionId: null };
  const lines = lineReader((value) => {
    if (!isObject(value)) return;
    if (value.type === "system" && value.subtype === "init" && state.sessionId === null) {
      state.sessionId = text(value.session_id);
    }
    if (isClaudeResult(value)) state.result = value;
  });
  return {
    feed: lines.feed,
    finish: () => {
      lines.end();
      if (state.result !== null) {
        const usage = claudeUsage("claude-stream-json", state.result);
        return { ...usage, sessionId: usage.sessionId ?? state.sessionId };
      }
      if (state.sessionId === null) return null;
      return emptyUsage("claude-stream-json", state.sessionId);
    },
  };
}

function codexStream(): UsageParser {
  const state = {
    completed: false,
    failed: false,
    recognised: false,
    sessionId: null as string | null,
    sums: { cached: null, input: null, output: null, reasoning: null } as Record<string, number | null>,
  };
  const lines = lineReader((value) => {
    if (!isObject(value) || typeof value.type !== "string") return;
    const type = value.type;
    if (!CODEX_EVENTS.has(type) && !type.startsWith(CODEX_ITEM_PREFIX)) return;
    state.recognised = true;
    if (type === "thread.started" && state.sessionId === null) state.sessionId = text(value.thread_id);
    if (type === "turn.failed" || type === "error") state.failed = true;
    if (type !== "turn.completed") return;
    state.completed = true;
    const usage = isObject(value.usage) ? value.usage : {};
    state.sums.input = added(state.sums.input, usage.input_tokens);
    state.sums.cached = added(state.sums.cached, usage.cached_input_tokens);
    state.sums.output = added(state.sums.output, usage.output_tokens);
    state.sums.reasoning = added(state.sums.reasoning, usage.reasoning_output_tokens);
  });
  return {
    feed: lines.feed,
    finish: () => {
      lines.end();
      if (!state.recognised) return null;
      const { cached, input, output, reasoning } = state.sums;
      const tokens = state.completed
        ? {
            cacheRead: cached ?? null,
            cacheWrite: null,
            input: uncached(input, cached),
            output: output ?? null,
            reasoning: reasoning ?? null,
          }
        : null;
      const status: UsageStatus = state.failed ? "error" : state.completed ? "finished" : "unknown";
      return { agentTurns: null, costUsd: null, parser: "codex-jsonl", sessionId: state.sessionId, status, tokens };
    },
  };
}

function geminiStream(): UsageParser {
  const state: { sessionId: string | null; init: boolean; result: Json | null } = {
    init: false,
    result: null,
    sessionId: null,
  };
  const lines = lineReader((value) => {
    if (!isObject(value)) return;
    if (value.type === "init" && !state.init) {
      state.init = true;
      state.sessionId = text(value.session_id);
    }
    if (value.type === "result") state.result = value;
  });
  return {
    feed: lines.feed,
    finish: (exitCode) => {
      lines.end();
      const { result } = state;
      if (result === null) {
        if (!state.init) return null;
        const status: UsageStatus = exitCode === GEMINI_TURN_LIMIT_EXIT ? "turn-limit" : "unknown";
        return { ...emptyUsage("gemini-stream-json", state.sessionId), status };
      }
      const stats = isObject(result.stats) ? result.stats : {};
      const cached = count(stats.cached);
      const tokens = {
        cacheRead: cached,
        cacheWrite: null,
        input: uncached(count(stats.input_tokens), cached),
        output: count(stats.output_tokens),
        reasoning: null,
      };
      const status: UsageStatus =
        exitCode === GEMINI_TURN_LIMIT_EXIT
          ? "turn-limit"
          : result.status === "error"
            ? "error"
            : result.status === "success"
              ? "finished"
              : "unknown";
      return {
        agentTurns: null,
        costUsd: null,
        parser: "gemini-stream-json",
        sessionId: state.sessionId,
        status,
        tokens,
      };
    },
  };
}

function claudeUsage(parser: UsageParserName, result: Json): Usage {
  const subtype = text(result.subtype);
  const status: UsageStatus =
    subtype === CLAUDE_SUCCESS && result.is_error === false ? "finished" : (CLAUDE_STATUS[subtype ?? ""] ?? "error");
  return {
    agentTurns: count(result.num_turns),
    costUsd: amount(result.total_cost_usd),
    parser,
    sessionId: text(result.session_id),
    status,
    tokens: claudeTokens(result),
  };
}

function claudeTokens(result: Json): UsageTokens | null {
  if (isObject(result.modelUsage)) {
    const models = Object.values(result.modelUsage).filter(isObject);
    if (models.length === 0) return null;
    return {
      cacheRead: summed(models, "cacheReadInputTokens"),
      cacheWrite: summed(models, "cacheCreationInputTokens"),
      input: summed(models, "inputTokens"),
      output: summed(models, "outputTokens"),
      reasoning: null,
    };
  }
  if (!isObject(result.usage)) return null;
  const { usage } = result;
  return {
    cacheRead: count(usage.cache_read_input_tokens),
    cacheWrite: count(usage.cache_creation_input_tokens),
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    reasoning: null,
  };
}

function geminiUsage(value: unknown, exitCode: number | null): Usage | null {
  if (!isObject(value) || !(isObject(value.stats) || "response" in value)) return null;
  const stats = isObject(value.stats) ? value.stats : {};
  const models = isObject(stats.models)
    ? Object.values(stats.models).flatMap((model) => (isObject(model) && isObject(model.tokens) ? [model.tokens] : []))
    : [];
  const tokens =
    models.length === 0
      ? null
      : {
          cacheRead: summed(models, "cached"),
          cacheWrite: null,
          input: summed(models, "input"),
          output: summed(models, "candidates"),
          reasoning: summed(models, "thoughts"),
        };
  const status: UsageStatus =
    exitCode === GEMINI_TURN_LIMIT_EXIT
      ? "turn-limit"
      : value.error !== undefined && value.error !== null
        ? "error"
        : exitCode !== 0
          ? "error"
          : "finished";
  return { agentTurns: null, costUsd: null, parser: "gemini-json", sessionId: text(value.session_id), status, tokens };
}

function emptyUsage(parser: UsageParserName, sessionId: string | null): Usage {
  return { agentTurns: null, costUsd: null, parser, sessionId, status: "unknown", tokens: null };
}

function lineReader(onValue: (value: unknown) => void): LineReader {
  const state = { parts: [] as Uint8Array[], size: 0, skipping: false };
  const flush = (): void => {
    if (!state.skipping && state.size > 0) onValue(parsed(new TextDecoder().decode(Buffer.concat(state.parts))));
    state.parts = [];
    state.size = 0;
    state.skipping = false;
  };
  return {
    end: flush,
    feed: (chunk) => {
      let start = 0;
      for (;;) {
        const newline = chunk.indexOf(NEWLINE, start);
        const piece = chunk.subarray(start, newline === -1 ? chunk.length : newline);
        if (!state.skipping && state.size + piece.length > MAX_LINE_BYTES) {
          state.skipping = true;
          state.parts = [];
          state.size = 0;
        }
        if (!state.skipping) {
          state.parts.push(piece.slice());
          state.size += piece.length;
        }
        if (newline === -1) return;
        flush();
        start = newline + 1;
      }
    },
  };
}

function parsed(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isClaudeResult(value: unknown): value is Json {
  return isObject(value) && value.type === CLAUDE_RESULT;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function amount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function added(sum: number | null | undefined, value: unknown): number | null {
  const next = count(value);
  if (next === null) return sum ?? null;
  return (sum ?? 0) + next;
}

function summed(items: readonly Json[], key: string): number | null {
  return items.reduce<number | null>((sum, item) => added(sum, item[key]), null);
}

function uncached(input: number | null | undefined, cached: number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  return Math.max(0, input - (cached ?? 0));
}
