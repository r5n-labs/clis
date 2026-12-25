import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ari, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";

type RunReport = {
  task: string;
  agent: string;
  outcome: "done" | "blocked" | "waiting" | "unavailable";
  reason: string | null;
  waitsFor: "approval" | "contract" | null;
  settles: { stage: string; outcome: string; failing: string[] }[];
  turns: {
    stage: string;
    agent: string;
    model: string | null;
    agentExitCode: number;
    timedOut: boolean;
    startedAt: unknown;
    durationMs: unknown;
    ended: string;
    settled: boolean;
    outcome: string;
    failing: string[];
  }[];
};

const PROMPT_SEPARATOR = "\n=== turn ===\n";
const TWO_STAGE_PACK = [
  "name: twice",
  "description: Two passing stages",
  "stages:",
  "  - name: first",
  "    instruction: Do the first part.",
  "    gates: [{ kind: checks, select: all, expect: pass }, { kind: scope }]",
  "  - name: second",
  "    instruction: Do the second part.",
  "    gates: [{ kind: checks, select: all, expect: pass }, { kind: scope }]",
  "",
].join("\n");
const READ_ONLY = 0o555;
const WRITABLE = 0o755;

const repo = perTestRepo(() => createRepo({ initialise: false }));
let promptLog: string;

beforeEach(async () => {
  promptLog = join(repo.parent, "prompts.log");
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
});

function configureAgent(script: string): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  const command = ["sh", "-c", `printf '%s${PROMPT_SEPARATOR}' "$1" >> '${promptLog}'; ${script}`, "agent", "{prompt}"];
  config.agents = { fake: { command } };
  repo.write(".ari/config.json", JSON.stringify(config, null, 2));
}

async function readyTask(
  attempts = 3,
  run = "ls src/feature.txt",
  title = "Add the feature",
  pack = "basic",
): Promise<string> {
  const created = await ari(repo, ["task", "--new", title, "--json"]);
  const { id, contractPath } = JSON.parse(created.stdout) as { id: string; contractPath: string };
  repo.write(
    contractPath,
    contractText({
      budget: { attempts },
      checks: { feature: { run } },
      criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
      pack,
      scope: ["src/**"],
      title,
    }),
  );
  await repo.commitAll("contract");
  await expectOk(repo, ["task", id, "--ready"]);
  return id;
}

function turn(fields: Partial<RunReport["turns"][number]> = {}): RunReport["turns"][number] {
  return {
    agent: "fake",
    agentExitCode: 0,
    durationMs: expect.any(Number),
    ended: "finished",
    failing: [],
    model: null,
    outcome: "done",
    settled: true,
    stage: "implement",
    startedAt: expect.any(String),
    timedOut: false,
    ...fields,
  };
}

function prompts(): string[] {
  return readFileSync(promptLog, "utf8").split(PROMPT_SEPARATOR).slice(0, -1);
}

describe("ari run", () => {
  test("starts the next task, gives the agent its context and finishes when the gates pass", async () => {
    configureAgent("mkdir -p src && echo done > src/feature.txt && echo agent-noise");
    const id = await readyTask();

    const result = await ari(repo, ["run", "--agent", "fake", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout) as RunReport).toEqual({
      agent: "fake",
      outcome: "done",
      reason: null,
      settles: [],
      task: id,
      turns: [turn()],
      waitsFor: null,
    });
    expect(result.stderr).toContain("agent-noise");
    const [prompt] = prompts();
    expect(prompt).toContain(id);
    expect(prompt).toContain("Current stage: implement.");
    expect(prompt).toContain(
      `Work only inside the scope of task "${id}". Under .ari/, edit only the task's design, and its contract only when the stage asks for it.`,
    );
  });

  test("feeds failures back and stops when the attempt budget is spent", async () => {
    configureAgent("mkdir -p src && date >> src/partial.txt; exit 3");
    const id = await readyTask(2);

    const result = await ari(repo, ["run", "--agent", "fake", "--task", id, "--json"]);

    expect(result.exitCode).toBe(1);
    const report = JSON.parse(result.stdout) as RunReport;
    expect(report.outcome).toBe("blocked");
    expect(report.turns).toEqual([
      turn({ agentExitCode: 3, ended: "exited", failing: ["checks"], outcome: "failed" }),
      turn({ agentExitCode: 3, ended: "exited", failing: ["checks"], outcome: "blocked" }),
    ]);
    const [first, second] = prompts();
    expect(first).not.toContain("'ari done' failed");
    expect(second).toContain("'ari done' failed (attempt 1 of 2):");
    expect(second).toContain("ls: ");
  });

  test("counts one attempt per turn when the agent runs 'ari done' itself", async () => {
    const marker = join(repo.parent, "second-turn");
    configureAgent(
      `if [ -f '${marker}' ]; then mkdir -p src && echo done > src/feature.txt; fi; touch '${marker}'; ari done`,
    );
    const id = await readyTask(2);

    const result = await ari(repo, ["run", "--agent", "fake", "--json"]);

    expect(result.exitCode).toBe(0);
    const report = JSON.parse(result.stdout) as RunReport;
    expect([report.outcome, report.turns]).toEqual([
      "done",
      [turn({ agentExitCode: 1, ended: "exited", failing: ["checks"], outcome: "failed" }), turn()],
    ]);
    const record = JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as { attempts: number; evidence: unknown[] };
    expect([record.attempts, record.evidence.length]).toEqual([1, 1]);
  });

  test("stops without another attempt when the agent blocks the task", async () => {
    configureAgent("ari task add-the-feature --block 'Which API?'");
    const id = await readyTask();

    const result = await ari(repo, ["run", "--agent", "fake", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout) as RunReport).toEqual({
      agent: "fake",
      outcome: "blocked",
      reason: "Which API?",
      settles: [],
      task: id,
      turns: [turn({ outcome: "blocked" })],
      waitsFor: null,
    });
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`))).toMatchObject({ attempts: 0, question: "Which API?" });
  });

  test("gives the agent the prompt unchanged when it holds replacement patterns", async () => {
    const check = "echo '$$ $& $` $1' && ls src/feature.txt";
    configureAgent("mkdir -p src && touch src/feature.txt");
    await readyTask(1, check);

    await expectOk(repo, ["run", "--agent", "fake"]);

    expect(prompts()[0]).toContain(check);
  });

  test("finishes only its own task when the worktree's pointer moves during a turn", async () => {
    const other = await readyTask(3, "ls src/feature.txt", "Add another feature");
    await expectOk(repo, ["task", other, "--start"]);
    rmSync(join(repo.root, ".git", "ari", "active.json"));
    configureAgent(`printf '{"since":"2026-12-01T00:00:00.000Z","task":"${other}"}' > .git/ari/active.json`);
    const id = await readyTask();

    const result = await ari(repo, ["run", "--agent", "fake", "--task", id, "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.message).toBe(
      `This worktree holds task "${other}", not "${id}", so ari does not finish the stage of either`,
    );
    expect(JSON.parse(repo.read(`.ari/tasks/${other}.json`))).toMatchObject({ attempts: 0, status: "active" });
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`))).toMatchObject({ attempts: 0, status: "active" });
  });

  test("refuses a blocked task that no worktree holds without starting the agent", async () => {
    configureAgent("true");
    const id = await readyTask();
    await expectOk(repo, ["task", id, "--start"]);
    await expectOk(repo, ["task", id, "--block", "Which colour?"]);
    await repo.commitAll("blocked task");
    rmSync(join(repo.root, ".git", "ari", "active.json"));

    const result = await ari(repo, ["run", "--agent", "fake", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.message).toBe(`Task "${id}" is blocked: Which colour?`);
    expect(existsSync(promptLog)).toBe(false);
    expect(existsSync(join(repo.root, ".git", "ari", "active.json"))).toBe(false);
  });

  test("prints the warnings of the stages it finishes, and runs no sleep pass after the task is done", async () => {
    repo.write(".ari/packs/twice.yaml", TWO_STAGE_PACK);
    configureAgent(
      "if [ -f src/feature.txt ]; then mkdir -p .ari/knowledge && printf '<<<<<<< ours\\n' > .ari/knowledge/broken-entry.md; fi; mkdir -p src && echo done > src/feature.txt",
    );
    const id = await readyTask(3, "ls src/feature.txt", "Add the feature", "twice");
    const snapshots = join(repo.root, ".git", "ari", "snapshots");
    mkdirSync(snapshots, { recursive: true });
    chmodSync(snapshots, READ_ONLY);

    const result = await ari(repo, ["run", "--agent", "fake", "--json"]);
    chmodSync(snapshots, WRITABLE);

    expect(result.exitCode).toBe(0);
    expect((JSON.parse(result.stdout) as RunReport).outcome).toBe("done");
    expect(result.stderr).toContain(`ari could not save a snapshot of task "${id}"`);
    expect(result.stderr).not.toContain("sleep pass");
    expect(repo.read(".ari/knowledge/broken-entry.md")).toBe("<<<<<<< ours\n");
    expect(existsSync(join(repo.root, ".git", "ari", "sleep"))).toBe(false);
  });

  test("stops when only a person can pass the stage instead of spending the budget on it", async () => {
    configureAgent("true");
    const id = await readyTask(3, "ls src/feature.txt", "Add the feature", "spec-driven");

    const result = await ari(repo, ["run", "--agent", "fake", "--json"]);
    const text = await ari(repo, ["run", "--agent", "fake"]);

    expect(result.exitCode).toBe(1);
    const reason = `Stage specify of ${id} waits for a person: ask a person to run 'ari approve ${id}'.`;
    expect(JSON.parse(result.stdout) as RunReport).toEqual({
      agent: "fake",
      outcome: "waiting",
      reason,
      settles: [],
      task: id,
      turns: [turn({ failing: ["approval"], outcome: "waiting", stage: "specify" })],
      waitsFor: "approval",
    });
    expect(prompts()).toHaveLength(1);
    expect(text.stdout).toContain(`Task "${id}" is waiting: ${reason}`);
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`))).toMatchObject({ attempts: 0, status: "active" });
  });

  test("ends waiting for a person when the agent changes the frozen contract, and keeps the turn", async () => {
    configureAgent("printf 'One more line.\\n' >> .ari/tasks/add-the-feature.md");
    const id = await readyTask();

    const result = await ari(repo, ["run", "--agent", "fake", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout) as RunReport).toEqual({
      agent: "fake",
      outcome: "waiting",
      reason: `The contract or gates of ${id} changed after they were frozen: ask a person to run 'ari approve ${id} --contract --reason <text>'.`,
      settles: [],
      task: id,
      turns: [turn({ outcome: "waiting", settled: false })],
      waitsFor: "contract",
    });
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`))).toMatchObject({ attempts: 0, status: "active" });
  });

  test("leaves {model} and {prompt} in the prompt text as the repository has them", async () => {
    const check = "echo '{model} and {prompt}' && ls src/feature.txt";
    const config = JSON.parse(repo.read(".ari/config.json"));
    const script = `printf '%s${PROMPT_SEPARATOR}' "$1" >> '${promptLog}'; mkdir -p src && touch src/feature.txt`;
    config.agents = { fake: { command: ["sh", "-c", script, "agent", "{prompt}", "{model}"], model: "m1" } };
    repo.write(".ari/config.json", JSON.stringify(config, null, 2));
    await readyTask(1, check);

    await expectOk(repo, ["run", "--agent", "fake"]);

    expect(prompts()[0]).toContain(check);
  });

  test("never invents an agent command", async () => {
    await readyTask();
    const result = await ari(repo, ["run", "--agent", "claude"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('No agent "claude" is configured');
  });
});
