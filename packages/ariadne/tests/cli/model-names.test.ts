import { beforeEach, describe, expect, test } from "bun:test";
import type { Exit } from "@r5n/cli-core";
import { parseConfig } from "../../src/domain/config";
import type { AgentConfig } from "../../src/domain/types";
import { type AgentInvocation, agentArgv, selectAgent } from "../../src/services/agent-process";
import { ari, expectOk } from "../helpers/cli";
import { exitFrom } from "../helpers/errors";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, prepareInstallation } from "../helpers/installation";
import { DOWN, ENTER, inPty } from "../helpers/pty";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };

const RULE =
  "it starts with a letter or digit, holds only letters, digits and . _ - : / @ + = [ ] # and has at most 200 characters";
const HINT = "Use a model name such as opus, gpt-5.5 or anthropic/claude-sonnet-4";
const INJECTED = "--dangerously-skip-permissions";
const RLO = "\u{202e}";
const HIDDEN = `a${RLO}b`;
const BACKSPACE = "\u007f";
const USAGE_EXIT_CODE = 2;
const FAILURE_EXIT_CODE = 1;
const CLAUDE = { command: ["claude", "-p", "{prompt}"], modelFlag: "--model", roles: ["task", "review"] };
const CODEX = { command: ["codex", "exec", "{prompt}"], modelFlag: "--model", roles: ["task", "review"] };

const repo = perTestRepo(() => createRepo({ initialise: false }));

beforeEach(async () => {
  await prepareInstallation(repo);
  await expectOk(repo, ["install"]);
  await repo.commitAll("install");
});

function configure(extra: Record<string, unknown>): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  repo.write(".ari/config.json", JSON.stringify({ ...config, agents: { claude: CLAUDE, codex: CODEX }, ...extra }));
}

async function failure(args: readonly string[], exitCode: number): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"], { env: { PATH: installationPath(repo) } });
  expect(result.exitCode).toBe(exitCode);
  expect(result.stdout).not.toContain(RLO);
  expect(result.stderr).not.toContain(RLO);
  return (JSON.parse(result.stdout) as Failure).error;
}

describe("a configuration that names a model outside the rule", () => {
  test.each([
    ["a routing string", { routing: { default: `claude:${INJECTED}` } }, "routing.default (model)"],
    ["a routing stage", { routing: { stages: { red: "codex:-c" } } }, "routing.stages.red (model)"],
    ["a routing object", { routing: { review: { agent: "codex", model: "--yolo" } } }, "routing.review.model"],
    ["an agent's model", { agents: { claude: { ...CLAUDE, model: HIDDEN } } }, "agents.claude.model"],
    ["the review model", { review: { agent: "codex", command: null, model: "-m" } }, "review.model"],
  ])("fails to parse in every command when it is %s", async (_kind, extra, path) => {
    configure(extra);

    for (const args of [["check"], ["agents", "list"], ["next"]]) {
      const error = await failure(args, FAILURE_EXIT_CODE);
      expect(error.message).toBe(`Invalid config: ${path} must be a model name: ${RULE}`);
      expect(error.hint).toBe("Fix the reported value in .ari/config.json");
    }
  });

  test("still parses OpenCode's provider/model#variant form", async () => {
    configure({ routing: { default: "claude:openai/gpt-5#high" } });

    const result = await ari(repo, ["agents", "list", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).routing.default).toEqual({ agent: "claude", model: "openai/gpt-5#high" });
  });
});

describe("a model flag outside the rule", () => {
  test.each([
    [["run", "--model=--yolo"], "--model"],
    [["review", `--model=${INJECTED}`], "--model"],
    [["agents", "add", "claude", "--model=--yolo"], "--model"],
    [["agents", "add", "codex", `--model=${HIDDEN}`], "--model"],
    [["install", "--task-agent", "claude", "--review-agent", "codex", "--task-model=--yolo", "--yes"], "--task-model"],
    [["install", "--task-agent", "claude", "--review-agent", "codex", "--review-model=-x", "--yes"], "--review-model"],
  ])("%p exits 2 naming the flag and writes nothing", async (args, flag) => {
    const before = repo.read(".ari/config.json");

    const error = await failure(args, USAGE_EXIT_CODE);

    expect(error).toMatchObject({ _tag: "UsageError", hint: HINT, message: `${flag} must be a model name: ${RULE}` });
    expect(repo.read(".ari/config.json")).toBe(before);
    expect((await repo.git("status", "--porcelain")).trim()).toBe("");
  });

  test("a model inside the rule still reaches the configuration", async () => {
    const result = await ari(repo, ["agents", "add", "codex", "--model=openai/gpt-5#high", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(repo.read(".ari/config.json")).agents.codex.model).toBe("openai/gpt-5#high");
  });
});

describe("the guided routing step of ari install", () => {
  test("asks again with the rule when a typed model breaks it, then writes the valid one", async () => {
    const run = await inPty(
      repo,
      ["install", "--agent", "claude,codex", "--hooks"],
      [
        { keys: ["y"], prompt: "Run tasks and reviews on different agents or models?" },
        { keys: [ENTER], prompt: "Which agent implements tasks?" },
        { keys: [..."--yolo", ENTER], prompt: "Model for claude on tasks" },
        { keys: [...BACKSPACE.repeat("--yolo".length), ..."opus", ENTER], shown: "The model must be a model name" },
        { keys: [ENTER], prompt: "Which agent reviews changes?" },
        { keys: [ENTER], prompt: "Model for codex on reviews" },
        { keys: ["y"], prompt: "Write these changes?" },
      ],
      { PATH: installationPath(repo) },
    );

    expect(run.exitCode).toBe(0);
    expect(run.transcript).toContain("The model must be a model name: it starts with a letter or digit");
    const config = JSON.parse(repo.read(".ari/config.json"));
    expect(config.routing.default).toBe("claude:opus");
    expect(config.review.agent).toBe("codex");
    expect(JSON.stringify(config)).not.toContain("--yolo");
  });

  test("keeps the empty answer as the agent CLI's own model", async () => {
    const run = await inPty(
      repo,
      ["install", "--agent", "claude,codex", "--hooks"],
      [
        { keys: ["y"], prompt: "Run tasks and reviews on different agents or models?" },
        { keys: [DOWN, ENTER], prompt: "Which agent implements tasks?" },
        { keys: [ENTER], prompt: "Model for codex on tasks" },
        { keys: [ENTER], prompt: "Which agent reviews changes?" },
        { keys: [ENTER], prompt: "Model for claude on reviews" },
        { keys: ["y"], prompt: "Write these changes?" },
      ],
      { PATH: installationPath(repo) },
    );

    expect(run.exitCode).toBe(0);
    expect(run.transcript).not.toContain("must be a model name");
    expect(JSON.parse(repo.read(".ari/config.json")).routing.default).toBe("codex");
  });
});

describe("agentArgv and selectAgent with a model that bypassed parsing", () => {
  const appending: AgentConfig = { command: ["tool", "-p", "{prompt}"], modelFlag: "--model" };
  const placing: AgentConfig = { command: ["gemini", "-p", "{prompt}", "--model={model}"] };
  const config = parseConfig({ agents: { appending, placing } });

  function refused(run: () => unknown): Exit {
    const error = exitFrom(run);
    expect(error._tag).toBe("AgentModelInvalid");
    expect(error.exitCode).toBe(FAILURE_EXIT_CODE);
    expect(error.message).not.toContain(RLO);
    return error;
  }

  test.each([
    ["appending", "--yolo"],
    ["placing", "--yolo"],
    ["appending", HIDDEN],
    ["placing", "#variant"],
  ])("agentArgv refuses the model of %s agent %p before it builds the argv", (name, model) => {
    const agent = name === "appending" ? appending : placing;
    const invocation: AgentInvocation = { config: agent, model, name, role: "task" };

    const error = refused(() => agentArgv(invocation, "the prompt"));

    expect(error.message).toStartWith(`The model "`);
    expect(error.message).toEndWith(`" of agent "${name}" is not a model name`);
    expect(error.hint).toBe(`${HINT}; ${RULE}`);
  });

  test.each([["appending"], ["placing"]])("selectAgent refuses it for %s from each source", (name) => {
    refused(() => selectAgent(config, { agent: name, model: "--yolo", role: "task", route: null }));
    refused(() => selectAgent(config, { role: "task", route: { agent: name, model: INJECTED } }));
    const stored = { ...config, agents: { [name]: { ...(config.agents[name] as AgentConfig), model: "-m" } } };
    refused(() => selectAgent(stored, { role: "task", route: null, agent: name }));
  });

  test("a valid model still reaches both forms", () => {
    expect(agentArgv({ config: appending, model: "openai/gpt-5#high", name: "a", role: "task" }, "p")).toEqual([
      "tool",
      "-p",
      "p",
      "--model",
      "openai/gpt-5#high",
    ]);
    expect(agentArgv({ config: placing, model: "opus", name: "p", role: "task" }, "p")).toEqual([
      "gemini",
      "-p",
      "p",
      "--model=opus",
    ]);
  });
});
