import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { contractText } from "../helpers/tasks";

type RunReport = {
  task: string;
  agent: string;
  outcome: "done" | "blocked";
  turns: { stage: string; agentExitCode: number; outcome: string; failing: string[] }[];
};

const PROMPT_SEPARATOR = "\n=== turn ===\n";

let repo: TestRepo;
let promptLog: string;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  promptLog = join(repo.parent, "prompts.log");
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["init"]);
});

afterEach(() => {
  repo.dispose();
});

function configureAgent(script: string): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  const command = ["sh", "-c", `printf '%s${PROMPT_SEPARATOR}' "$1" >> '${promptLog}'; ${script}`, "agent", "{prompt}"];
  config.agents = { fake: { command } };
  repo.write(".ari/config.json", JSON.stringify(config, null, 2));
}

async function readyTask(attempts = 3): Promise<string> {
  const created = await ari(repo, ["new", "Add the feature", "--json"]);
  const { id, contractPath } = JSON.parse(created.stdout) as { id: string; contractPath: string };
  repo.write(
    contractPath,
    contractText({
      budget: { attempts },
      checks: { feature: { run: "ls src/feature.txt" } },
      criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
      scope: ["src/**"],
      title: "Add the feature",
    }),
  );
  await repo.commitAll("contract");
  await expectOk(repo, ["ready", id]);
  return id;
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
      task: id,
      turns: [{ agentExitCode: 0, failing: [], outcome: "done", stage: "implement" }],
    });
    expect(result.stderr).toContain("agent-noise");
    const [prompt] = prompts();
    expect(prompt).toContain(id);
    expect(prompt).toContain("Current stage: implement.");
  });

  test("feeds failures back and stops when the attempt budget is spent", async () => {
    configureAgent("exit 3");
    const id = await readyTask(2);

    const result = await ari(repo, ["run", "--agent", "fake", "--task", id, "--json"]);

    expect(result.exitCode).toBe(1);
    const report = JSON.parse(result.stdout) as RunReport;
    expect(report.outcome).toBe("blocked");
    expect(report.turns).toEqual([
      { agentExitCode: 3, failing: ["checks"], outcome: "failed", stage: "implement" },
      { agentExitCode: 3, failing: ["checks"], outcome: "blocked", stage: "implement" },
    ]);
    const [first, second] = prompts();
    expect(first).not.toContain("'ari done' failed");
    expect(second).toContain("'ari done' failed (attempt 1 of 2):");
    expect(second).toContain("ls: ");
  });

  test("never invents an agent command", async () => {
    await readyTask();
    const result = await ari(repo, ["run", "--agent", "claude"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('No agent "claude" is configured');
  });
});
