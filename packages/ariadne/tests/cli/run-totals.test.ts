import { describe, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari, spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import { type LedgerLine, ledgerAgent, outputFile, reviewedContract, turnsOf } from "../helpers/run-ledger";
import { type QueueReport, readyTasks, taskOf } from "../helpers/run-queue";

type Totals = {
  turnCount: number;
  durationMs: number;
  tokens: Record<string, number | null> | null;
  costUsd: number | null;
  usageTurns: number;
  log: string | null;
  tail: string | null;
  interruptedLog: string | null;
};

const POLL_MS = 50;
const POLLS = 600;
const LEDGER_KEYS = ["costUsd", "durationMs", "interruptedLog", "log", "tail", "tokens", "turnCount", "usageTurns"];
const TOKEN_FIELDS = ["input", "output", "cacheRead", "cacheWrite", "reasoning"];
const RUN_REPORT_KEYS = ["agent", "outcome", "reason", "settles", "task", "turns", "waitsFor"];
const OTHER_PACK = [
  "name: other",
  "description: One stage under another name",
  "stages:",
  "  - name: make",
  "    instruction: Make it.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

async function waitFor(condition: () => boolean, what: string): Promise<void> {
  for (let poll = 0; poll < POLLS; poll++) {
    if (condition()) return;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function result(cost: number, input: number): string {
  return JSON.stringify({
    is_error: false,
    modelUsage: {
      model: { cacheCreationInputTokens: 2, cacheReadInputTokens: 3, inputTokens: input, outputTokens: 5 },
    },
    num_turns: 1,
    session_id: "s",
    subtype: "success",
    total_cost_usd: cost,
    type: "result",
  });
}

function expectedTotals(lines: readonly LedgerLine[]): Omit<Totals, "tail" | "interruptedLog"> {
  const launches = lines.filter((line) => line.type === "launch");
  const exits = lines.filter((line) => line.type === "exit");
  const usages = exits
    .filter((line) => line.role === "task")
    .map((line) => line.usage as { tokens: Record<string, number | null> | null; costUsd: number | null } | null);
  const tokens = usages.flatMap((usage) => (usage?.tokens ? [usage.tokens] : []));
  const costs = usages.flatMap((usage) => (usage?.costUsd === null || !usage ? [] : [usage.costUsd]));
  const newest = launches.reduce((top, line) => (Number(line.n) > Number(top.n) ? line : top));
  return {
    costUsd: costs.length === 0 ? null : costs.reduce((sum, cost) => sum + cost, 0),
    durationMs: exits.reduce((sum, line) => sum + Number(line.durationMs ?? 0), 0),
    log: String(newest.log),
    tokens:
      tokens.length === 0
        ? null
        : Object.fromEntries(
            TOKEN_FIELDS.map((field) => {
              const values = tokens.flatMap((entry) => (entry[field] === null ? [] : [Number(entry[field])]));
              return [field, values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0)];
            }),
          ),
    turnCount: launches.filter((line) => line.role === "task").length,
    usageTurns: tokens.length,
  };
}

function totalsOf(report: QueueReport, id: string): Totals {
  return taskOf(report, id) as unknown as Totals;
}

describe("the totals in the run report", () => {
  test("equal what the turns file holds, partial usage included, live and at the end", async () => {
    const pFirst = outputFile(repo, "p1", `${result(0.25, 100)}\n`);
    const pSecond = outputFile(repo, "p2", `${result(0.5, 200)}\n`);
    const qFirst = outputFile(repo, "q1", `${result(0.1, 10)}\n`);
    const second = `[ -e "${marker("$id.first")}" ]`;
    const write = 'mkdir -p "$id" && echo done > "$id/file.txt"';
    const p = `if ${second}; then : > '${marker("p.second")}'; until [ -e '${marker("release")}' ]; do sleep 0.1; done; cat '${pSecond}'; ${write}; else : > '${marker("p.first")}'; cat '${pFirst}'; fi`;
    const q = `if ${second}; then echo 'nothing to parse'; ${write}; else : > '${marker("q.first")}'; cat '${qFirst}'; fi`;
    ledgerAgent(repo, `case "$id" in p) ${p} ;; q) ${q} ;; esac`);
    ledgerAgent(repo, `cat '${pFirst}'; ${write}`, { name: "plain" });
    editConfig(repo, (config) => {
      config.routing = { default: "worker", stages: { make: "plain" } };
      config.run = { usage: { worker: "claude-json" } };
    });
    repo.write(".ari/packs/other.yaml", OTHER_PACK);
    await repo.commitAll("agents");
    await readyTasks(repo, [
      reviewedContract("p", { pack: "basic" }),
      reviewedContract("q", { pack: "basic" }),
      reviewedContract("r", { pack: "other" }),
    ]);

    const child = spawnAri(repo, ["run", "--all", "--json"]);
    const drained = new Response(child.stderr).text();
    await waitFor(() => existsSync(marker("p.second")), "the second turn of p");
    const live = await ari(repo, ["run", "--report", "--json"]);
    const liveReport = JSON.parse(live.stdout) as QueueReport;
    const firstTurn = turnsOf(repo, liveReport.run, "p").filter((line) => line.type !== "launch" || line.n === 1);
    writeFileSync(marker("release"), "");
    const [stdout] = await Promise.all([new Response(child.stdout).text(), drained]);
    const exitCode = await child.exited;
    const report = JSON.parse(stdout) as QueueReport;

    expect(exitCode).toBe(0);
    const pLive = totalsOf(liveReport, "p");
    expect(pLive.turnCount).toBe(1);
    expect(pLive.durationMs).toBe(expectedTotals(firstTurn).durationMs);
    expect(pLive.costUsd).toBe(0.25);

    for (const shown of [report, JSON.parse((await ari(repo, ["run", "--report", "--json"])).stdout) as QueueReport]) {
      for (const task of shown.tasks) {
        expect(Object.keys(task)).not.toContain("turns");
        for (const key of LEDGER_KEYS) expect(Object.keys(task)).toContain(key);
      }
      for (const id of ["p", "q", "r"]) {
        const totals = totalsOf(shown, id);
        expect(totals).toMatchObject(expectedTotals(turnsOf(repo, report.run, id)));
        expect(totals).toMatchObject({ interruptedLog: null, tail: null });
      }
    }
    expect(totalsOf(report, "p")).toMatchObject({ costUsd: 0.75, turnCount: 2, usageTurns: 2 });
    expect(totalsOf(report, "p").tokens).toEqual({
      cacheRead: 6,
      cacheWrite: 4,
      input: 300,
      output: 10,
      reasoning: null,
    });
    expect(totalsOf(report, "q")).toMatchObject({ turnCount: 2, usageTurns: 1 });
    expect(totalsOf(report, "r")).toMatchObject({ costUsd: null, tokens: null, turnCount: 1, usageTurns: 0 });

    const text = await ari(repo, ["run", "--report"]);
    const lines = text.stdout.split("\n");
    for (const id of ["p", "q", "r"]) {
      const head = lines.findIndex((line) => line.startsWith(`${id}: `));
      const ledger = lines[head + 1] ?? "";
      expect(ledger).toContain("turn(s)");
      expect(ledger).toContain(`log ${totalsOf(report, id).log}`);
    }
    const pLine = lines[lines.findIndex((line) => line.startsWith("p: ")) + 1] ?? "";
    expect(pLine).toContain("2 turn(s)");
    expect(pLine).toContain("306 input and 10 output tokens");
    expect(pLine).toContain("about $0.75 by the agent's estimate");
  });

  test("leave the document of ari run --task unchanged", async () => {
    ledgerAgent(repo, "mkdir -p one && echo done > one/file.txt");
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("one", { pack: "basic" })]);

    const run = await ari(repo, ["run", "--task", "one", "--json"]);

    const document = JSON.parse(run.stdout) as Record<string, unknown>;
    expect(Object.keys(document).sort()).toEqual(RUN_REPORT_KEYS);
    expect(Array.isArray(document.turns)).toBe(true);
  });
});
