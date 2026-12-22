import { Exit, errorMessage, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import type { UserEnvironment } from "../integrations/user-paths";
import { HOOK_ADAPTERS, renderDecision } from "./adapters";
import { implementedEvents } from "./install";
import { renderAsideNotice, renderOutcome } from "./notice";
import { evaluateHook } from "./policy";
import { sessionOutcome } from "./session-outcome";
import { isJsonObject } from "./settings-file";
import {
  HOOK_EVENTS,
  type HookAdapter,
  type HookDecision,
  type HookEvent,
  type HookPayload,
  isHookEvent,
  PERMISSION_EVENTS,
} from "./types";
import { markSeen, userAnswer, userHost, userScope } from "./user-scope";

export type HookResponse = { stdout: string; expired: boolean; warning: string | null };

const GIT_AGENT = "git";
const ALLOW: HookDecision = { kind: "allow" };
const SESSION_START: HookEvent = "session-start";
const PLUGIN_ONLY_AGENTS: Readonly<Record<string, string>> = { amp: "Amp", opencode: "OpenCode" };

export function hookAdapter(name: string): HookAdapter {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === name);
  if (adapter !== undefined) return adapter;
  if (name === GIT_AGENT) {
    throw new UsageError(
      "git hooks run 'ari scope --staged' and 'ari verify' directly",
      "Run 'ari install --git-hooks'",
    );
  }
  const pluginOnly = PLUGIN_ONLY_AGENTS[name];
  if (pluginOnly !== undefined) {
    throw new Exit(
      `${pluginOnly} hooks run only as in-process plugins, which ari does not ship`,
      "Rely on the AGENTS.md block from 'ari install', the git hooks from 'ari install --git-hooks' and 'ari verify --base <ref>' in CI",
    );
  }
  const names = HOOK_ADAPTERS.map((candidate) => candidate.name).join(", ");
  throw new UsageError(`Unknown agent "${name}"`, `Choose one of: ${names}`);
}

export async function respondToHook(
  agent: string,
  event: string,
  stdin: string,
  cwd: string,
  env: UserEnvironment = process.env,
): Promise<HookResponse> {
  const adapter = hookAdapter(agent);
  const hookEvent = requireEvent(adapter, event);
  try {
    const payload = parsePayload(stdin);
    if (hookEvent === "session-start" && userScope(env)) return await userSessionStart(adapter, payload, cwd, env);
    const input = adapter.parse(hookEvent, payload, cwd);
    const outcome =
      hookEvent === SESSION_START
        ? await sessionOutcome(input, adapter, "project")
        : await evaluateHook(input, adapter);
    return {
      expired: outcome.expired,
      stdout: renderOutcome(adapter, hookEvent, outcome, payload, env),
      warning: outcome.warning,
    };
  } catch (error) {
    if (!PERMISSION_EVENTS.has(hookEvent)) {
      const warning = `ari hook ${hookEvent} could not finish, so it allows: ${errorMessage(error)}`;
      return { expired: false, stdout: renderDecision(adapter, hookEvent, ALLOW), warning };
    }
    const reason = `ari could not check this ${hookEvent} event: ${errorMessage(error)}`;
    return { expired: false, stdout: renderDecision(adapter, hookEvent, { kind: "deny", reason }), warning: reason };
  }
}

async function userSessionStart(
  adapter: HookAdapter,
  payload: HookPayload,
  cwd: string,
  env: UserEnvironment,
): Promise<HookResponse> {
  const host = userHost(adapter, payload);
  const input = host.parse(SESSION_START, payload, cwd);
  markSeen(host, input.cwd, env);
  const answer = userAnswer(host, input.cwd, env);
  if (answer === "unsure")
    return { expired: false, stdout: renderAsideNotice(host, input.cwd, payload, env), warning: null };
  if (answer === "aside") {
    return { expired: false, stdout: renderDecision(host, SESSION_START, ALLOW), warning: null };
  }
  const outcome = await sessionOutcome(input, host, "user");
  return {
    expired: outcome.expired,
    stdout: renderOutcome(host, SESSION_START, outcome, payload, env),
    warning: outcome.warning,
  };
}

function requireEvent(adapter: HookAdapter, event: string): HookEvent {
  if (!isHookEvent(event)) {
    throw new UsageError(`Unknown hook event "${event}"`, `Choose one of: ${HOOK_EVENTS.join(", ")}`);
  }
  if (implementedEvents(adapter).includes(event)) return event;
  throw new UsageError(
    `${adapter.label} has no ari adapter for "${event}"`,
    `Its adapter handles: ${implementedEvents(adapter).join(", ")}`,
  );
}

function parsePayload(stdin: string): HookPayload {
  if (stdin.trim().length === 0) return {};
  const value = parsedJson(stdin);
  if (isJsonObject(value.parsed)) return value.parsed;
  const cause = value.error === undefined ? {} : { cause: value.error };
  throw new Exit(
    "The hook payload on stdin is not a JSON object",
    "Agents call 'ari hook' with a JSON object",
    FAILURE_EXIT_CODE,
    cause,
  );
}

function parsedJson(text: string): { parsed: unknown; error: unknown } {
  try {
    return { error: undefined, parsed: JSON.parse(text) };
  } catch (error) {
    return { error, parsed: null };
  }
}
