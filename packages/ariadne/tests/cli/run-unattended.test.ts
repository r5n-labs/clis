import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  featureContract,
  featureDesign,
  featureTask,
  featureWriter,
  NO_RETRIES,
  PASS_VERDICT,
  record,
  reviewedTask,
  reviewerBehaviour,
  runTask,
  setRun,
  stageScript,
  standInAgent,
} from "../helpers/run";
import { SESSION_MEMORY, SESSION_RULES } from "../helpers/session-text";

const RUN_ID = "20261209T120000000Z";
const TIMESTAMP_ID = /^\d{8}T\d{9}Z(-\d+)?$/;
const UNATTENDED_RULES = [
  "Rules:",
  "- This run is unattended: no person reads this session or answers questions in it.",
  "- Work only on the active task, inside its scope. Under .ari/, edit only the task's design, and its contract only when the stage asks for it.",
  "- Read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change files with your editor tool: the shell hook stops a command that can write and names ari's own files under .ari/.",
  "- When the stage's work is complete, stop: ari runs 'ari done' itself and sends you any failures.",
  `- When you need a person, run 'ari task <id> --block "<question>"', file the answer that you suggest, or the reason for a changed contract, with 'ari propose', put the one command that it prints into your final message for the person, and stop.`,
  "- Only people decide: never run 'ari approve', 'ari memory --restore' or 'ari uninstall'; they refuse during this run.",
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function unattendedBlock(id: string): string {
  return [
    "This run is unattended: no person reads this session or answers questions in it.",
    `- Work only inside the scope of task "${id}". Under .ari/, edit only the task's design, and its contract only when the stage asks for it.`,
    `- If you need a decision, or a contract change that the stage does not ask for, run 'ari task ${id} --block "<question>"', file the answer that you suggest with 'ari propose ${id} --answer "<text>"', or the reason for the change with 'ari propose ${id} --contract --reason "<text>"', put the one command that it prints into your final message for the person, and stop.`,
    "- When the stage needs a person's approval, finish its work and stop; ari tells the person.",
    "- Only people decide: never run 'ari approve', 'ari memory --restore' or 'ari uninstall'; they refuse during this run.",
    "- Do not push, merge, rebase or switch branches; ari handles the task's branch.",
    "- When the stage's work is complete, stop. Ariadne then runs 'ari done' and sends you any failures.",
  ].join("\n");
}

function treeDigest(directory: string): Record<string, string> {
  if (!existsSync(directory)) return {};
  const entries = readdirSync(directory, { recursive: true }).map(String);
  return Object.fromEntries(
    entries
      .map((entry) => join(directory, entry))
      .filter((path) => statSync(path).isFile())
      .map((path) => [relative(directory, path), createHash("sha256").update(readFileSync(path)).digest("hex")]),
  );
}

async function sessionStart(env: Record<string, string>): Promise<string[]> {
  const result = await ari(repo, ["hook", "claude", "session-start"], {
    env,
    stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
  });
  expect(result.exitCode).toBe(0);
  return result.stdout.trimEnd().split("\n");
}

function section(text: string[], heading: string): string[] {
  const start = text.indexOf(heading);
  if (start === -1) return [];
  const end = text.findIndex((line, index) => index > start && !line.startsWith("- "));
  return text.slice(start, end === -1 ? undefined : end);
}

function peopleOnly(id: string, snapshot: string): string[][] {
  return [
    ["approve", id],
    ["approve", id, "--answer", "x"],
    ["approve", id, "--contract", "--reason", "x"],
    ["approve", "--config", "--yes"],
    ["approve", "--config", "--revoke"],
    ["memory", "--restore", snapshot],
    ["run"],
    ["uninstall", "--yes"],
  ];
}

async function guardedTask(): Promise<{ id: string; snapshot: string }> {
  standInAgent(repo, "true");
  setRun(repo, NO_RETRIES);
  await repo.commitAll("agent");
  const id = await featureTask(repo, featureContract(), { start: true });
  repo.write(`.ari/designs/${id}.md`, featureDesign());
  const saved = await ariJson<{ id: string }>(repo, ["memory", "--snapshot", "--reason", "kept", "--task", id]);
  const granted = await ari(repo, ["approve", "--config", "--yes", "--json"], { env: { ARI_TRUST_CONFIG: "0" } });
  expect(granted.exitCode).toBe(0);
  return { id, snapshot: saved.id };
}

function lines(path: string): string[] {
  return readFileSync(path, "utf8").trim().split("\n");
}

describe("the prompt and environment of an unattended run", () => {
  test.each<[string, Record<string, unknown>]>([
    ["the default environment", {}],
    ["env naming other variables", { env: ["ARI_LISTED"] }],
    ["inheritEnv", { inheritEnv: true }],
  ])("ends every prompt with the unattended block and gives every turn one ARI_RUN with %s", async (_name, extra) => {
    const ids = join(repo.parent, "run-ids");
    const agent = standInAgent(
      repo,
      `echo "$ARI_RUN" >> '${ids}'; if [ -e src/partial.txt ]; then ${featureWriter()}; else mkdir -p src && echo half > src/partial.txt; exit 2; fi`,
      { extra },
    );
    await repo.commitAll("agent");
    const id = await featureTask(repo, featureContract({ pack: "basic" }), { start: true });

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(0);
    expect(report.turns.map((turn) => turn.outcome)).toEqual(["failed", "done"]);
    const prompts = agent.prompts();
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) expect(prompt).toEndWith(`\n${unattendedBlock(id)}`);
    const seen = lines(ids);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatch(TIMESTAMP_ID);
    expect(new Set(seen).size).toBe(1);
  });
});

describe("session start inside an unattended run", () => {
  test("prints the unattended rules and leaves 'ari done' to the run", async () => {
    await featureTask(repo, featureContract({ pack: "basic" }), { start: true });

    const inside = await sessionStart({ ARI_RUN: RUN_ID });
    const outside = await sessionStart({ ARI_RUN: "" });

    expect(section(inside, "Rules:")).toEqual(UNATTENDED_RULES);
    expect(section(inside, "Memory:")).toEqual(SESSION_MEMORY);
    const run = inside.filter((line) => line.startsWith("Run:"));
    expect(run).toHaveLength(1);
    expect(run[0]).toContain("ari check");
    expect(run[0]).not.toContain("ari done");
    expect(section(outside, "Rules:")).toEqual(SESSION_RULES);
    expect(outside.filter((line) => line.startsWith("Run:"))).toEqual([expect.stringContaining("ari done")]);
  });
});

describe("the stop hook inside an unattended run", () => {
  test("lets the agent stop with ungated changes and leaves 'ari done' to the run", async () => {
    await featureTask(repo, featureContract({ pack: "basic" }), { start: true });
    repo.write("src/feature.txt", "done\n");
    const stop = (env: Record<string, string>) =>
      ari(repo, ["hook", "claude", "stop"], {
        env,
        stdin: JSON.stringify({ cwd: repo.root, stop_hook_active: false }),
      });

    const inside = await stop({ ARI_RUN: RUN_ID });
    const outside = await stop({ ARI_RUN: "" });

    expect({ exitCode: inside.exitCode, stdout: inside.stdout }).toEqual({ exitCode: 0, stdout: "" });
    expect(JSON.parse(outside.stdout)).toMatchObject({
      decision: "block",
      reason: expect.stringContaining("ari done"),
    });
  });
});

describe("people-only commands inside an unattended run", () => {
  test("refuse with InsideRun and change no file, state or trust record", async () => {
    const { id, snapshot } = await guardedTask();
    const state = join(repo.root, ".git", "ari");
    const trust = join(repo.parent, "home", ".ari", "trust");
    const status = await repo.git("status", "--porcelain");
    const stateBefore = treeDigest(state);
    const trustBefore = treeDigest(trust);
    expect(Object.keys(trustBefore).length).toBeGreaterThan(0);

    for (const args of peopleOnly(id, snapshot)) {
      const refused = await ari(repo, [...args, "--json"], { env: { ARI_RUN: RUN_ID } });
      expect({ args, exitCode: refused.exitCode }).toEqual({ args, exitCode: 1 });
      expect(JSON.parse(refused.stdout).error._tag).toBe("InsideRun");
    }

    expect(await repo.git("status", "--porcelain")).toBe(status);
    expect(treeDigest(state)).toEqual(stateBefore);
    expect(treeDigest(trust)).toEqual(trustBefore);
  });

  test("behave as without ARI_RUN when it is empty", async () => {
    const { id, snapshot } = await guardedTask();

    for (const args of peopleOnly(id, snapshot)) {
      const ran = await ari(repo, [...args, "--json"], { env: { ARI_RUN: "" } });
      expect({ args, insideRun: `${ran.stdout}${ran.stderr}`.includes('"InsideRun"') }).toEqual({
        args,
        insideRun: false,
      });
      if (args.length === 2 && args[0] === "approve" && args[1] === id) {
        expect(ran.exitCode).toBe(0);
        expect(record(repo, id).approvals).toEqual([expect.objectContaining({ stage: "design" })]);
      }
    }
  });

  test("refuse an agent that tries to approve its own stage, and the run ends waiting", async () => {
    const id = "add-the-thing";
    const code = join(repo.parent, "approve-exit");
    standInAgent(repo, `${stageScript(id)}; ari approve ${id} > /dev/null 2>&1; echo $? > '${code}'`);
    setRun(repo, { retries: 0, retryDelaySeconds: 0 });
    await repo.commitAll("agent");
    expect(await featureTask(repo)).toBe(id);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ outcome: "waiting", waitsFor: "approval" });
    expect(lines(code)).toEqual(["1"]);
    expect(record(repo, id).approvals).toEqual([]);
  });
});

describe("a reviewer started inside an unattended run", () => {
  test.each<[string, Record<string, unknown>]>([
    ["the default environment", {}],
    ["env naming ARI_RUN", { env: ["ARI_RUN"] }],
    ["inheritEnv", { inheritEnv: true }],
  ])("never sees ARI_RUN with %s, even from the agent's own ari done", async (_name, reviewer) => {
    const seen = join(repo.parent, "reviewer-run");
    const agentSeen = join(repo.parent, "agent-run");
    standInAgent(repo, `echo "$ARI_RUN" >> '${agentSeen}'; ${featureWriter()}; ari done > /dev/null 2>&1`, {
      extra: { env: ["ARI_TRUST_CONFIG"] },
    });
    setRun(repo, NO_RETRIES);
    const { id } = await reviewedTask(repo, { reviewer });
    reviewerBehaviour(repo, `echo "[\${ARI_RUN-unset}]" >> '${seen}'; echo '${PASS_VERDICT}'`);

    const { exitCode, report } = await runTask(repo, ["--task", id]);

    expect(exitCode).toBe(0);
    expect(report.outcome).toBe("done");
    expect(lines(agentSeen)).toEqual([expect.stringMatching(TIMESTAMP_ID)]);
    const reviewers = lines(seen);
    expect(reviewers.length).toBeGreaterThan(0);
    for (const line of reviewers) expect(line).toBe("[unset]");
  });
});
