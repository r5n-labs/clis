import { describe, expect, test } from "bun:test";
import { UsageError } from "@r5n/cli-core";
import { parseConfig } from "../../src/domain/config";
import { AGENT_PRESETS, presetEntry } from "../../src/services/agents/presets";
import { routingEdit } from "../../src/services/agents/routing-setup";
import { defaultConfigText } from "../../src/services/store";
import { exitFrom } from "../helpers/errors";

const CHOICE = { review: { agent: "codex", model: "gpt-5.5" }, task: { agent: "claude", model: null } };

function preset(name: string) {
  const found = AGENT_PRESETS.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`no preset ${name}`);
  return found;
}

function withSettings(settings: Record<string, unknown>): string {
  return `${JSON.stringify({ ...JSON.parse(defaultConfigText()), ...settings }, null, 2)}\n`;
}

describe("routingEdit", () => {
  test("adds the presets with their roles, sets routing.default and review.agent, and stays valid", () => {
    const edit = routingEdit(defaultConfigText(), CHOICE);
    const config = parseConfig(JSON.parse(edit.next));

    expect(config.agents.claude).toEqual(presetEntry(preset("claude"), "task", undefined));
    expect(config.agents.codex).toEqual(presetEntry(preset("codex"), "review", undefined));
    expect(config.routing.default).toEqual({ agent: "claude", model: null });
    expect(config.review.agent).toBe("codex");
    expect(config.review.model).toBe("gpt-5.5");
    expect(edit.changes.map(({ action, key }) => [key, action])).toEqual([
      ["agents.claude", "created"],
      ["agents.codex", "created"],
      ["routing.default", "created"],
      ["review.agent", "created"],
    ]);
  });

  test("a second edit changes no byte and reports every key unchanged", () => {
    const first = routingEdit(defaultConfigText(), CHOICE).next;
    const second = routingEdit(first, CHOICE);

    expect(second.next).toBe(first);
    expect(second.changes.every((change) => change.action === "unchanged")).toBe(true);
  });

  test("one agent for both roles gets both commands", () => {
    const same = { review: { agent: "claude", model: "opus" }, task: { agent: "claude", model: null } };
    const config = parseConfig(JSON.parse(routingEdit(defaultConfigText(), same).next));

    expect(config.agents.claude).toEqual(presetEntry(preset("claude"), "both", undefined));
  });

  test("upgrades a preset entry that lacks the role, and leaves a custom one to the user", () => {
    const upgraded = routingEdit(
      withSettings({ agents: { codex: presetEntry(preset("codex"), "task", undefined) } }),
      CHOICE,
    );

    expect(upgraded.changes.find((change) => change.key === "agents.codex")?.action).toBe("updated");
    expect(parseConfig(JSON.parse(upgraded.next)).agents.codex?.roles).toEqual(["task", "review"]);

    const custom = withSettings({ agents: { codex: { command: ["my-codex", "{prompt}"], roles: ["task"] } } });
    const error = exitFrom(() => routingEdit(custom, CHOICE));

    expect(error._tag).toBe("AgentRoleMismatch");
    expect(error.hint).toContain('Add "review" to agents.codex.roles');
  });

  test("clears a stale review model when the new reviewer uses the CLI default", () => {
    const before = withSettings({ review: { agent: "claude", model: "opus" } });
    const config = parseConfig(
      JSON.parse(routingEdit(before, { ...CHOICE, review: { agent: "codex", model: null } }).next),
    );

    expect(config.review.agent).toBe("codex");
    expect(config.review.model).toBeUndefined();
  });

  test("an unknown agent that is not a preset is a usage error", () => {
    const error = exitFrom(() =>
      routingEdit(defaultConfigText(), { ...CHOICE, task: { agent: "aider", model: null } }),
    );

    expect(error).toBeInstanceOf(UsageError);
  });
});
