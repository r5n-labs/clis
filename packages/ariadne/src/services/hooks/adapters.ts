import { firstString, hookInput, json, objectField, patchPaths, payloadCwd, stringField } from "./payload";
import type { HookAdapter, HookDecision, HookEvent, HookInput, HookPayload, HookRegistration } from "./types";

const QUICK_TIMEOUT_SECONDS = 30;
const SLOW_TIMEOUT_SECONDS = 120;
const MILLISECONDS_PER_SECOND = 1000;
const CODEX_PATCH_TOOL = "apply_patch";
const CLAUDE_EDIT_TOOLS = new Set(["Edit", "Write"]);
const GEMINI_EDIT_TOOLS = new Set(["write_file", "replace"]);
const PERMISSION_EVENTS: ReadonlySet<HookEvent> = new Set(["before-edit", "before-shell"]);

function registration(
  event: HookEvent,
  agentEvent: string,
  matcher: string | null,
  timeoutSeconds = QUICK_TIMEOUT_SECONDS,
): HookRegistration {
  return { agentEvent, event, matcher, timeoutSeconds };
}

function toolInput(payload: HookPayload): Record<string, unknown> | null {
  return objectField(payload, "tool_input");
}

function preToolDenial(reason: string): string {
  return json({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
  });
}

function claudeStyleRender(stopAllow: string): (event: HookEvent, decision: HookDecision) => string {
  return (event, decision) => {
    switch (decision.kind) {
      case "deny":
        return preToolDenial(decision.reason);
      case "block":
        return json({ decision: "block", reason: decision.reason });
      case "context":
        return decision.text;
      case "allow":
        return event === "stop" ? stopAllow : "";
    }
  };
}

function claudeParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const cwd = payloadCwd(payload, fallbackCwd);
  const tool = stringField(payload, "tool_name");
  const input = toolInput(payload);
  const path = stringField(input, "file_path");
  const editing = tool === null ? event === "before-edit" : CLAUDE_EDIT_TOOLS.has(tool);
  return hookInput(event, cwd, {
    command: stringField(input, "command"),
    paths: editing && path !== null ? [path] : [],
    tool,
  });
}

function codexParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const cwd = payloadCwd(payload, fallbackCwd);
  const tool = stringField(payload, "tool_name");
  const command = stringField(toolInput(payload), "command");
  if (tool === CODEX_PATCH_TOOL) return hookInput(event, cwd, { paths: patchPaths(command ?? ""), tool });
  return hookInput(event, cwd, { command, tool });
}

function geminiParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const cwd = payloadCwd(payload, fallbackCwd);
  const tool = stringField(payload, "tool_name");
  const input = toolInput(payload);
  const path = stringField(input, "file_path");
  const editing = tool === null ? event === "before-edit" : GEMINI_EDIT_TOOLS.has(tool);
  return hookInput(event, cwd, {
    command: stringField(input, "command"),
    paths: editing && path !== null ? [path] : [],
    tool,
  });
}

function cursorParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const cwd = stringField(payload, "cwd") ?? firstString(payload, "workspace_roots") ?? fallbackCwd;
  const path = stringField(payload, "file_path");
  return hookInput(event, cwd, {
    command: stringField(payload, "command"),
    paths: event === "after-tool" && path !== null ? [path] : [],
  });
}

function copilotParse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput {
  const cwd = payloadCwd(payload, fallbackCwd);
  return hookInput(event, cwd, {
    command: stringField(copilotToolArgs(payload), "command"),
    tool: stringField(payload, "toolName"),
  });
}

function copilotToolArgs(payload: HookPayload): unknown {
  const raw = payload.toolArgs;
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export const claudeAdapter: HookAdapter = {
  file: ".claude/settings.json",
  handler: (command, { timeoutSeconds }) => ({ command, timeout: timeoutSeconds, type: "command" }),
  label: "Claude Code",
  layout: "grouped",
  name: "claude",
  parse: claudeParse,
  registrations: [
    registration("before-edit", "PreToolUse", "Edit|Write"),
    registration("before-shell", "PreToolUse", "Bash|PowerShell"),
    registration("after-tool", "PostToolUse", "Edit|Write|Bash|PowerShell"),
    registration("stop", "Stop", null, SLOW_TIMEOUT_SECONDS),
    registration("pre-compact", "PreCompact", "manual|auto", SLOW_TIMEOUT_SECONDS),
    registration("session-start", "SessionStart", "startup|resume|clear|compact"),
  ],
  render: claudeStyleRender(""),
  support: "verified",
};

export const codexAdapter: HookAdapter = {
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
    registration("stop", "Stop", null, SLOW_TIMEOUT_SECONDS),
    registration("pre-compact", "PreCompact", "manual|auto", SLOW_TIMEOUT_SECONDS),
    registration("session-start", "SessionStart", "startup|resume|clear|compact"),
  ],
  render: claudeStyleRender("{}"),
  support: "verified",
};

export const geminiAdapter: HookAdapter = {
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
  parse: geminiParse,
  registrations: [
    registration("before-edit", "BeforeTool", "write_file|replace"),
    registration("before-shell", "BeforeTool", "run_shell_command"),
    registration("after-tool", "AfterTool", "write_file|replace|run_shell_command"),
    registration("stop", "AfterAgent", "*", SLOW_TIMEOUT_SECONDS),
    registration("pre-compact", "PreCompress", "*", SLOW_TIMEOUT_SECONDS),
    registration("session-start", "SessionStart", "*"),
  ],
  render: (_event, decision) => {
    switch (decision.kind) {
      case "deny":
      case "block":
        return json({ decision: "deny", reason: decision.reason });
      case "context":
        return json({ hookSpecificOutput: { additionalContext: decision.text } });
      case "allow":
        return "";
    }
  },
  support: "verified",
};

export const cursorAdapter: HookAdapter = {
  file: ".cursor/hooks.json",
  handler: (command, { timeoutSeconds }) => ({ command, timeout: timeoutSeconds }),
  label: "Cursor",
  layout: "flat",
  name: "cursor",
  parse: cursorParse,
  registrations: [
    registration("before-shell", "beforeShellExecution", null),
    registration("after-tool", "afterFileEdit", null),
    registration("stop", "stop", null, SLOW_TIMEOUT_SECONDS),
    registration("pre-compact", "preCompact", null, SLOW_TIMEOUT_SECONDS),
    registration("session-start", "sessionStart", null),
  ],
  render: (event, decision) => {
    switch (decision.kind) {
      case "deny":
        return json({ agent_message: decision.reason, permission: "deny", user_message: decision.reason });
      case "block":
        return json({ followup_message: decision.reason });
      case "context":
        return json({ additional_context: decision.text });
      case "allow":
        return PERMISSION_EVENTS.has(event) ? json({ permission: "allow" }) : "{}";
    }
  },
  support: "partial",
};

export const copilotAdapter: HookAdapter = {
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
    registration("stop", "agentStop", null, SLOW_TIMEOUT_SECONDS),
    registration("pre-compact", "preCompact", null, SLOW_TIMEOUT_SECONDS),
    registration("session-start", "sessionStart", null),
  ],
  render: (event, decision) => {
    switch (decision.kind) {
      case "deny":
        return json({ permissionDecision: "deny", permissionDecisionReason: decision.reason });
      case "block":
        return json({ decision: "block", reason: decision.reason });
      case "context":
        return json({ additionalContext: decision.text });
      case "allow":
        return PERMISSION_EVENTS.has(event) ? json({ permissionDecision: "allow" }) : "";
    }
  },
  support: "partial",
};

export const HOOK_ADAPTERS: readonly HookAdapter[] = [
  claudeAdapter,
  codexAdapter,
  geminiAdapter,
  cursorAdapter,
  copilotAdapter,
];
