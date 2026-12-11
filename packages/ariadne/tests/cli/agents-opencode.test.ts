import { beforeEach, describe, expect, test } from "bun:test";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { OPENCODE_REVIEW_COMMAND, OPENCODE_TASK_COMMAND, opencodeStub } from "../helpers/opencode";
import { editConfig } from "../helpers/run";
import { contractText } from "../helpers/tasks";

type Change = { name: string; action: string; preset?: string; entry?: Record<string, unknown> };
type Review = { ok: boolean; problems: string[]; verdict: string | null; model: string | null };
type RunReport = { outcome: string; turns: { agent: string; model: string | null }[] };

const MODEL = "anthropic/claude-sonnet-4-5#high";
const BYPASS_FLAGS = [
  "--auto",
  "--dangerously-skip-permissions",
  "bypassPermissions",
  "--yolo",
  "--full-auto",
  "danger-full-access",
];

const repo = perTestRepo(() => createRepo({ initialise: false }));

beforeEach(async () => {
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
});

function agents(): Record<string, { command: string[]; reviewCommand?: string[] }> {
  return JSON.parse(repo.read(".ari/config.json")).agents;
}

describe("the opencode preset", () => {
  test("writes only the build command with --model and the task role, without a bypass flag", async () => {
    const task = await ariJson<Change>(repo, ["agents", "add", "opencode"]);

    expect(task).toEqual({
      action: "updated",
      entry: { command: OPENCODE_TASK_COMMAND, modelFlag: "--model", roles: ["task"] },
      name: "opencode",
      preset: "opencode",
    });
    for (const entry of Object.values(agents())) {
      const words = [...entry.command, ...(entry.reviewCommand ?? [])];
      expect(words.filter((word) => BYPASS_FLAGS.some((flag) => word.includes(flag)))).toEqual([]);
    }
  });

  test("refuses the review and both roles and writes nothing", async () => {
    const before = repo.read(".ari/config.json");
    for (const role of ["review", "both"]) {
      const result = await ari(repo, ["agents", "add", "opencode", "--role", role]);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("the opencode preset offers the task role only");
      expect(result.stderr).toContain("no read-only mode");
      expect(result.stderr).toContain("review with one of: claude, codex, gemini");
      expect(repo.read(".ari/config.json")).toBe(before);
    }
  });

  test("names opencode among the presets when a preset is unknown", async () => {
    const result = await ari(repo, ["agents", "add", "aider"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("Choose one of: claude, codex, gemini, opencode");
  });

  test("a hand-written opencode reviewer puts the model flag and its value after the message", async () => {
    const stub = opencodeStub(repo);
    editConfig(repo, (config) => {
      config.agents = {
        ...config.agents,
        opencode: { command: OPENCODE_REVIEW_COMMAND, model: MODEL, modelFlag: "--model", roles: ["review"] },
      };
      config.review = { agent: "opencode", command: null };
    });
    await startedTask(repo, {
      checks: { works: { run: "true" } },
      criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
      scope: ["src/**"],
      title: "Change the feature",
    });
    repo.write("src/app.txt", "v2\n");

    const result = await ari(repo, ["review", "--agent", "opencode", "--json"], { env: stub.env });
    const report = JSON.parse(result.stdout) as Review;

    expect(report).toMatchObject({ model: MODEL, ok: true, problems: [], verdict: "pass" });
    const argv = stub.argv();
    expect(argv.slice(0, 4)).toEqual(OPENCODE_REVIEW_COMMAND.slice(1, 5));
    expect(argv[4]).toContain("src/app.txt");
    expect(argv.slice(5)).toEqual(["--model", MODEL]);
  });

  test("a run puts the model flag and its value after the message", async () => {
    const stub = opencodeStub(repo);
    await expectOk(repo, ["agents", "add", "opencode", "--model", MODEL]);
    editConfig(repo, (config) => {
      config.routing = { default: "opencode" };
    });
    const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Add the feature"]);
    repo.write(
      created.contractPath,
      contractText({
        checks: { feature: { run: "ls src/feature.txt" } },
        criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
        scope: ["src/**"],
        title: "Add the feature",
      }),
    );
    await repo.commitAll(`contract ${created.id}`);
    await expectOk(repo, ["task", created.id, "--ready"]);

    const result = await ari(repo, ["run", "--json"], { env: stub.env });
    const report = JSON.parse(result.stdout) as RunReport;

    expect(report.outcome).toBe("done");
    expect(report.turns.map(({ agent, model }) => [agent, model])).toEqual([["opencode", MODEL]]);
    const argv = stub.argv();
    expect(argv.slice(0, 4)).toEqual(OPENCODE_TASK_COMMAND.slice(1, 5));
    expect(argv[4]).toContain(created.id);
    expect(argv.slice(5)).toEqual(["--model", MODEL]);
  });
});
