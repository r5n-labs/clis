import { join } from "node:path";
import { record, string } from "banditypes";
import { type UserEnvironment, userState } from "../integrations/user-paths";
import { renderDecision } from "./adapters";
import { fieldOf } from "./payload";
import { canonicalPath } from "./projects";
import type { HookNotice, SessionOutcome } from "./session-outcome";
import { repositoryRootOf } from "./session-start";
import { readState, writeAtomically } from "./settings-file";
import type { HookAdapter, HookEvent, HookPayload } from "./types";

export const NOTICES_FILE = "notices.json";
const NOTICE_INTERVAL_MILLISECONDS = 86_400_000;
const PRIVATE_MODE = 0o600;
const NOTICE_AGENTS: ReadonlySet<string> = new Set(["claude", "codex", "gemini"]);
const EVENT_FIELD = "hook_event_name";
const TRANSCRIPT_FIELD = "transcript_path";
const CURSOR_FIELDS = ["workspace_roots", "cursor_version"];
const COPILOT_FIELDS = ["sessionId", "initialPrompt", "timestamp"];
const SESSION_EVENT: HookEvent = "session-start";
const noticesSchema = record(string());

export function renderOutcome(
  adapter: HookAdapter,
  event: HookEvent,
  outcome: SessionOutcome,
  payload: HookPayload,
  env: UserEnvironment = process.env,
): string {
  const { decision, notice } = outcome;
  const agentEvent = noticeEvent(adapter, event, payload);
  if (decision.kind !== "context" || notice === undefined || agentEvent === null || !due(notice, env)) {
    return renderDecision(adapter, event, decision);
  }
  return JSON.stringify({
    hookSpecificOutput: { additionalContext: decision.text, hookEventName: agentEvent },
    systemMessage: notice.text,
  });
}

export function renderAsideNotice(
  host: HookAdapter,
  cwd: string,
  payload: HookPayload,
  env: UserEnvironment = process.env,
): string {
  const allow = renderDecision(host, SESSION_EVENT, { kind: "allow" });
  if (noticeEvent(host, SESSION_EVENT, payload) === null) return allow;
  const root = repositoryRootOf(canonicalPath(cwd)) ?? cwd;
  const text = `ari: this repository registers ari's project hooks, but ari cannot tell whether ${host.label} runs them here; if this session shows no ari context, run 'ari doctor'.`;
  return due({ key: `${root}\n${text}`, text }, env) ? JSON.stringify({ systemMessage: text }) : allow;
}

function noticeEvent(adapter: HookAdapter, event: HookEvent, payload: HookPayload): string | null {
  if (!NOTICE_AGENTS.has(adapter.name)) return null;
  const agentEvent = adapter.registrations.find((registration) => registration.event === event)?.agentEvent;
  if (agentEvent === undefined || fieldOf(payload, EVENT_FIELD) !== agentEvent) return null;
  const present = (field: string): boolean => fieldOf(payload, field) !== undefined;
  if (CURSOR_FIELDS.some(present)) return null;
  if (COPILOT_FIELDS.some(present) && !present(TRANSCRIPT_FIELD)) return null;
  return agentEvent;
}

function due(notice: HookNotice, env: UserEnvironment): boolean {
  const now = Date.now();
  const path = join(userState(env), NOTICES_FILE);
  const shown = readState(path, (value) => noticesSchema(value), {});
  const recent = (at: string | undefined): boolean => now - (Date.parse(at ?? "") || 0) < NOTICE_INTERVAL_MILLISECONDS;
  if (recent(shown[notice.key])) return false;
  const kept = Object.entries(shown).filter(([, at]) => recent(at));
  writeQuietly(path, `${JSON.stringify(Object.fromEntries([...kept, [notice.key, new Date(now).toISOString()]]))}\n`);
  return true;
}

function writeQuietly(path: string, text: string): void {
  try {
    writeAtomically(path, text, PRIVATE_MODE);
  } catch {
    return;
  }
}
