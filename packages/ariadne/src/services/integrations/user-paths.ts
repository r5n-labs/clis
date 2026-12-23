import { homedir } from "node:os";
import { join, resolve } from "node:path";

export type UserEnvironment = Readonly<Record<string, string | undefined>>;

const ARI_DIRECTORY = ".ari";
const RECEIPTS_DIRECTORY = "receipts";
const CLAUDE_DIRECTORY = ".claude";
const CODEX_DIRECTORY = ".codex";
const GEMINI_DIRECTORY = ".gemini";
const CURSOR_DIRECTORY = ".cursor";
const COPILOT_DIRECTORY = ".copilot";

export function userHome(env: UserEnvironment = process.env): string {
  return setting(env, "HOME") ?? homedir();
}

export function claudeHome(env: UserEnvironment = process.env): string {
  return setting(env, "CLAUDE_CONFIG_DIR") ?? join(userHome(env), CLAUDE_DIRECTORY);
}

export function codexHome(env: UserEnvironment = process.env): string {
  return setting(env, "CODEX_HOME") ?? join(userHome(env), CODEX_DIRECTORY);
}

export function geminiHome(env: UserEnvironment = process.env): string {
  return join(setting(env, "GEMINI_CLI_HOME") ?? userHome(env), GEMINI_DIRECTORY);
}

export function cursorHome(env: UserEnvironment = process.env): string {
  return join(userHome(env), CURSOR_DIRECTORY);
}

export function copilotHome(env: UserEnvironment = process.env): string {
  return setting(env, "COPILOT_HOME") ?? join(userHome(env), COPILOT_DIRECTORY);
}

export function userState(env: UserEnvironment = process.env): string {
  return join(userHome(env), ARI_DIRECTORY);
}

export function userReceipts(env: UserEnvironment = process.env): string {
  return join(userState(env), RECEIPTS_DIRECTORY);
}

function setting(env: UserEnvironment, name: string): string | null {
  const value = env[name];
  return value === undefined || value.length === 0 ? null : resolve(value);
}
