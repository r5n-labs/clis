export const AGENT_VARIABLES = [
  "CLAUDECODE",
  "CODEX_THREAD_ID",
  "CODEX_CI",
  "CODEX_SANDBOX",
  "GEMINI_CLI",
  "COPILOT_CLI",
  "CURSOR_AGENT",
  "OPENCODE",
  "AI_AGENT",
] as const;

export type AgentVariable = (typeof AGENT_VARIABLES)[number];

export function agentVariable(environment: NodeJS.ProcessEnv = process.env): AgentVariable | null {
  return AGENT_VARIABLES.find((name) => (environment[name] ?? "").length > 0) ?? null;
}
