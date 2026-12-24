import { basename, dirname, join } from "node:path";
import type { ManagedFile } from "../integrations/managed-file";
import {
  claudeHome,
  codexHome,
  copilotHome,
  cursorHome,
  geminiHome,
  type UserEnvironment,
  userReceipts,
} from "../integrations/user-paths";
import { type HookSet, hookSetInText, hookSetText, withoutHookSet } from "./install";
import { canonicalPath } from "./projects";
import { isJsonObject, type JsonObject, jsonObjectText } from "./settings-file";
import type { HookAdapter, HookRegistration } from "./types";

export type UserAgent = "claude" | "codex" | "gemini" | "cursor" | "copilot";

type UserHookFile = {
  layout: HookAdapter["layout"];
  location(env: UserEnvironment): string;
  ownsFile: boolean;
  handler(command: string): JsonObject;
};

export const USER_AGENTS: readonly UserAgent[] = ["claude", "codex", "gemini", "cursor", "copilot"];

export const USER_RECEIPTS_STORE = "user-hooks.json";

const USER_TIMEOUT_SECONDS = 30;
const MILLISECONDS_PER_SECOND = 1000;
const CLAUDE_SESSION_SOURCES = "startup|resume|clear|compact|fork";
const SCOPE_MARKER = "ARI_HOOK_SCOPE=user exec ari hook";
const SESSION_START = "session-start";

export const USER_REGISTRATIONS: Readonly<Record<UserAgent, HookRegistration>> = {
  claude: {
    agentEvent: "SessionStart",
    event: "session-start",
    matcher: CLAUDE_SESSION_SOURCES,
    timeoutSeconds: USER_TIMEOUT_SECONDS,
  },
  codex: {
    agentEvent: "SessionStart",
    event: "session-start",
    matcher: CLAUDE_SESSION_SOURCES,
    timeoutSeconds: USER_TIMEOUT_SECONDS,
  },
  copilot: { agentEvent: "sessionStart", event: "session-start", matcher: null, timeoutSeconds: USER_TIMEOUT_SECONDS },
  cursor: { agentEvent: "sessionStart", event: "session-start", matcher: null, timeoutSeconds: USER_TIMEOUT_SECONDS },
  gemini: { agentEvent: "SessionStart", event: "session-start", matcher: "*", timeoutSeconds: USER_TIMEOUT_SECONDS },
};

const USER_HOOK_FILES: Readonly<Record<UserAgent, UserHookFile>> = {
  claude: {
    handler: (command) => ({ command, timeout: USER_TIMEOUT_SECONDS, type: "command" }),
    layout: "grouped",
    location: (env) => join(claudeHome(env), "settings.json"),
    ownsFile: false,
  },
  codex: {
    handler: (command) => ({
      command,
      statusMessage: `ari ${SESSION_START}`,
      timeout: USER_TIMEOUT_SECONDS,
      type: "command",
    }),
    layout: "grouped",
    location: (env) => join(codexHome(env), "hooks.json"),
    ownsFile: false,
  },
  copilot: {
    handler: (command) => ({ bash: command, timeoutSec: USER_TIMEOUT_SECONDS, type: "command" }),
    layout: "flat",
    location: (env) => join(copilotHome(env), "hooks", "ari.json"),
    ownsFile: true,
  },
  cursor: {
    handler: (command) => ({ command, timeout: USER_TIMEOUT_SECONDS }),
    layout: "flat",
    location: (env) => join(cursorHome(env), "hooks.json"),
    ownsFile: false,
  },
  gemini: {
    handler: (command) => ({
      command,
      name: `ari-user-${SESSION_START}`,
      timeout: USER_TIMEOUT_SECONDS * MILLISECONDS_PER_SECOND,
      type: "command",
    }),
    layout: "grouped",
    location: (env) => join(geminiHome(env), "settings.json"),
    ownsFile: false,
  },
};

export function isUserAgent(value: string): value is UserAgent {
  return (USER_AGENTS as readonly string[]).includes(value);
}

export function userHookCommand(agent: UserAgent): string {
  const text = `command -v ari >/dev/null 2>&1 || exit 0; ${SCOPE_MARKER} ${agent} ${SESSION_START}`;
  return agent === "codex" ? `sh -c '${text}'` : text;
}

export function userHookPath(agent: UserAgent, env: UserEnvironment = process.env): string {
  const location = USER_HOOK_FILES[agent].location(env);
  return join(canonicalPath(dirname(location)), basename(location));
}

export function userHooksText(agent: UserAgent, before: string | null): string {
  return hookSetText(userSet(agent, USER_HOOK_FILES[agent].location(process.env)), before);
}

export function userHooksInText(agent: UserAgent, text: string | null): boolean {
  return hookSetInText(userSet(agent, USER_HOOK_FILES[agent].location(process.env)), text);
}

export function userHooksFile(agent: UserAgent, env: UserEnvironment = process.env): ManagedFile {
  const file = userHookPath(agent, env);
  const set = userSet(agent, file);
  return {
    base: "/",
    file,
    install: (text) => hookSetText(set, text),
    managed: (text) => hookSetInText(set, text),
    receipts: { directory: userReceipts(env), store: USER_RECEIPTS_STORE },
    remove: (text) => {
      const remaining = withoutHookSet(set, text);
      return USER_HOOK_FILES[agent].ownsFile && !holdsHooks(remaining) ? null : jsonObjectText(text, remaining);
    },
  };
}

function userSet(agent: UserAgent, file: string): HookSet {
  const { handler, layout } = USER_HOOK_FILES[agent];
  const marker = `${SCOPE_MARKER} ${agent} `;
  return {
    command: () => userHookCommand(agent),
    entry: () => handler(userHookCommand(agent)),
    file,
    layout,
    owns: (value) => value.includes(marker),
    registrations: [USER_REGISTRATIONS[agent]],
  };
}

function holdsHooks({ hooks }: JsonObject): boolean {
  return isJsonObject(hooks) && Object.keys(hooks).length > 0;
}
