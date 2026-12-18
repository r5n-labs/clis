import { describe, expect, test } from "bun:test";
import { parseConfig } from "../../src/domain/config";
import {
  isModelName,
  MAX_MODEL_NAME_LENGTH,
  MODEL_NAME_RULE,
  modelNameProblem,
  readModelName,
} from "../../src/domain/model-name";
import { ValidationError } from "../../src/domain/validate";
import { exitFrom } from "../helpers/errors";

const RULE =
  "it starts with a letter or digit, holds only letters, digits and . _ - : / @ + = [ ] # and has at most 200 characters";
const LONGEST = `m${"x".repeat(MAX_MODEL_NAME_LENGTH - 1)}`;
const HIDDEN = "a\u{202e}b";

function validationMessage(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof ValidationError) return error.message;
    throw error;
  }
  throw new Error("Expected a ValidationError, but nothing was thrown");
}

describe("a model name", () => {
  test.each([
    ["opus"],
    ["gpt-5.5"],
    ["anthropic/claude-sonnet-4"],
    ["llama3.1:8b"],
    ["claude-opus-4@20250514"],
    ["opus[1m]"],
    ["openai/gpt-5#high"],
    ["anthropic.claude-3-sonnet-20240229-v1:0"],
    ["a+b=c_d"],
    ["5"],
    [LONGEST],
  ])("accepts %s", (name) => {
    expect(isModelName(name)).toBe(true);
  });

  test.each([
    ["-m"],
    ["--dangerously-skip-permissions"],
    [".hidden"],
    ["#variant"],
    ["_private"],
    ["two words"],
    ["tab\there"],
    ["line\nbreak"],
    ["bell\u0007"],
    [HIDDEN],
    ["café"],
    ["semi;colon"],
    ["quote'd"],
    [""],
    [`${LONGEST}x`],
  ])("refuses %p", (name) => {
    expect(isModelName(name)).toBe(false);
  });

  test("states its rule with the length limit", () => {
    expect(MODEL_NAME_RULE).toBe(RULE);
    expect(modelNameProblem("--model")).toBe(`--model must be a model name: ${RULE}`);
  });
});

describe("readModelName", () => {
  test("returns a valid model as it is", () => {
    expect(readModelName("openai/gpt-5#high", "review.model")).toBe("openai/gpt-5#high");
  });

  test("names the path and the rule for a model outside the rule", () => {
    expect(validationMessage(() => readModelName("--yolo", "agents.a.model"))).toBe(
      `agents.a.model must be a model name: ${RULE}`,
    );
  });

  test.each([[""], ["   "]])("keeps 'must not be empty' for %p", (value) => {
    expect(validationMessage(() => readModelName(value, "routing.default (model)"))).toBe(
      "routing.default (model) must not be empty",
    );
  });

  test("refuses a value that is not a string", () => {
    expect(validationMessage(() => readModelName(5, "review.model"))).toBe("review.model must be a string");
  });
});

describe("the configuration with a model outside the rule", () => {
  const agents = { claude: { command: ["claude", "{prompt}"], modelFlag: "--model", roles: ["task", "review"] } };

  test.each([
    [{ agents, routing: { default: "claude:--dangerously-skip-permissions" } }, "routing.default (model)"],
    [{ agents, routing: { stages: { red: "claude: opus" } } }, "routing.stages.red (model)"],
    [{ agents, routing: { review: { agent: "claude", model: "-x" } } }, "routing.review.model"],
    [{ agents: { claude: { ...agents.claude, model: "--yolo" } } }, "agents.claude.model"],
    [{ agents, review: { agent: "claude", command: null, model: HIDDEN } }, "review.model"],
  ])("fails to parse, naming the path and the rule", (config, path) => {
    const failure = exitFrom(() => parseConfig(config));

    expect(failure.message).toBe(`Invalid config: ${path} must be a model name: ${RULE}`);
    expect(failure.hint).toBe("Fix the reported value in .ari/config.json");
  });

  test("still parses every model that fits the rule", () => {
    const config = parseConfig({
      agents: { claude: { ...agents.claude, model: "opus[1m]" } },
      review: { agent: "claude", command: null, model: "anthropic/claude-sonnet-4" },
      routing: { default: "claude:openai/gpt-5#high", review: { agent: "claude", model: "llama3.1:8b" } },
    });

    expect(config.routing.default).toEqual({ agent: "claude", model: "openai/gpt-5#high" });
    expect(config.routing.review).toEqual({ agent: "claude", model: "llama3.1:8b" });
    expect(config.review.model).toBe("anthropic/claude-sonnet-4");
    expect(config.agents.claude?.model).toBe("opus[1m]");
  });
});
