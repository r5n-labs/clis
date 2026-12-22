export type HookScope = "project" | "user";

export type HookEvent = "before-edit" | "before-shell" | "after-tool" | "stop" | "pre-compact" | "session-start";

export const HOOK_EVENTS: readonly HookEvent[] = [
  "before-edit",
  "before-shell",
  "after-tool",
  "stop",
  "pre-compact",
  "session-start",
];

export const PERMISSION_EVENTS: ReadonlySet<HookEvent> = new Set(["before-edit", "before-shell"]);

export type HookInput = { event: HookEvent; cwd: string; paths: string[]; command: string | null; tool: string | null };

export type HookDecision =
  | { kind: "allow" }
  | { kind: "deny"; reason: string }
  | { kind: "ask"; reason: string }
  | { kind: "block"; reason: string }
  | { kind: "context"; text: string };

export type HookNotice = { text: string; key: string };

export type HookOutcome = { decision: HookDecision; expired: boolean; warning: string | null; notice?: HookNotice };

export type AgentSupport = "verified" | "partial";

export type HookRegistration = { event: HookEvent; agentEvent: string; matcher: string | null; timeoutSeconds: number };

type HookLayout = "grouped" | "flat";

export type HookPayload = Record<string, unknown>;

type HookAnswers = {
  ask?(reason: string): object;
  block(reason: string): object;
  deny(reason: string): object;
  context(text: string): object | string;
  allow?(event: HookEvent): object | string;
};

export type HookAdapter = {
  answers: HookAnswers;
  defaults?: Readonly<Record<string, unknown>>;
  name: string;
  label: string;
  support: AgentSupport;
  file: string;
  layout: HookLayout;
  registrations: readonly HookRegistration[];
  handler(command: string, registration: HookRegistration): Record<string, unknown>;
  parse(event: HookEvent, payload: HookPayload, fallbackCwd: string): HookInput;
};

export function isHookEvent(value: string): value is HookEvent {
  return (HOOK_EVENTS as readonly string[]).includes(value);
}
