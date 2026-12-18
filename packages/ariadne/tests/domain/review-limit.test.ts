import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { parseConfig } from "../../src/domain/config";
import { BUILTIN_PACKS, gatesHash } from "../../src/domain/packs";
import {
  DEFAULT_REVIEW_TIMEOUT_SECONDS,
  type ReviewLimit,
  reviewLimit,
  reviewLimitDetail,
} from "../../src/domain/review-limit";
import type { Pack } from "../../src/domain/types";
import { trustSubject } from "../../src/services/trust/subject";

type ConfigInput = Record<string, unknown> & { review?: Record<string, unknown> };

const basic = BUILTIN_PACKS[0] as Pack;
const CRITIC = { command: ["critic", "{prompt}"], roles: ["review"] };
const CODEX = { codex: { command: ["codex", "exec", "{prompt}"], roles: ["review"] } };
const LONG_LIMIT_SECONDS = 3600;
const SHORT_LIMIT_SECONDS = 30;
const AGENT_LIMIT_SECONDS = 600;
const RAISED_CHECK_SECONDS = 2400;
const PINNED: [string, ConfigInput, string][] = [
  ["no review", {}, "58665809a835043b73e73152955dfa53993b8565e8a7724580cbde9d95dd7bab"],
  [
    "a review command",
    { review: { command: "bun run review" } },
    "a139206ab258646d101b0cf59b178ba5f0e64b9d22dbd2b930831c3004bead99",
  ],
  [
    "a review agent",
    { agents: CODEX, review: { agent: "codex" } },
    "af00a64757acf551b5166cc88648fbe969ae8eb70f835719027605601de64810",
  ],
];

function critic(timeoutSeconds?: number): ConfigInput {
  const agent = timeoutSeconds === undefined ? CRITIC : { ...CRITIC, timeoutSeconds };
  return { agents: { critic: agent }, review: { agent: "critic" } };
}

function withLimit(input: ConfigInput, timeoutSeconds: unknown): ConfigInput {
  return { ...input, review: { ...(input.review ?? {}), timeoutSeconds } };
}

function agentLimit(input: ConfigInput): ReviewLimit {
  const config = parseConfig(input);
  const agent = config.agents.critic;
  if (agent === undefined) throw new Error("the configuration has no agent critic");
  return reviewLimit(config, { config: agent, name: "critic" });
}

function commandLimit(input: ConfigInput): ReviewLimit {
  return reviewLimit(parseConfig(input), null);
}

describe("review.timeoutSeconds in .ari/config.json", () => {
  test("is absent from the parsed review unless it is set", () => {
    expect(parseConfig({}).review).toEqual({ command: null });
    expect(parseConfig({ review: { command: "bun run review" } }).review).toEqual({ command: "bun run review" });
    expect(parseConfig({ review: { timeoutSeconds: 2.5 } }).review).toEqual({ command: null, timeoutSeconds: 2.5 });
    expect(parseConfig(withLimit(critic(), LONG_LIMIT_SECONDS)).review).toEqual({
      agent: "critic",
      command: null,
      timeoutSeconds: LONG_LIMIT_SECONDS,
    });
  });

  test.each([
    ["zero", 0],
    ["a negative number", -1],
    ["a string", "60"],
    ["null", null],
    ["a boolean", true],
    ["infinity", Number.POSITIVE_INFINITY],
  ])("refuses %s", (_name, value) => {
    expect(() => parseConfig({ review: { timeoutSeconds: value } })).toThrow(Exit);
    expect(() => parseConfig({ review: { timeoutSeconds: value } })).toThrow(
      "Invalid config: review.timeoutSeconds must be a positive number",
    );
  });

  test("keeps every other review key strict", () => {
    expect(() => parseConfig({ review: { timeout: 60 } })).toThrow('review has unknown key "timeout"');
  });
});

describe("the limit of a review", () => {
  test("gives a review agent review.timeoutSeconds first, then its own timeoutSeconds, then the default", () => {
    expect(agentLimit(critic())).toEqual({ seconds: DEFAULT_REVIEW_TIMEOUT_SECONDS, source: "the default" });
    expect(agentLimit(critic(AGENT_LIMIT_SECONDS))).toEqual({
      seconds: AGENT_LIMIT_SECONDS,
      source: "agents.critic.timeoutSeconds",
    });
    expect(agentLimit(withLimit(critic(AGENT_LIMIT_SECONDS), LONG_LIMIT_SECONDS))).toEqual({
      seconds: LONG_LIMIT_SECONDS,
      source: "review.timeoutSeconds",
    });
    expect(agentLimit(withLimit(critic(AGENT_LIMIT_SECONDS), SHORT_LIMIT_SECONDS))).toEqual({
      seconds: SHORT_LIMIT_SECONDS,
      source: "review.timeoutSeconds",
    });
  });

  test("defaults to the larger of 1800 seconds and checkTimeoutSeconds", () => {
    expect(DEFAULT_REVIEW_TIMEOUT_SECONDS).toBe(1800);
    expect(agentLimit({ ...critic(), checkTimeoutSeconds: 1 })).toEqual({ seconds: 1800, source: "the default" });
    expect(agentLimit({ ...critic(), checkTimeoutSeconds: 1800 })).toEqual({ seconds: 1800, source: "the default" });
    expect(agentLimit({ ...critic(), checkTimeoutSeconds: RAISED_CHECK_SECONDS })).toEqual({
      seconds: RAISED_CHECK_SECONDS,
      source: "checkTimeoutSeconds",
    });
    expect(agentLimit({ ...critic(AGENT_LIMIT_SECONDS), checkTimeoutSeconds: RAISED_CHECK_SECONDS })).toEqual({
      seconds: AGENT_LIMIT_SECONDS,
      source: "agents.critic.timeoutSeconds",
    });
  });

  test("gives review.command review.timeoutSeconds, else the default, never an agent's timeoutSeconds", () => {
    const command = { agents: { critic: { ...CRITIC, timeoutSeconds: 1 } }, review: { command: "bun run review" } };

    expect(commandLimit(command)).toEqual({ seconds: 1800, source: "the default" });
    expect(commandLimit({ ...command, checkTimeoutSeconds: RAISED_CHECK_SECONDS })).toEqual({
      seconds: RAISED_CHECK_SECONDS,
      source: "checkTimeoutSeconds",
    });
    expect(commandLimit(withLimit(command, SHORT_LIMIT_SECONDS))).toEqual({
      seconds: SHORT_LIMIT_SECONDS,
      source: "review.timeoutSeconds",
    });
  });

  test.each([
    [{ seconds: 1, source: "review.timeoutSeconds" }],
    [{ seconds: 600, source: "agents.critic.timeoutSeconds" }],
    [{ seconds: 2400, source: "checkTimeoutSeconds" }],
    [{ seconds: 1800, source: "the default" }],
  ])("names the limit %o, where it comes from and who raises it", (limit) => {
    expect(reviewLimitDetail(limit)).toBe(
      `the review limit of ${limit.seconds} seconds comes from ${limit.source}; ask a person to raise review.timeoutSeconds in .ari/config.json, which changes neither the frozen gates of started tasks nor the trust record`,
    );
  });
});

describe("the frozen gates and the trust digest", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "ari-review-limit-"));
  });

  afterEach(() => {
    rmSync(directory, { force: true, recursive: true });
  });

  test.each(PINNED)("keep the 0.10 gates hash of %s with or without review.timeoutSeconds", (_name, input, hash) => {
    expect(gatesHash(basic, parseConfig(input))).toBe(hash);
    expect(gatesHash(basic, parseConfig(withLimit(input, LONG_LIMIT_SECONDS)))).toBe(hash);
    expect(gatesHash(basic, parseConfig(withLimit(input, 1)))).toBe(hash);
  });

  test.each(PINNED)("keep the trust digest of %s with or without review.timeoutSeconds", (_name, input) => {
    const digest = (config: ConfigInput): string => trustSubject(directory, parseConfig(config)).sha256;

    expect(digest(withLimit(input, LONG_LIMIT_SECONDS))).toBe(digest(input));
    expect(digest(withLimit(input, 1))).toBe(digest(input));
  });

  test("still cover the review agent's own timeoutSeconds", () => {
    const digest = (config: ConfigInput): string => trustSubject(directory, parseConfig(config)).sha256;

    expect(gatesHash(basic, parseConfig(critic(AGENT_LIMIT_SECONDS)))).not.toBe(
      gatesHash(basic, parseConfig(critic())),
    );
    expect(digest(critic(AGENT_LIMIT_SECONDS))).not.toBe(digest(critic()));
  });
});
