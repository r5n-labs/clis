import { readModelName } from "./model-name";
import type { AgentConfig, AgentRef, AgentRole, AriConfig } from "./types";
import {
  childPath,
  readBoolean,
  readEnum,
  readList,
  readMap,
  readName,
  readNonEmptyString,
  readObject,
  readOptional,
  readPositiveNumber,
  readString,
  ValidationError,
} from "./validate";

const AGENT_ROLES: readonly AgentRole[] = ["task", "review"];
export const DEFAULT_ROLES: readonly AgentRole[] = ["task"];
export const PROMPT_PLACEHOLDER = "{prompt}";
export const MODEL_PLACEHOLDER = "{model}";

const AGENT_KEYS = ["command", "reviewCommand", "model", "modelFlag", "env", "inheritEnv", "timeoutSeconds", "roles"];
const ROUTING_KEYS = ["default", "stages", "review"];
const REF_KEYS = ["agent", "model"];
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MODEL_SEPARATOR = ":";
const FLAG_PREFIX = "-";

export const DEFAULT_ROUTING: AriConfig["routing"] = { default: null, review: null, stages: {} };

export function agentRoles(agent: AgentConfig): readonly AgentRole[] {
  return agent.roles ?? DEFAULT_ROLES;
}

export function readAgents(value: unknown): Record<string, AgentConfig> {
  const entries = readMap(value, "agents", readAgent);
  for (const [name] of entries) readName(name, "agent name");
  return Object.fromEntries(entries);
}

function readAgent(value: unknown, path: string): AgentConfig {
  const raw = readObject(value, path, AGENT_KEYS);
  const agent: AgentConfig = { command: readCommand(raw.command, childPath(path, "command")) };
  if (raw.reviewCommand !== undefined) {
    agent.reviewCommand = readCommand(raw.reviewCommand, childPath(path, "reviewCommand"));
  }
  if (raw.model !== undefined) agent.model = readModelName(raw.model, childPath(path, "model"));
  if (raw.modelFlag !== undefined) agent.modelFlag = readFlag(raw.modelFlag, childPath(path, "modelFlag"));
  if (raw.env !== undefined) agent.env = readEnvNames(raw.env, childPath(path, "env"));
  if (raw.inheritEnv !== undefined) agent.inheritEnv = readBoolean(raw.inheritEnv, childPath(path, "inheritEnv"));
  if (agent.inheritEnv === true && agent.env !== undefined) {
    const [inherit, names] = [childPath(path, "inheritEnv"), childPath(path, "env")];
    throw new ValidationError(`${inherit} and ${names} are alternatives; set only one of them`);
  }
  if (raw.timeoutSeconds !== undefined) {
    agent.timeoutSeconds = readPositiveNumber(raw.timeoutSeconds, childPath(path, "timeoutSeconds"));
  }
  if (raw.roles !== undefined) agent.roles = readRoles(raw.roles, childPath(path, "roles"));
  return agent;
}

export function readRouting(value: unknown): AriConfig["routing"] {
  const raw = readObject(value, "routing", ROUTING_KEYS);
  return {
    default: readOptional(raw.default, DEFAULT_ROUTING.default, (field) => readAgentRef(field, "routing.default")),
    review: readOptional(raw.review, DEFAULT_ROUTING.review, (field) => readAgentRef(field, "routing.review")),
    stages: Object.fromEntries(readOptional(raw.stages, [], (field) => readMap(field, "routing.stages", readStageRef))),
  };
}

export function readAgentRef(value: unknown, path: string): AgentRef | null {
  if (value === null) return null;
  if (typeof value === "string") return parseAgentRef(value, path);
  const raw = readObject(value, path, REF_KEYS);
  const agent = readName(raw.agent, childPath(path, "agent"));
  const model = readOptional(raw.model, null, (field) => readModelName(field, childPath(path, "model")));
  return { agent, model };
}

function readStageRef(value: unknown, path: string): AgentRef {
  const ref = readAgentRef(value, path);
  if (ref !== null) return ref;
  throw new ValidationError(`${path} must name an agent; leave the stage out to use routing.default`);
}

function parseAgentRef(text: string, path: string): AgentRef {
  const separator = text.indexOf(MODEL_SEPARATOR);
  if (separator === -1) return { agent: readName(text, path), model: null };
  const agent = readName(text.slice(0, separator), `${path} (agent)`);
  const model = readModelName(text.slice(separator + 1), `${path} (model)`);
  return { agent, model };
}

export function checkAgentReferences(config: Pick<AriConfig, "agents" | "routing" | "review">): void {
  const { agents, review, routing } = config;
  const references: [string, AgentRef | null, AgentRole][] = [
    ["routing.default", routing.default, "task"],
    ...Object.entries(routing.stages).map(([stage, ref]): [string, AgentRef | null, AgentRole] => [
      childPath("routing.stages", stage),
      ref,
      "task",
    ]),
    ["routing.review", routing.review, "review"],
    ["review.agent", review.agent === undefined ? null : { agent: review.agent, model: null }, "review"],
  ];
  for (const [path, ref, role] of references) {
    if (ref === null) continue;
    const agent = agents[ref.agent];
    if (agent === undefined) {
      throw new ValidationError(`${path} names agent "${ref.agent}", which agents does not define`);
    }
    if (!agentRoles(agent).includes(role)) {
      throw new ValidationError(
        `${path} names agent "${ref.agent}", whose roles do not include "${role}"; add it to agents.${ref.agent}.roles`,
      );
    }
  }
}

function readCommand(value: unknown, path: string): string[] {
  const command = readList(value, path, readNonEmptyString);
  if (command.length === 0) throw new ValidationError(`${path} must not be empty`);
  return command;
}

function readFlag(value: unknown, path: string): string {
  const flag = readString(value, path);
  if (flag.startsWith(FLAG_PREFIX) && flag.trim() === flag && flag.length > 1) return flag;
  throw new ValidationError(`${path} must be an option such as "--model"`);
}

export function readEnvNames(value: unknown, path: string): string[] {
  const names = readList(value, path, (item, itemPath) => {
    const name = readString(item, itemPath);
    if (ENV_NAME.test(name)) return name;
    throw new ValidationError(`${itemPath} must be an environment variable name, not a value`);
  });
  return unique(names, path);
}

function readRoles(value: unknown, path: string): AgentRole[] {
  const roles = unique(
    readList(value, path, (item, itemPath) => readEnum(AGENT_ROLES, item, itemPath)),
    path,
  );
  if (roles.length === 0) throw new ValidationError(`${path} must name at least one role`);
  return roles;
}

function unique<T>(items: T[], path: string): T[] {
  const repeated = items.find((item, index) => items.indexOf(item) !== index);
  if (repeated !== undefined) throw new ValidationError(`${path} repeats ${JSON.stringify(repeated)}`);
  return items;
}
