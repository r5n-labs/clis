import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { HOOK_ADAPTERS } from "../../src/services/hooks/adapters";
import { gitHookScript } from "../../src/services/hooks/git";
import { agentHooksText } from "../../src/services/hooks/install";
import { type UserAgent, userHooksText } from "../../src/services/hooks/user-hooks";
import { USER_SKILL_TEXT, type UserSkill } from "../../src/services/install/user-skill";
import type { TestRepo } from "./git-repo";

export type Manifest = { agents: UserAgent[]; skills: UserSkill[] };

const EXECUTABLE_MODE = 0o755;
const FIRST_TIMEOUT = /"timeout": ?\d+/;
const USER_HOOK_FILES: Readonly<Record<UserAgent, string>> = {
  claude: ".claude/settings.json",
  codex: ".codex/hooks.json",
  copilot: ".copilot/hooks/ari.json",
  cursor: ".cursor/hooks.json",
  gemini: ".gemini/settings.json",
};
const SKILL_FILES: Readonly<Record<UserSkill, string>> = {
  agents: ".agents/skills/ari/SKILL.md",
  claude: ".claude/skills/ari/SKILL.md",
};

export function homeOf(repo: TestRepo): string {
  return join(repo.parent, "home");
}

export function writeHome(repo: TestRepo, file: string, text: string): string {
  const path = join(homeOf(repo), file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

export function writeManifest(repo: TestRepo, manifest: Manifest): void {
  const document = { ...manifest, ariVersion: "0.0.0", installedAt: "2026-12-01T00:00:00.000Z", schema: 1 };
  writeHome(repo, ".ari/user-install.json", `${JSON.stringify(document, null, 2)}\n`);
}

export function writeUserHooks(repo: TestRepo, agent: UserAgent, state: "current" | "outdated" = "current"): string {
  const text = userHooksText(agent, null);
  return writeHome(repo, USER_HOOK_FILES[agent], state === "current" ? text : older(text));
}

export function userHooksFileOf(agent: UserAgent): string {
  return USER_HOOK_FILES[agent];
}

export function writeUserSkill(repo: TestRepo, skill: UserSkill): void {
  writeHome(repo, SKILL_FILES[skill], USER_SKILL_TEXT);
}

export function writeOutdatedProjectHooks(repo: TestRepo, agent: string): void {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
  if (adapter === undefined) throw new Error(`no adapter for ${agent}`);
  repo.write(adapter.file, older(agentHooksText(adapter, null)));
}

export function writeGitHook(repo: TestRepo, name: string, text: string | null = null): string {
  const path = join(repo.root, ".git", "hooks", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text ?? gitHookScript(name) ?? "");
  chmodSync(path, EXECUTABLE_MODE);
  return path;
}

export function noticesOf(repo: TestRepo): Record<string, string> | null {
  const path = join(homeOf(repo), ".ari", "notices.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, string>) : null;
}

export function writeNotices(repo: TestRepo, notices: Record<string, string>): void {
  writeHome(repo, ".ari/notices.json", `${JSON.stringify(notices)}\n`);
}

function older(text: string): string {
  if (!FIRST_TIMEOUT.test(text)) throw new Error("no timeout to change");
  return text.replace(FIRST_TIMEOUT, '"timeout": 7');
}
