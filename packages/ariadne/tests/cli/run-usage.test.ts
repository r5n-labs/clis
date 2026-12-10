import { describe, expect, test } from "bun:test";
import { ari, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, PASS_VERDICT } from "../helpers/run";
import {
  type LedgerLine,
  ledgerAgent,
  ledgerReviewer,
  outputFile,
  reviewedContract,
  runIds,
  turnsDirectory,
  turnsOf,
} from "../helpers/run-ledger";
import { readyTasks } from "../helpers/run-queue";

type Expected = Record<string, unknown>;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));
const MIB = 1_048_576;
const TWO_MODELS = {
  "model-a": {
    cacheCreationInputTokens: 30,
    cacheReadInputTokens: 400,
    costUSD: 0.1,
    inputTokens: 10,
    outputTokens: 200,
  },
  "model-b": { cacheCreationInputTokens: 3, cacheReadInputTokens: 40, costUSD: 0.02, inputTokens: 1, outputTokens: 20 },
};
const CLAUDE_TOKENS = { cacheRead: 440, cacheWrite: 33, input: 11, output: 220, reasoning: null };

function claudeResult(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    is_error: false,
    modelUsage: TWO_MODELS,
    num_turns: 7,
    result: "done",
    session_id: "claude-session",
    subtype: "success",
    total_cost_usd: 0.12,
    type: "result",
    usage: { input_tokens: 1, output_tokens: 2 },
    ...fields,
  };
}

function lines(values: readonly unknown[]): string {
  return `${values.map((value) => JSON.stringify(value)).join("\n")}\n`;
}

const CODEX_STREAM = [
  { thread_id: "codex-thread", type: "thread.started" },
  { type: "turn.started" },
  { item: { type: "agent_message" }, type: "item.completed" },
  {
    type: "turn.completed",
    usage: { cached_input_tokens: 40, input_tokens: 100, output_tokens: 7, reasoning_output_tokens: 3 },
  },
  { type: "turn.started" },
  {
    type: "turn.completed",
    usage: { cached_input_tokens: 10, input_tokens: 50, output_tokens: 5, reasoning_output_tokens: 2 },
  },
];
const GEMINI_JSON = {
  response: "done",
  session_id: "gemini-session",
  stats: {
    models: {
      "gemini-flash": { tokens: { cached: 5, candidates: 6, input: 7, prompt: 12, thoughts: 1, tool: 0, total: 20 } },
      "gemini-pro": {
        tokens: { cached: 50, candidates: 60, input: 70, prompt: 120, thoughts: 10, tool: 0, total: 200 },
      },
    },
  },
};
const GEMINI_STREAM = [
  { session_id: "gemini-stream", type: "init" },
  { content: "working", type: "message" },
  { stats: { cached: 30, input_tokens: 100, output_tokens: 9 }, status: "success", type: "result" },
];

const CASES: [string, string, string, Expected][] = [
  [
    "a Claude Code json result with two models",
    "claude-json",
    `${JSON.stringify(claudeResult())}\n`,
    {
      agentTurns: 7,
      costUsd: 0.12,
      parser: "claude-json",
      sessionId: "claude-session",
      status: "finished",
      tokens: CLAUDE_TOKENS,
    },
  ],
  [
    "a Claude Code json result stopped at its turn limit",
    "claude-json",
    `${JSON.stringify(claudeResult({ is_error: true, subtype: "error_max_turns" }))}\n`,
    {
      agentTurns: 7,
      costUsd: 0.12,
      parser: "claude-json",
      sessionId: "claude-session",
      status: "turn-limit",
      tokens: CLAUDE_TOKENS,
    },
  ],
  [
    "a Claude Code stream-json stream",
    "claude-stream-json",
    lines([
      { session_id: "stream-session", subtype: "init", type: "system" },
      { message: { content: "hi" }, type: "assistant" },
      claudeResult({ session_id: "stream-session" }),
    ]),
    {
      agentTurns: 7,
      costUsd: 0.12,
      parser: "claude-stream-json",
      sessionId: "stream-session",
      status: "finished",
      tokens: CLAUDE_TOKENS,
    },
  ],
  [
    "a Codex CLI stream with two turns",
    "codex-jsonl",
    lines(CODEX_STREAM),
    {
      agentTurns: null,
      costUsd: null,
      parser: "codex-jsonl",
      sessionId: "codex-thread",
      status: "finished",
      tokens: { cacheRead: 50, cacheWrite: null, input: 100, output: 12, reasoning: 5 },
    },
  ],
  [
    "a Codex CLI stream with a failed turn",
    "codex-jsonl",
    lines([...CODEX_STREAM, { error: { message: "boom" }, type: "turn.failed" }]),
    {
      agentTurns: null,
      costUsd: null,
      parser: "codex-jsonl",
      sessionId: "codex-thread",
      status: "error",
      tokens: { cacheRead: 50, cacheWrite: null, input: 100, output: 12, reasoning: 5 },
    },
  ],
  [
    "a Gemini CLI json object printed over many lines",
    "gemini-json",
    `${JSON.stringify(GEMINI_JSON, null, 2)}\n`,
    {
      agentTurns: null,
      costUsd: null,
      parser: "gemini-json",
      sessionId: "gemini-session",
      status: "finished",
      tokens: { cacheRead: 55, cacheWrite: null, input: 77, output: 66, reasoning: 11 },
    },
  ],
  [
    "a Gemini CLI stream-json stream",
    "gemini-stream-json",
    lines(GEMINI_STREAM),
    {
      agentTurns: null,
      costUsd: null,
      parser: "gemini-stream-json",
      sessionId: "gemini-stream",
      status: "finished",
      tokens: { cacheRead: 30, cacheWrite: null, input: 70, output: 9, reasoning: null },
    },
  ],
];

function writes(id: string): string {
  return `mkdir -p ${id} && echo done > ${id}/file.txt`;
}

function setUsageParser(name: string, parser: string): void {
  editConfig(repo, (config) => {
    config.run = { ...((config.run as Record<string, unknown> | undefined) ?? {}), usage: { [name]: parser } };
  });
}

function taskExits(): LedgerLine[] {
  return runIds(turnsDirectory(repo)).flatMap((run) =>
    turnsOf(repo, run).filter((line) => line.type === "exit" && line.role === "task"),
  );
}

async function runPrinting(
  text: string,
  parser: string | null,
  id = "u",
): Promise<{ exitCode: number; outcome: string }> {
  const file = outputFile(repo, `${id}-${parser ?? "plain"}`, text);
  ledgerAgent(repo, `cat '${file}'; ${writes(id)}`);
  if (parser !== null) setUsageParser("worker", parser);
  await repo.commitAll(`agent ${id}`);
  await readyTasks(repo, [reviewedContract(id, { pack: "basic" })]);
  const result = await ari(repo, ["run", "--task", id, "--json"]);
  return { exitCode: result.exitCode, outcome: JSON.parse(result.stdout).outcome };
}

describe("run.usage", () => {
  test.each(CASES)("reads %s", async (_name, parser, text, expected) => {
    await runPrinting(text, parser);

    const [exit] = taskExits();
    expect(exit?.usage).toEqual(expected);
    expect(Object.keys((exit?.usage as Record<string, unknown>) ?? {}).sort()).toEqual([
      "agentTurns",
      "costUsd",
      "parser",
      "sessionId",
      "status",
      "tokens",
    ]);
  });

  test("keeps the session id of a stream-json agent stopped at its time limit", async () => {
    const file = outputFile(repo, "init", lines([{ session_id: "cut-session", subtype: "init", type: "system" }]));
    ledgerAgent(repo, `cat '${file}'; sleep 30`);
    setUsageParser("worker", "claude-stream-json");
    editConfig(repo, (config) => {
      config.run = {
        ...(config.run as Record<string, unknown>),
        retries: 0,
        retryDelaySeconds: 0,
        turnTimeoutSeconds: 1,
      };
    });
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("cut", { pack: "basic" })]);

    await ari(repo, ["run", "--task", "cut", "--json"]);

    const [exit] = taskExits();
    expect(exit?.timedOut).toBe(true);
    expect(exit?.usage).toEqual({
      agentTurns: null,
      costUsd: null,
      parser: "claude-stream-json",
      sessionId: "cut-session",
      status: "unknown",
      tokens: null,
    });
  });

  test.each([
    ["output that the parser does not recognise", 'not json at all\n{"type":"other"}\n'],
    ["a Claude Code json result larger than 1 MiB", `${JSON.stringify(claudeResult({ result: "x".repeat(MIB) }))}\n`],
  ])("gives null usage and the same outcome for %s", async (_name, text) => {
    const plain = await runPrinting(text, null, "plain");
    const parsed = await runPrinting(text, "claude-json", "parsed");

    expect(parsed).toEqual(plain);
    expect(taskExits().map((exit) => exit.usage)).toEqual([null, null]);
  });

  test("never reads usage from a review agent", async () => {
    ledgerAgent(repo, `cat '${outputFile(repo, "result", `${JSON.stringify(claudeResult())}\n`)}'; ${writes("rv")}`);
    ledgerReviewer(repo, `echo '${PASS_VERDICT}'`);
    editConfig(repo, (config) => {
      const agents = config.agents as Record<string, Record<string, unknown>>;
      agents.judge = { ...agents.judge, roles: ["task", "review"] };
    });
    setUsageParser("judge", "claude-json");
    await repo.commitAll("agents");
    await readyTasks(repo, [reviewedContract("rv")]);

    const result = await ari(repo, ["run", "--task", "rv", "--json"]);

    expect(result.exitCode).toBe(0);
    const [run = ""] = runIds(turnsDirectory(repo));
    const review = turnsOf(repo, run, "rv").find((line) => line.type === "exit" && line.role === "review");
    expect(review).toBeDefined();
    expect(review?.usage).toBeNull();
  });

  test.each([
    ["an unknown parser", { worker: "claude-xml" }, "run.usage.worker"],
    ["an agent missing from agents", { ghost: "claude-json" }, "run.usage.ghost"],
    ["an agent without the task role", { judge: "claude-json" }, "run.usage.judge"],
  ])("rejects %s and names its path", async (_name, usage, path) => {
    ledgerAgent(repo, writes("bad"));
    ledgerReviewer(repo);
    await repo.commitAll("agents");
    const id = await startedTask(repo, reviewedContract("bad", { pack: "basic" }));
    editConfig(repo, (config) => {
      config.run = { usage };
    });

    const run = await ari(repo, ["run", "--task", id, "--json"]);
    const done = await ari(repo, ["done", "--json"]);

    for (const result of [run, done]) {
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stdout).error.message).toContain(path);
    }
  });

  test("can be added to a started task without new trust or a contract acceptance", async () => {
    ledgerAgent(repo, writes("late"));
    await repo.commitAll("agent");
    const granted = await ari(repo, ["approve", "--config", "--yes", "--json"], { env: { ARI_TRUST_CONFIG: "0" } });
    expect(granted.exitCode).toBe(0);
    const id = await startedTask(repo, reviewedContract("late", { pack: "basic" }));
    setUsageParser("worker", "claude-json");
    repo.write("late/file.txt", "done\n");

    const done = await ari(repo, ["done", "--json"]);
    const trust = await ari(repo, ["approve", "--config", "--json"], { env: { ARI_TRUST_CONFIG: "0" } });

    expect(JSON.parse(done.stdout)).toMatchObject({ outcome: "done", task: id });
    expect(JSON.parse(trust.stdout).state).toBe("trusted");
  });
});
