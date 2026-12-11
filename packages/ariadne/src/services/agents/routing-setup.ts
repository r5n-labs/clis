import { isDeepStrictEqual } from "node:util";
import { Exit, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { DEFAULT_ROLES, readAgentRef } from "../../domain/agents-config";
import { configProblem } from "../../domain/config";
import type { AgentRef, AgentRole } from "../../domain/types";
import {
  type InstallAction,
  isJsonObject,
  type JsonObject,
  jsonObjectText,
  parseJsonObject,
} from "../hooks/settings-file";
import { CONFIG_PATH } from "../store";
import { AGENT_PRESETS, type PresetRole, presetEntry, presetRoles } from "./presets";

export type RoutingChoice = { task: AgentRef; review: AgentRef };
export type RoutingChange = { agent: string; key: string; action: InstallAction; detail: string };
export type RoutingEdit = { next: string; changes: RoutingChange[] };

type EntryPlan = { name: string; roles: AgentRole[]; action: InstallAction; entry: JsonObject | null };

const MODEL_SEPARATOR = ":";
const DEFAULT_KEY = "routing.default";
const REVIEW_KEY = "review.agent";

export function routingEdit(text: string, choice: RoutingChoice): RoutingEdit {
  const settings = parseJsonObject(CONFIG_PATH, text);
  const agents = objectAt(settings, "agents");
  const routing = objectAt(settings, "routing");
  const review = objectAt(settings, "review");
  const entries = routingEntries(agents, choice);
  const added = entries.flatMap(({ entry, name }) => (entry === null ? [] : [[name, entry] as const]));
  const fallback = sameRef(routing.default, DEFAULT_KEY, choice.task) ? routing.default : refText(choice.task);
  const reviewer = sameReviewer(review, choice.review) ? review : withReviewer(review, choice.review);
  const next = {
    ...settings,
    agents: { ...agents, ...Object.fromEntries(added) },
    review: reviewer,
    routing: { ...routing, default: fallback },
  };
  const problem = configProblem(next);
  if (problem !== null) {
    throw new Exit(`ari cannot set the routing: ${problem}`, `Fix ${CONFIG_PATH}, then run 'ari install' again`, 1, {
      tag: "InvalidConfig",
    });
  }
  const changes: RoutingChange[] = [
    ...entries.map(({ action, name, roles }) => ({
      action,
      agent: name,
      detail: `${roles.join(" and ")} agent`,
      key: `agents.${name}`,
    })),
    {
      action: keyAction(routing.default, fallback),
      agent: choice.task.agent,
      detail: `tasks: ${describeModel(choice.task)}`,
      key: DEFAULT_KEY,
    },
    {
      action: keyAction(review.agent === undefined ? undefined : review, reviewer),
      agent: choice.review.agent,
      detail: `reviews: ${describeModel(choice.review)}`,
      key: REVIEW_KEY,
    },
  ];
  return { changes, next: jsonObjectText(text, next) };
}

function routingEntries(agents: JsonObject, choice: RoutingChoice): EntryPlan[] {
  const needed = new Map<string, AgentRole[]>();
  for (const [ref, role] of [
    [choice.task, "task"],
    [choice.review, "review"],
  ] as const) {
    needed.set(ref.agent, [...(needed.get(ref.agent) ?? []), role]);
  }
  return [...needed].map(([name, roles]) => entryFor(name, roles, agents[name]));
}

export function describeModel(ref: AgentRef): string {
  return ref.model === null ? `${ref.agent} (CLI default model)` : `${ref.agent} (${ref.model})`;
}

function entryFor(name: string, roles: AgentRole[], existing: unknown): EntryPlan {
  const preset = AGENT_PRESETS.find((candidate) => candidate.name === name);
  const role: PresetRole = roles.length > 1 ? "both" : (roles[0] ?? "task");
  if (existing === undefined) {
    if (preset !== undefined) return { action: "created", entry: presetEntry(preset, role, undefined), name, roles };
    throw new UsageError(
      `No agent named "${name}" is configured, and ari has no preset of that name`,
      `Choose a configured agent, or one of the presets: ${AGENT_PRESETS.map((item) => item.name).join(", ")}`,
    );
  }
  const current = rolesOf(existing);
  if (roles.every((wanted) => current.includes(wanted))) return { action: "unchanged", entry: null, name, roles };
  const model = isJsonObject(existing) && typeof existing.model === "string" ? existing.model : undefined;
  const fromPreset =
    preset !== undefined &&
    presetRoles(preset).some((each) => isDeepStrictEqual(existing, presetEntry(preset, each, model)));
  if (preset !== undefined && fromPreset) {
    return { action: "updated", entry: presetEntry(preset, "both", model), name, roles };
  }
  const missing = roles.filter((wanted) => !current.includes(wanted));
  throw new Exit(
    `agents.${name} has no ${missing.join(" or ")} role`,
    `Add ${missing.map((item) => `"${item}"`).join(" and ")} to agents.${name}.roles in ${CONFIG_PATH}, or choose another agent`,
    FAILURE_EXIT_CODE,
    { tag: "AgentRoleMismatch" },
  );
}

function rolesOf(entry: unknown): readonly string[] {
  if (!isJsonObject(entry) || !Array.isArray(entry.roles)) return DEFAULT_ROLES;
  return entry.roles.filter((role): role is string => typeof role === "string");
}

function objectAt(settings: JsonObject, key: string): JsonObject {
  const value = settings[key];
  return isJsonObject(value) ? value : {};
}

function refText(ref: AgentRef): string {
  return ref.model === null ? ref.agent : `${ref.agent}${MODEL_SEPARATOR}${ref.model}`;
}

function sameRef(value: unknown, path: string, ref: AgentRef): boolean {
  if (value === undefined || value === null) return false;
  try {
    return isDeepStrictEqual(readAgentRef(value, path), ref);
  } catch {
    return false;
  }
}

function sameReviewer(review: JsonObject, ref: AgentRef): boolean {
  return review.agent === ref.agent && (review.model ?? null) === ref.model;
}

function withReviewer(review: JsonObject, ref: AgentRef): JsonObject {
  const { model: _, ...rest } = review;
  return { ...rest, agent: ref.agent, ...(ref.model === null ? {} : { model: ref.model }) };
}

function keyAction(before: unknown, after: unknown): InstallAction {
  if (before === undefined || before === null) return "created";
  return isDeepStrictEqual(before, after) ? "unchanged" : "updated";
}
