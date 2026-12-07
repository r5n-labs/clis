import { TRUST_ENVIRONMENT_VARIABLE } from "../trust/status";

export type SetupSettings = {
  env: Record<string, string>;
  permissions: { ask: readonly string[]; deny: readonly string[] };
};

export const SETUP_PROMPT = "/ariadne-setup";

const ENVIRONMENT_FILES = ["**/.env", "**/.env.*"];
const KEY_FILES = ["**/*.pem", "**/*.key"];
const PROTECTED_FILES = [".ari/**", ".claude/settings.json", ".claude/settings.local.json", ".mcp.json"];
const ASKED_FILES = [".agents/skills/**"];
const PEOPLE_ONLY_COMMANDS = ["approve", "amend", "resolve", "trust", "snapshot restore"];
const PROGRAMS = ["ari", "ariadne"];
const GLOBAL_OPTIONS = ["", " --json", " -j"];

export const SETUP_SETTINGS: SetupSettings = {
  env: { [TRUST_ENVIRONMENT_VARIABLE]: "" },
  permissions: {
    ask: ASKED_FILES.map((pattern) => `Edit(${pattern})`),
    deny: [
      ...[...ENVIRONMENT_FILES, ...KEY_FILES].map((pattern) => `Read(${pattern})`),
      ...PROTECTED_FILES.map((pattern) => `Edit(${pattern})`),
      ...PEOPLE_ONLY_COMMANDS.flatMap((command) =>
        PROGRAMS.flatMap((program) => GLOBAL_OPTIONS.map((options) => `Bash(${program}${options} ${command}:*)`)),
      ),
    ],
  },
};

export function setupArgv(claudePath: string): string[] {
  return [
    claudePath,
    "--permission-mode",
    "default",
    "--strict-mcp-config",
    "--settings",
    JSON.stringify(SETUP_SETTINGS),
    "--",
    SETUP_PROMPT,
  ];
}
