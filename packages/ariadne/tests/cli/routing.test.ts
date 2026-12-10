import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { contractText } from "../helpers/tasks";

type Turn = { stage: string; agent: string; model: string | null; timedOut: boolean; outcome: string };
type RunReport = { agent: string | null; outcome: string; turns: Turn[] };

const FEATURE = "src/feature.txt";

const repo = perTestRepo(() => createRepo({ initialise: false }));
let log: string;

beforeEach(async () => {
  log = join(repo.parent, "agents.log");
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
});

function agent(name: string, script: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { command: ["sh", "-c", `shift; echo "${name} $*" >> '${log}'; ${script}`, name, "{prompt}"], ...extra };
}

const NO_RETRIES = { run: { retries: 0, retryDelaySeconds: 0 } };

function configure(
  agents: Record<string, unknown>,
  routing: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  repo.write(".ari/config.json", JSON.stringify({ ...config, agents, routing, ...extra }, null, 2));
}

async function readyTask(pack = "basic", attempts = 3): Promise<string> {
  const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Add the feature"]);
  repo.write(
    created.contractPath,
    contractText({
      budget: { attempts },
      checks: { feature: { run: `test -f ${FEATURE}` } },
      criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
      pack,
      scope: ["src/**"],
      title: "Add the feature",
    }),
  );
  await repo.commitAll("contract");
  await expectOk(repo, ["task", created.id, "--ready"]);
  return created.id;
}

function agentLines(): string[] {
  return readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split(" ")[0] ?? "");
}

async function status(id: string): Promise<string> {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`)).status;
}

describe("ari run without --agent", () => {
  test("routes each stage to its agent and model, and records both in the turns", async () => {
    configure(
      {
        builder: agent("builder", `mkdir -p src && touch ${FEATURE}`, { model: "steady", modelFlag: "--model" }),
        tester: {
          command: ["sh", "-c", `echo "tester model=$2" >> '${log}'`, "tester", "{prompt}", "{model}"],
          model: "unused",
        },
      },
      { default: "builder", stages: { red: "tester:sharp" } },
    );
    const id = await readyTask("tdd");

    const result = await ari(repo, ["run", "--json"]);

    expect(result.exitCode).toBe(0);
    const report = JSON.parse(result.stdout) as RunReport;
    expect(report.agent).toBeNull();
    expect(
      report.turns.map(({ agent: name, model, outcome, stage, timedOut }) => ({
        model,
        name,
        outcome,
        stage,
        timedOut,
      })),
    ).toEqual([
      { model: "sharp", name: "tester", outcome: "advanced", stage: "red", timedOut: false },
      { model: "steady", name: "builder", outcome: "advanced", stage: "green", timedOut: false },
      { model: "steady", name: "builder", outcome: "done", stage: "refactor", timedOut: false },
    ]);
    expect(readFileSync(log, "utf8")).toContain("tester model=sharp\n");
    expect(readFileSync(log, "utf8").match(/--model steady/g)).toHaveLength(2);
    expect(await status(id)).toBe("done");
  });

  test("--agent and --model override the routing and the agent's own model", async () => {
    configure(
      {
        builder: agent("builder", `mkdir -p src && touch ${FEATURE}`, { model: "steady", modelFlag: "-m" }),
        other: agent("other", "exit 1", { modelFlag: "--model" }),
      },
      { default: { agent: "other", model: "ignored" } },
      NO_RETRIES,
    );
    await readyTask();

    const report = await ariJson<RunReport>(repo, ["run", "--agent", "builder", "--model", "bold"]);

    expect(report.agent).toBe("builder");
    expect(report.turns.map((turn) => [turn.agent, turn.model])).toEqual([["builder", "bold"]]);
    expect(agentLines()).toEqual(["builder"]);
    expect(readFileSync(log, "utf8")).toContain("-m bold\n");

    await readyTaskAgain();
    const routed = await ariJson<RunReport>(repo, ["run", "--model", "loud"]);
    expect(routed.outcome).toBe("unavailable");
    expect(routed.turns).toEqual([expect.objectContaining({ agent: "other", model: "loud", outcome: "silent" })]);
    expect(readFileSync(log, "utf8")).toContain("other --model loud\n");
  });

  test.each([
    [[], {}, {}, "No task agent is chosen"],
    [
      ["--agent", "plain", "--model", "x"],
      { plain: agent("plain", "true") },
      {},
      'Agent "plain" has no way to take the model "x"',
    ],
    [
      [],
      { slot: { command: ["sh", "-c", "true", "slot", "{prompt}", "{model}"] } },
      { default: "slot" },
      'Agent "slot" needs a model',
    ],
    [
      ["--agent", "judge"],
      { judge: agent("judge", "true", { roles: ["review"] }) },
      {},
      'Agent "judge" is not configured as a task agent',
    ],
    [
      [],
      { a: agent("a", "true"), b: { command: ["b"] } },
      { default: "a", stages: { green: "b" } },
      'The command of agent "b" has no {prompt} argument',
    ],
  ])("refuses %j before it starts the task", async (flags, agents, routing, message) => {
    configure(agents, routing);
    const id = await readyTask();

    const result = await ari(repo, ["run", ...flags, "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.message).toContain(message);
    expect(await status(id)).toBe("ready");
  });

  test("refuses a stage of the task's pack that no route covers before it starts the task", async () => {
    configure({ tester: agent("tester", "true") }, { default: null, stages: { green: "tester" } });
    const id = await readyTask("tdd");

    const result = await ari(repo, ["run", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "NoAgentChosen" });
    expect(await status(id)).toBe("ready");
  });
});

describe("agent limits", () => {
  test("stops an agent and its process group at timeoutSeconds", async () => {
    const pidFile = join(repo.parent, "child.pid");
    configure(
      { slow: agent("slow", `sleep 60 & echo $! > '${pidFile}'; wait`, { timeoutSeconds: 1 }) },
      {},
      NO_RETRIES,
    );
    await readyTask("basic", 1);
    const started = performance.now();

    const report = await ariJson<RunReport>(repo, ["run", "--agent", "slow"]);

    expect(performance.now() - started).toBeLessThan(20_000);
    expect(report.outcome).toBe("unavailable");
    expect(report.turns).toEqual([expect.objectContaining({ agent: "slow", outcome: "silent", timedOut: true })]);
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    expect(alive(pid)).toBe(false);
  });

  test("passes only the listed environment variables when env is set, never git's location", async () => {
    const dump = join(repo.parent, "env.txt");
    configure({
      listed: agent("listed", `env > '${dump}'; mkdir -p src && touch ${FEATURE}`, { env: ["ARI_ALLOWED", "GIT_DIR"] }),
    });
    await readyTask();

    await ari(repo, ["run", "--agent", "listed", "--json"], {
      env: { ARI_ALLOWED: "yes", ARI_HIDDEN: "no", GIT_DIR: join(repo.root, ".git") },
    });

    const names = readFileSync(dump, "utf8")
      .split("\n")
      .map((line) => line.split("=")[0]);
    expect(names).toContain("ARI_ALLOWED");
    expect(names).toContain("PATH");
    expect(names).toContain("HOME");
    expect(names).not.toContain("ARI_HIDDEN");
    expect(names).not.toContain("GIT_DIR");
  });

  test("gives an agent without env or inheritEnv only the base environment", async () => {
    const dump = join(repo.parent, "env.txt");
    configure({ plain: agent("plain", `env > '${dump}'; mkdir -p src && touch ${FEATURE}`) });
    await readyTask();

    await ari(repo, ["run", "--agent", "plain", "--json"], {
      env: { ARI_HIDDEN: "no", ARI_TOKEN: "synthetic-token", GIT_DIR: join(repo.root, ".git") },
    });

    const names = environmentNames(dump);
    expect(names).toContain("PATH");
    expect(names).toContain("HOME");
    expect(names).not.toContain("ARI_HIDDEN");
    expect(names).not.toContain("ARI_TOKEN");
    expect(names).not.toContain("GIT_DIR");
  });

  test("passes the whole environment but git's location to an agent with inheritEnv", async () => {
    const dump = join(repo.parent, "env.txt");
    configure({ broad: agent("broad", `env > '${dump}'; mkdir -p src && touch ${FEATURE}`, { inheritEnv: true }) });
    await readyTask();

    await ari(repo, ["run", "--agent", "broad", "--json"], {
      env: { ARI_HIDDEN: "no", GIT_DIR: join(repo.root, ".git") },
    });

    const names = environmentNames(dump);
    expect(names).toContain("ARI_HIDDEN");
    expect(names).toContain("PATH");
    expect(names).not.toContain("GIT_DIR");
  });
});

function environmentNames(file: string): string[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.split("=")[0] ?? "");
}

async function readyTaskAgain(): Promise<void> {
  const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Another feature"]);
  repo.write(
    created.contractPath,
    contractText({
      checks: { feature: { run: "test -f src/other.txt" } },
      criteria: [{ checks: ["feature"], id: "AC-1", text: "The other file exists" }],
      scope: ["src/**"],
      title: "Another feature",
    }),
  );
  await repo.commitAll("another contract");
  await expectOk(repo, ["task", created.id, "--ready"]);
}
