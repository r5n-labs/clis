import { describe, expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { DEFAULT_CONFIG, parseConfig } from "../../src/domain/config";
import { availablePacks, gatesHash } from "../../src/domain/packs";
import { trustSubject } from "../../src/services/trust/subject";
import { exitFrom } from "../helpers/errors";

const DESIGN_DEFAULTS = {
  agents: {},
  checkTimeoutSeconds: 300,
  context: { briefBytes: 2000, budget: 6000, journalTail: 20 },
  hooks: { brief: true },
  knowledge: {
    decayAfterTasks: 25,
    duplicateSimilarity: 0.95,
    maxBytes: 60000,
    maxEntryBytes: 1200,
    mergeSimilarity: 0.75,
    rehearsalTasks: 10,
    sleepOnStop: false,
  },
  pack: "basic",
  regression: { setup: [] },
  requireTask: false,
  review: { command: null },
  routing: { default: null, review: null, stages: {} },
  snapshots: { auto: true, keep: 25 },
  testGlobs: [
    "**/*.test.*",
    "**/*.spec.*",
    "**/*_test.*",
    "**/*-test.{js,cjs,mjs,ts,cts,mts}",
    "**/test-*.{js,cjs,mjs,ts,cts,mts}",
    "**/test.{js,cjs,mjs,ts,cts,mts}",
    "**/test_*.py",
    "**/test/**",
    "**/tests/**",
    "**/__tests__/**",
  ],
};

const RUN_DEFAULTS = {
  branch: "ari/integration",
  copy: [],
  retries: 2,
  retryDelaySeconds: 60,
  setup: [],
  turnTimeoutSeconds: 3600,
  usage: {},
  watchIntervalSeconds: 60,
  workers: 1,
  worktrees: ".ari-worktrees",
};

describe("DEFAULT_CONFIG", () => {
  test("matches the configuration documented in the design", () => {
    expect(DEFAULT_CONFIG).toEqual(DESIGN_DEFAULTS);
  });
});

describe("parseConfig", () => {
  test("reads the run queue keys", () => {
    const config = parseConfig({
      run: { branch: "work/queue", copy: [".env", "config/*.local"], setup: [["bun", "install"]], worktrees: "~/wt" },
    });

    expect(config.run).toMatchObject({
      branch: "work/queue",
      copy: [".env", "config/*.local"],
      setup: [["bun", "install"]],
      worktrees: "~/wt",
    });
  });

  test("reads the watch interval and keeps the other run defaults", () => {
    expect(parseConfig({ run: { watchIntervalSeconds: 5 } }).run).toEqual({ ...RUN_DEFAULTS, watchIntervalSeconds: 5 });
    expect(parseConfig({ run: { watchIntervalSeconds: 3600 } }).run.watchIntervalSeconds).toBe(3600);
  });

  test("reads run.notify with its defaults, and leaves it out when it is not set", () => {
    expect(parseConfig({ run: { notify: { command: ["notify-send", "ari"] } } }).run.notify).toEqual({
      command: ["notify-send", "ari"],
      env: [],
      timeoutSeconds: 10,
    });
    expect(
      parseConfig({ run: { notify: { command: ["post"], env: ["CHAT_TOKEN"], timeoutSeconds: 60 } } }).run.notify,
    ).toEqual({ command: ["post"], env: ["CHAT_TOKEN"], timeoutSeconds: 60 });
    expect("notify" in parseConfig({}).run).toBe(false);
    expect("notify" in parseConfig({ run: { workers: 2 } }).run).toBe(false);
  });

  test("returns an independent copy of the defaults for an empty object", () => {
    const config = parseConfig({});
    config.testGlobs.push("extra/**");
    config.knowledge.maxBytes = 1;

    expect(parseConfig({})).toEqual({ ...DESIGN_DEFAULTS, run: RUN_DEFAULTS });
  });

  test("merges nested sections over the defaults and replaces lists", () => {
    const config = parseConfig({
      $schema: "./schema.json",
      agents: { claude: { command: ["claude", "-p", "{prompt}"] } },
      context: { budget: 2000 },
      knowledge: { maxBytes: 9000 },
      regression: { setup: ["bun install"] },
      requireTask: true,
      review: { command: "bun run review" },
      testGlobs: ["spec/**"],
    });

    expect(config).toEqual({
      ...DESIGN_DEFAULTS,
      run: RUN_DEFAULTS,
      agents: { claude: { command: ["claude", "-p", "{prompt}"] } },
      context: { briefBytes: 2000, budget: 2000, journalTail: 20 },
      knowledge: { ...DESIGN_DEFAULTS.knowledge, maxBytes: 9000 },
      regression: { setup: ["bun install"] },
      requireTask: true,
      review: { command: "bun run review" },
      testGlobs: ["spec/**"],
    });
  });

  test("reads the sleep settings and lets the rehearsal be switched off", () => {
    expect(parseConfig({ knowledge: { rehearsalTasks: 0, sleepOnStop: true } }).knowledge).toEqual({
      ...DESIGN_DEFAULTS.knowledge,
      rehearsalTasks: 0,
      sleepOnStop: true,
    });
  });

  test("reads the session brief settings and keeps the default of the one that is left out", () => {
    expect(parseConfig({ context: { briefBytes: 500 } }).context).toEqual({
      briefBytes: 500,
      budget: 6000,
      journalTail: 20,
    });
    expect(parseConfig({ hooks: { brief: false } }).hooks).toEqual({ brief: false });
    expect(parseConfig({ hooks: {} }).hooks).toEqual({ brief: true });
  });

  test("reads the snapshot settings and keeps the default of the one that is left out", () => {
    expect(parseConfig({ snapshots: { auto: false } }).snapshots).toEqual({ auto: false, keep: 25 });
    expect(parseConfig({ snapshots: { keep: 3 } }).snapshots).toEqual({ auto: true, keep: 3 });
  });

  test.each([
    [[], "config must be an object"],
    [{ chekTimeoutSeconds: 10 }, 'config has unknown key "chekTimeoutSeconds"'],
    [{ checkTimeoutSeconds: 0 }, "checkTimeoutSeconds must be a positive number"],
    [{ checkTimeoutSeconds: "300" }, "checkTimeoutSeconds must be a positive number"],
    [{ requireTask: "yes" }, "requireTask must be true or false"],
    [{ pack: "Basic Pack" }, "pack must be lower-case letters and digits separated by single hyphens"],
    [{ testGlobs: ["/etc/**"] }, "testGlobs[0] must be relative to the repository root"],
    [{ testGlobs: "**/*.test.*" }, "testGlobs must be a list"],
    [{ testGlobs: ["src/checks/"] }, "testGlobs[0] ends with /, so it matches no file; use a pattern such as dir/**"],
    [{ regression: { setup: [""] } }, "regression.setup[0] must not be empty"],
    [{ review: { command: "  " } }, "review.command must be a command or null"],
    [{ review: { command: 5 } }, "review.command must be a string or null"],
    [{ context: { journalTail: -1 } }, "context.journalTail must be a non-negative integer"],
    [{ context: { budget: 1.5 } }, "context.budget must be a positive integer"],
    [{ knowledge: { duplicateSimilarity: 1.5 } }, "knowledge.duplicateSimilarity must be a number greater than 0"],
    [
      { knowledge: { mergeSimilarity: 0.99 } },
      "knowledge.mergeSimilarity must not exceed knowledge.duplicateSimilarity",
    ],
    [{ knowledge: { maxEntryBytes: 70000 } }, "knowledge.maxEntryBytes must not exceed knowledge.maxBytes"],
    [{ knowledge: { rehearsalTasks: -1 } }, "knowledge.rehearsalTasks must be a non-negative integer"],
    [{ knowledge: { rehearsalTasks: 2.5 } }, "knowledge.rehearsalTasks must be a non-negative integer"],
    [{ knowledge: { sleepOnStop: "yes" } }, "knowledge.sleepOnStop must be true or false"],
    [{ context: { briefBytes: 0 } }, "context.briefBytes must be a positive integer"],
    [{ context: { briefBytes: 99.5 } }, "context.briefBytes must be a positive integer"],
    [{ hooks: { brief: "yes" } }, "hooks.brief must be true or false"],
    [{ hooks: { digest: true } }, 'hooks has unknown key "digest"'],
    [{ snapshots: { keep: 0 } }, "snapshots.keep must be a positive integer"],
    [{ snapshots: { keep: 2.5 } }, "snapshots.keep must be a positive integer"],
    [{ snapshots: { auto: "yes" } }, "snapshots.auto must be true or false"],
    [{ snapshots: { retain: 3 } }, 'snapshots has unknown key "retain"'],
    [{ agents: { claude: { command: [] } } }, "agents.claude.command must not be empty"],
    [
      { agents: { Claude: { command: ["claude"] } } },
      'agent name must be lower-case letters and digits separated by single hyphens, got "Claude"',
    ],
    [{ agents: { claude: { cmd: ["claude"] } } }, 'agents.claude has unknown key "cmd"'],
    [
      { agents: { a: { command: ["a"], env: ["API_KEY=secret"] } } },
      "agents.a.env[0] must be an environment variable name, not a value",
    ],
    [{ agents: { a: { command: ["a"], env: ["HOME", "HOME"] } } }, 'agents.a.env repeats "HOME"'],
    [{ agents: { a: { command: ["a"], inheritEnv: "yes" } } }, "agents.a.inheritEnv must be true or false"],
    [
      { agents: { a: { command: ["a"], env: ["HOME"], inheritEnv: true } } },
      "agents.a.inheritEnv and agents.a.env are alternatives; set only one of them",
    ],
    [{ agents: { a: { command: ["a"], roles: ["task", "deploy"] } } }, "agents.a.roles[1] must be one of task, review"],
    [{ agents: { a: { command: ["a"], roles: [] } } }, "agents.a.roles must name at least one role"],
    [
      { agents: { a: { command: ["a"], modelFlag: "model" } } },
      'agents.a.modelFlag must be an option such as "--model"',
    ],
    [{ agents: { a: { command: ["a"], timeoutSeconds: 0 } } }, "agents.a.timeoutSeconds must be a positive number"],
    [{ agents: { a: { command: ["a"], reviewCommand: [] } } }, "agents.a.reviewCommand must not be empty"],
    [{ routing: { default: "codex" } }, 'routing.default names agent "codex", which agents does not define'],
    [
      { agents: { claude: { command: ["claude"] } }, routing: { stages: { red: "codex:gpt-5.5" } } },
      'routing.stages.red names agent "codex", which agents does not define',
    ],
    [
      { agents: { claude: { command: ["claude"] } }, routing: { review: "claude" } },
      'routing.review names agent "claude", whose roles do not include "review"; add it to agents.claude.roles',
    ],
    [
      { agents: { r: { command: ["r"], roles: ["review"] } }, routing: { default: "r" } },
      'routing.default names agent "r", whose roles do not include "task"; add it to agents.r.roles',
    ],
    [{ routing: { default: "Codex:x" } }, "routing.default (agent) must be lower-case letters and digits"],
    [{ routing: { default: "codex:" } }, "routing.default (model) must not be empty"],
    [{ routing: { stages: { red: null } } }, "routing.stages.red must name an agent"],
    [{ routing: { review: { agent: "codex", effort: "high" } } }, 'routing.review has unknown key "effort"'],
    [{ routing: { fallback: "codex" } }, 'routing has unknown key "fallback"'],
    [
      { agents: { r: { command: ["r"], roles: ["review"] } }, review: { agent: "r", command: "bun run review" } },
      "review.command and review.agent are alternatives; set only one of them",
    ],
    [{ review: { model: "gpt-5.5" } }, "review.model needs review.agent"],
    [{ review: { agent: "codex" } }, 'review.agent names agent "codex", which agents does not define'],
    [
      { agents: { codex: { command: ["codex"] } }, review: { agent: "codex" } },
      'review.agent names agent "codex", whose roles do not include "review"; add it to agents.codex.roles',
    ],
    [
      { run: { branch: "bad..name" } },
      "run.branch \"bad..name\" is not a valid branch name ('git check-ref-format --branch' refuses it)",
    ],
    [
      { run: { branch: "ari/task/x" } },
      'run.branch "ari/task/x" must not be ari/task or lie under ari/task/, where ari keeps its task branches',
    ],
    [
      { run: { branch: "ari/task" } },
      'run.branch "ari/task" must not be ari/task or lie under ari/task/, where ari keeps its task branches',
    ],
    [
      { run: { branch: "work/queue.lock" } },
      "run.branch \"work/queue.lock\" is not a valid branch name ('git check-ref-format --branch' refuses it)",
    ],
    [
      { run: { branch: "tab\tname" } },
      "run.branch \"tab\\tname\" is not a valid branch name ('git check-ref-format --branch' refuses it)",
    ],
    [{ run: { setup: [[]] } }, "run.setup[0] must name a program and its arguments"],
    [{ run: { watchIntervalSeconds: 4 } }, "run.watchIntervalSeconds must be from 5 to 3600 seconds"],
    [{ run: { watchIntervalSeconds: 3601 } }, "run.watchIntervalSeconds must be from 5 to 3600 seconds"],
    [{ run: { watchIntervalSeconds: 30.5 } }, "run.watchIntervalSeconds must be a positive integer"],
    [{ run: { watchIntervalSeconds: "60" } }, "run.watchIntervalSeconds must be a positive integer"],
    [{ run: { notify: {} } }, "run.notify.command must be a list"],
    [{ run: { notify: { command: [] } } }, "run.notify.command must name a program and its arguments"],
    [{ run: { notify: { command: ["post"], channel: "x" } } }, 'run.notify has unknown key "channel"'],
    [
      { run: { notify: { command: ["post"], env: ["ARI_RUN"] } } },
      "run.notify.env must not name ARI_RUN, which ari clears for every command",
    ],
    [
      { run: { notify: { command: ["post"], env: ["GIT_DIR"] } } },
      "run.notify.env must not name GIT_DIR, which ari clears for every command",
    ],
    [
      { run: { notify: { command: ["post"], env: ["TOKEN=x"] } } },
      "run.notify.env[0] must be an environment variable name, not a value",
    ],
    [
      { run: { notify: { command: ["post"], timeoutSeconds: 0 } } },
      "run.notify.timeoutSeconds must be a positive integer",
    ],
    [{ run: { notify: { command: ["post"], timeoutSeconds: 61 } } }, "run.notify.timeoutSeconds must be at most 60"],
  ])("rejects %j with a clear message", (value, message) => {
    expect(() => parseConfig(value)).toThrow(Exit);
    expect(() => parseConfig(value)).toThrow(`Invalid config: ${message}`);
  });

  test("reads agent options and routing in string and object form", () => {
    const config = parseConfig({
      agents: {
        claude: {
          command: ["claude", "-p", "{prompt}"],
          env: ["ANTHROPIC_API_KEY"],
          model: "opus",
          modelFlag: "--model",
        },
        codex: { command: ["codex", "exec", "{prompt}"], roles: ["task", "review"], timeoutSeconds: 900 },
      },
      routing: { default: "claude", review: { agent: "codex", model: "gpt-5.5" }, stages: { red: "codex:o5:mini" } },
    });

    expect(config.agents.claude).toEqual({
      command: ["claude", "-p", "{prompt}"],
      env: ["ANTHROPIC_API_KEY"],
      model: "opus",
      modelFlag: "--model",
    });
    expect(config.agents.codex).toEqual({
      command: ["codex", "exec", "{prompt}"],
      roles: ["task", "review"],
      timeoutSeconds: 900,
    });
    expect(config.routing).toEqual({
      default: { agent: "claude", model: null },
      review: { agent: "codex", model: "gpt-5.5" },
      stages: { red: { agent: "codex", model: "o5:mini" } },
    });
  });

  test("reads inheritEnv only when it is set, and lets env narrow an agent that does not inherit", () => {
    const config = parseConfig({
      agents: {
        broad: { command: ["broad", "{prompt}"], inheritEnv: true },
        narrow: { command: ["narrow", "{prompt}"], env: ["API_TOKEN"], inheritEnv: false },
        plain: { command: ["plain", "{prompt}"] },
      },
    });

    expect(config.agents.broad?.inheritEnv).toBe(true);
    expect(config.agents.narrow).toEqual({ command: ["narrow", "{prompt}"], env: ["API_TOKEN"], inheritEnv: false });
    expect(config.agents.plain).toEqual({ command: ["plain", "{prompt}"] });
    expect("inheritEnv" in (config.agents.plain ?? {})).toBe(false);
  });

  test("adds the review agent and model only when they are set", () => {
    const agents = { codex: { command: ["codex", "exec", "{prompt}"], roles: ["review"] } };
    expect(parseConfig({ agents, review: { agent: "codex", model: "gpt-5.5" } }).review).toEqual({
      agent: "codex",
      command: null,
      model: "gpt-5.5",
    });
    expect(parseConfig({ agents, review: { agent: null, command: "true" } }).review).toEqual({ command: "true" });
  });

  test("reads review.argus with its defaults, and adds it only when it is set", () => {
    expect(parseConfig({ review: { argus: { config: "../reviews/config.json" } } }).review).toEqual({
      argus: { command: ["argus"], config: "../reviews/config.json", limit: 25, maxBytes: 6000, mode: "cached" },
      command: null,
    });
    expect(
      parseConfig({
        review: {
          argus: {
            command: ["bun", "argus.js"],
            config: "/reviews/config.json",
            limit: 5,
            maxBytes: 2000,
            mode: "run",
            timeoutSeconds: 90,
          },
        },
      }).review.argus,
    ).toEqual({
      command: ["bun", "argus.js"],
      config: "/reviews/config.json",
      limit: 5,
      maxBytes: 2000,
      mode: "run",
      timeoutSeconds: 90,
    });
    expect("argus" in parseConfig({}).review).toBe(false);
  });

  test("reads review.argus.verdicts only when it is true, so that every other configuration parses as before", () => {
    const argus = (verdicts?: unknown) =>
      parseConfig({ review: { argus: { config: "a.json", ...(verdicts === undefined ? {} : { verdicts }) } } }).review
        .argus;

    expect(argus(true)).toEqual({
      command: ["argus"],
      config: "a.json",
      limit: 25,
      maxBytes: 6000,
      mode: "cached",
      verdicts: true,
    });
    expect(argus(false)).toEqual(argus());
    expect(argus()).not.toHaveProperty("verdicts");
  });

  test.each([
    ["no config", {}, "review.argus.config is required"],
    ["an empty config", { config: " " }, "review.argus.config must not be empty"],
    ["an unknown key", { config: "a", model: "x" }, 'review.argus has unknown key "model"'],
    ["an unknown mode", { config: "a", mode: "always" }, "review.argus.mode must be one of cached, run"],
    ["an empty command", { command: [], config: "a" }, "review.argus.command must list at least the program to start"],
    ["a blank program", { command: [""], config: "a" }, "review.argus.command[0] must not be empty"],
    ["a zero limit", { config: "a", limit: 0 }, "review.argus.limit must be a positive integer"],
    ["a limit above the bound", { config: "a", limit: 1001 }, "review.argus.limit must be at most 1000"],
    ["a fractional byte cap", { config: "a", maxBytes: 1.5 }, "review.argus.maxBytes must be a positive integer"],
    ["a byte cap above the bound", { config: "a", maxBytes: 20_001 }, "review.argus.maxBytes must be at most 20000"],
    ["a zero timeout", { config: "a", timeoutSeconds: 0 }, "review.argus.timeoutSeconds must be a positive number"],
    [
      "verdicts that are not a boolean",
      { config: "a", verdicts: "yes" },
      "review.argus.verdicts must be true or false",
    ],
  ])("rejects review.argus with %s", (_label, argus, message) => {
    expect(exitFrom(() => parseConfig({ review: { argus } })).message).toContain(message);
  });

  test("points the user at the config file", () => {
    expect(exitFrom(() => parseConfig({ pack: 1 })).hint).toContain(".ari/config.json");
  });
});

describe("decisions.signing", () => {
  const SIGNING_ERROR = "decisions.signing";

  test("reads off and required, and leaves the key out when it is not set", () => {
    expect(parseConfig({ decisions: { signing: "required" } }).decisions).toEqual({ signing: "required" });
    expect(parseConfig({ decisions: { signing: "off" } }).decisions).toEqual({ signing: "off" });
    expect("decisions" in parseConfig({})).toBe(false);
    expect(parseConfig({ pack: "sdlc" })).toEqual({ ...DESIGN_DEFAULTS, pack: "sdlc", run: RUN_DEFAULTS });
  });

  test("keeps the gates hash and the trust subject of a configuration that turns signing on", () => {
    const pack = availablePacks([]).find((candidate) => candidate.name === "sdlc");
    if (pack === undefined) throw new Error("the sdlc pack is not built in");
    const plain = parseConfig({ pack: "sdlc", review: { command: "true" } });
    const signed = parseConfig({ decisions: { signing: "required" }, pack: "sdlc", review: { command: "true" } });

    expect(gatesHash(pack, signed)).toBe(gatesHash(pack, plain));
    expect(trustSubject("/repo", signed)).toEqual(trustSubject("/repo", plain));
  });

  test.each([
    ["a value that is not an object", "required"],
    ["a list", ["required"]],
    ["null", null],
    ["an unknown key", { signing: "required", keys: "ssh" }],
    ["another policy", { signing: "optional" }],
    ["a missing policy", {}],
  ])("rejects %s with a message that names decisions.signing", (_label, decisions) => {
    const error = exitFrom(() => parseConfig({ decisions }));

    expect(error.message).toStartWith("Invalid config: ");
    expect(error.message).toContain(SIGNING_ERROR);
  });
});
