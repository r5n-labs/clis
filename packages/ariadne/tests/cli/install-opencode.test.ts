import { beforeEach, describe, expect, test } from "bun:test";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installer, prepareInstallation } from "../helpers/installation";
import { OPENCODE_REVIEW_COMMAND, OPENCODE_TASK_COMMAND } from "../helpers/opencode";
import { editConfig } from "../helpers/run";

type Row = { agent: string | null; kind: string; key: string | null; action: string };
type Report = { ok: boolean; dryRun: boolean; targets: Row[]; agents: { agent: string }[] };

const INSTALL_AGENTS = ["claude", "codex", "gemini", "cursor", "copilot"];
const ROUTING = ["--task-agent", "opencode", "--review-agent", "claude"];
const OPENCODE_REVIEWS = ["--task-agent", "claude", "--review-agent", "opencode"];
const REFUSAL = "--review-agent opencode: the opencode preset offers the task role only";

const repo = perTestRepo(() => createRepo({ initialise: false }));
const { install, installJson } = installer<Report>(() => repo);

beforeEach(async () => {
  await prepareInstallation(repo);
});

function routingRows(rows: readonly Row[]): string[][] {
  return rows.filter((row) => row.kind === "routing").map(({ action, key }) => [key ?? "-", action]);
}

describe("ari install with the opencode preset", () => {
  test("--dry-run plans opencode as the task agent and writes nothing", async () => {
    const { report, result } = await installJson(["--agent", "claude", "--hooks", ...ROUTING, "--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(report.dryRun).toBe(true);
    expect(routingRows(report.targets)).toEqual([
      ["agents.opencode", "created"],
      ["agents.claude", "created"],
      ["routing.default", "created"],
      ["review.agent", "created"],
    ]);
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  test("writes opencode as the task agent from its preset beside another reviewer", async () => {
    const { report, result } = await installJson(["--agent", "claude", "--hooks", ...ROUTING]);

    expect(result.exitCode).toBe(0);
    expect(report.ok).toBe(true);
    const config = JSON.parse(repo.read(".ari/config.json"));
    expect(config.agents.opencode).toEqual({ command: OPENCODE_TASK_COMMAND, modelFlag: "--model", roles: ["task"] });
    expect(config.routing.default).toBe("opencode");
    expect(config.review).toMatchObject({ agent: "claude" });
  });

  test("refuses opencode as the review agent with exit 2 and writes nothing", async () => {
    for (const extra of [["--dry-run"], []]) {
      const result = await install(["--agent", "claude", "--hooks", ...OPENCODE_REVIEWS, ...extra]);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(REFUSAL);
      expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    }
  });

  test("refuses a configured opencode task agent as the reviewer with exit 2", async () => {
    await installJson(["--agent", "claude", "--hooks", ...ROUTING]);
    await repo.commitAll("routing");
    const before = repo.read(".ari/config.json");

    const result = await install(["--agent", "claude", "--hooks", ...OPENCODE_REVIEWS]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(REFUSAL);
    expect(repo.read(".ari/config.json")).toBe(before);
  });

  test("accepts a hand-written opencode reviewer", async () => {
    await installJson(["--agent", "claude", "--hooks", ...ROUTING]);
    editConfig(repo, (config) => {
      config.agents = {
        ...config.agents,
        opencode: { command: OPENCODE_TASK_COMMAND, reviewCommand: OPENCODE_REVIEW_COMMAND, roles: ["task", "review"] },
      };
    });

    const { report, result } = await installJson(["--agent", "claude", "--hooks", ...OPENCODE_REVIEWS]);

    expect(result.exitCode).toBe(0);
    expect(report.ok).toBe(true);
    expect(JSON.parse(repo.read(".ari/config.json")).review).toMatchObject({ agent: "opencode" });
  });

  test("the install agent list stays the list of hook adapters", async () => {
    const { report } = await installJson(["--agent", "claude", "--hooks", ...ROUTING, "--dry-run"]);
    const refused = await install(["--agent", "opencode", "--hooks"]);

    expect(report.agents.map((entry) => entry.agent)).toEqual(INSTALL_AGENTS);
    expect(refused.exitCode).toBe(2);
    expect(refused.stderr).toContain('ari install has no agent "opencode"');
    expect(refused.stderr).toContain(`Choose from: ${INSTALL_AGENTS.join(", ")}`);
  });
});
