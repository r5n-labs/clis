import { basename, dirname, join } from "node:path";
import { canonicalPath } from "../hooks/projects";
import type { UserAgent } from "../hooks/user-hooks";
import type { ManagedFile } from "../integrations/managed-file";
import { claudeHome, type UserEnvironment, userHome, userReceipts } from "../integrations/user-paths";

export type UserSkill = "claude" | "agents";

export const USER_SKILLS: readonly UserSkill[] = ["claude", "agents"];
export const USER_SKILL_READERS: Readonly<Record<UserSkill, readonly UserAgent[]>> = {
  agents: ["codex", "gemini", "copilot"],
  claude: ["claude"],
};
export const USER_SKILL_LABELS: Readonly<Record<UserSkill, string>> = {
  agents: "Codex, Gemini CLI and Copilot CLI",
  claude: "Claude Code",
};
export const USER_SKILLS_STORE = "user-skills.json";
export const USER_SKILL_MARKER = "<!-- ari:user-skill -->";

const SKILL_NAME = "ari";
const SKILL_FILE = "SKILL.md";
const SKILLS_DIRECTORY = "skills";
const AGENTS_DIRECTORY = ".agents";

export const USER_SKILL_TEXT = [
  "---",
  `name: ${SKILL_NAME}`,
  "description: Work through ari's task loop in a repository that holds an .ari/ directory. Use it when the session brief names ari, when a task contract under .ari/tasks/ governs the change, or when you are asked to plan, check, finish or record work that ari tracks.",
  "---",
  USER_SKILL_MARKER,
  "",
  "# Working with ari",
  "",
  "ari tracks work in this repository as tasks. Each task has a contract: the files it may change, its acceptance criteria and the checks that ari runs itself. Work in this loop:",
  "",
  "1. Run `ari next` and follow the one action it prints.",
  "2. Change only the files inside the active task's scope.",
  "3. Run `ari check` to evaluate the gates of the current stage.",
  "4. Run `ari done`; it records the evidence and advances the task. Fix what it reports and run it again.",
  "",
  "- Reload the context of the active task with `ari context`.",
  '- Record what you learn with `ari note "<text>"`. Never record tokens or credentials.',
  '- When only a person can decide, run `ari task <id> --block "<question>"`, file the answer that you suggest, or the reason for a changed contract, with `ari propose`, tell the person the one command that it prints, and stop.',
  "- `ari --help --json` describes every command.",
  "",
  "Only people decide: never run `ari memory --restore`, `ari install --signing` or `ari install --presence`, and start `ari approve` only when the session start says that you may.",
  "",
].join("\n");

export function userSkillPath(skill: UserSkill, env: UserEnvironment = process.env): string {
  const location = join(skillsDirectory(skill, env), SKILL_NAME, SKILL_FILE);
  return join(canonicalPath(dirname(location)), basename(location));
}

export function isUserSkill(text: string | null): boolean {
  return (text ?? "").includes(USER_SKILL_MARKER);
}

export function userSkillFile(skill: UserSkill, env: UserEnvironment = process.env): ManagedFile {
  return {
    base: "/",
    file: userSkillPath(skill, env),
    install: () => USER_SKILL_TEXT,
    managed: isUserSkill,
    receipts: { directory: userReceipts(env), store: USER_SKILLS_STORE },
    remove: () => null,
  };
}

function skillsDirectory(skill: UserSkill, env: UserEnvironment): string {
  return skill === "claude"
    ? join(claudeHome(env), SKILLS_DIRECTORY)
    : join(userHome(env), AGENTS_DIRECTORY, SKILLS_DIRECTORY);
}
