import { resolve } from "node:path";
import { fieldOf, hookInput, patchPaths, payloadCwd, stringField } from "./payload";
import { AUTO_MEMORY_KEY } from "./settings-keys";
import {
  type HookAdapter,
  type HookDecision,
  type HookEvent,
  type HookInput,
  type HookPayload,
  type HookRegistration,
  PERMISSION_EVENTS,
} from "./types";

const QUICK_TIMEOUT_SECONDS = 30;
const SLOW_TIMEOUT_SECONDS = 120;
const SLOW_EVENTS: ReadonlySet<HookEvent> = new Set(["stop", "pre-compact"]);
const MILLISECONDS_PER_SECOND = 1000;
const CODEX_PATCH_TOOL = "apply_patch";
const GEMINI_SHELL_TOOL = "run_shell_command";

function registration(event: HookEvent, agentEvent: string, matcher: string | null = null): HookRegistration {
  const timeoutSeconds = SLOW_EVENTS.has(event) ? SLOW_TIMEOUT_SECONDS : QUICK_TIMEOUT_SECONDS;
  return { agentEvent, event, matcher, timeoutSeconds };
}

const LIFECYCLE = [
  registration("stop", "Stop"),
  registration("pre-compact", "PreCompact", "manual|auto"),
  registration("session-start", "SessionStart", "startup|resume|clear|compact|fork"),
];

function block(reason: string): object {
  return { decision: "block", reason };
}

function preToolAnswer(permissionDecision: "ask" | "deny"): (reason: string) => object {
  return (permissionDecisionReason) => ({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason },
  });
}

function editorParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const input = fieldOf(payload, "tool_input");
  const path = stringField(input, "file_path") ?? stringField(input, "notebook_path");
  const command = stringField(input, "command");
  const tool = stringField(payload, "tool_name");
  const directory = tool === GEMINI_SHELL_TOOL ? stringField(input, "dir_path") : null;
  return hookInput(event, resolve(payloadCwd(payload, fallbackCwd), directory ?? ""), {
    command,
    paths: path === null ? [] : [path],
    tool,
  });
}

function codexParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const tool = stringField(payload, "tool_name");
  const command = stringField(fieldOf(payload, "tool_input"), "command");
  const patched = tool === CODEX_PATCH_TOOL ? { paths: patchPaths(command ?? "") } : { command };
  return hookInput(event, payloadCwd(payload, fallbackCwd), { ...patched, tool });
}

function cursorParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const cwd = stringField(payload, "cwd") ?? stringField(fieldOf(payload, "workspace_roots"), "0") ?? fallbackCwd;
  const path = stringField(payload, "file_path");
  return hookInput(event, cwd, {
    command: stringField(payload, "command"),
    paths: event === "after-tool" && path !== null ? [path] : [],
  });
}

function copilotParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  return hookInput(event, payloadCwd(payload, fallbackCwd), {
    command: stringField(copilotToolArgs(payload), "command"),
    tool: stringField(payload, "toolName"),
  });
}

function copilotToolArgs({ toolArgs }: HookPayload): unknown {
  if (typeof toolArgs !== "string") return toolArgs;
  try {
    return JSON.parse(toolArgs);
  } catch {
    return null;
  }
}

export function renderDecision({ answers }: HookAdapter, event: HookEvent, decision: HookDecision): string {
  const answer = answerOf(answers, event, decision);
  return typeof answer === "string" ? answer : JSON.stringify(answer);
}

function answerOf(answers: HookAdapter["answers"], event: HookEvent, decision: HookDecision): object | string {
  switch (decision.kind) {
    case "allow":
      return answers.allow?.(event) ?? "";
    case "context":
      return answers.context(decision.text);
    case "ask":
      return (answers.ask ?? answers.deny)(decision.reason);
    case "block":
      return answers.block(decision.reason);
    case "deny":
      return answers.deny(decision.reason);
  }
}

const claudeAdapter: HookAdapter = {
  answers: { ask: preToolAnswer("ask"), block, context: (text) => text, deny: preToolAnswer("deny") },
  defaults: { [AUTO_MEMORY_KEY]: false },
  file: ".claude/settings.json",
  handler: (command, { event, timeoutSeconds }) => ({
    command,
    ...(PERMISSION_EVENTS.has(event) ? { onFailure: "block" } : {}),
    timeout: timeoutSeconds,
    type: "command",
  }),
  label: "Claude Code",
  layout: "grouped",
  name: "claude",
  parse: editorParse,
  registrations: [
    registration("before-edit", "PreToolUse", "Edit|Write|NotebookEdit"),
    registration("before-shell", "PreToolUse", "Bash|PowerShell|Monitor"),
    registration("after-tool", "PostToolUse", "Edit|Write|NotebookEdit|Bash|PowerShell|Monitor"),
    ...LIFECYCLE,
  ],
  support: "verified",
};

const codexAdapter: HookAdapter = {
  answers: {
    allow: (event) => (event === "stop" ? {} : ""),
    block,
    context: (text) => text,
    deny: preToolAnswer("deny"),
  },
  file: ".codex/hooks.json",
  handler: (command, { event, timeoutSeconds }) => ({
    command,
    statusMessage: `ari ${event}`,
    timeout: timeoutSeconds,
    type: "command",
  }),
  label: "Codex CLI",
  layout: "grouped",
  name: "codex",
  parse: codexParse,
  registrations: [
    registration("before-edit", "PreToolUse", "^apply_patch$"),
    registration("before-shell", "PreToolUse", "^Bash$"),
    registration("after-tool", "PostToolUse", "^(Bash|apply_patch)$"),
    ...LIFECYCLE,
  ],
  support: "verified",
};

const geminiAdapter: HookAdapter = {
  answers: {
    block: (reason) => ({ decision: "deny", reason }),
    context: (additionalContext) => ({ hookSpecificOutput: { additionalContext } }),
    deny: (reason) => ({ decision: "deny", reason }),
  },
  file: ".gemini/settings.json",
  handler: (command, { event, timeoutSeconds }) => ({
    command,
    name: `ari-${event}`,
    timeout: timeoutSeconds * MILLISECONDS_PER_SECOND,
    type: "command",
  }),
  label: "Gemini CLI",
  layout: "grouped",
  name: "gemini",
  parse: editorParse,
  registrations: [
    registration("before-edit", "BeforeTool", "write_file|replace"),
    registration("before-shell", "BeforeTool", GEMINI_SHELL_TOOL),
    registration("after-tool", "AfterTool", "write_file|replace|run_shell_command"),
    registration("stop", "AfterAgent", "*"),
    registration("pre-compact", "PreCompress", "*"),
    registration("session-start", "SessionStart", "*"),
  ],
  support: "verified",
};

const cursorAdapter: HookAdapter = {
  answers: {
    allow: (event) => (PERMISSION_EVENTS.has(event) ? { permission: "allow" } : {}),
    block: (reason) => ({ followup_message: reason }),
    context: (text) => ({ additional_context: text }),
    deny: (reason) => ({ agent_message: reason, permission: "deny", user_message: reason }),
  },
  file: ".cursor/hooks.json",
  handler: (command, { event, timeoutSeconds }) => ({
    command,
    ...(PERMISSION_EVENTS.has(event) ? { failClosed: true } : {}),
    timeout: timeoutSeconds,
  }),
  label: "Cursor",
  layout: "flat",
  name: "cursor",
  parse: cursorParse,
  registrations: [
    registration("before-shell", "beforeShellExecution"),
    registration("after-tool", "afterFileEdit"),
    registration("stop", "stop"),
    registration("pre-compact", "preCompact"),
    registration("session-start", "sessionStart"),
  ],
  support: "partial",
};

const copilotAdapter: HookAdapter = {
  answers: {
    allow: (event) => (PERMISSION_EVENTS.has(event) ? { permissionDecision: "allow" } : ""),
    block,
    context: (additionalContext) => ({ additionalContext }),
    deny: (permissionDecisionReason) => ({ permissionDecision: "deny", permissionDecisionReason }),
  },
  file: ".github/hooks/ari.json",
  handler: (command, { matcher, timeoutSeconds }) => ({
    bash: command,
    ...(matcher === null ? {} : { matcher }),
    powershell: command,
    timeoutSec: timeoutSeconds,
    type: "command",
  }),
  label: "GitHub Copilot CLI",
  layout: "flat",
  name: "copilot",
  parse: copilotParse,
  registrations: [
    registration("before-shell", "preToolUse", "bash|powershell"),
    registration("stop", "agentStop"),
    registration("pre-compact", "preCompact"),
    registration("session-start", "sessionStart"),
  ],
  support: "partial",
};

export const HOOK_ADAPTERS: readonly HookAdapter[] = [
  claudeAdapter,
  codexAdapter,
  geminiAdapter,
  cursorAdapter,
  copilotAdapter,
];
