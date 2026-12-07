import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { PathEnvironment } from "../absolute-path";
import { displayPath } from "../integrations/scope";
import { entryAt } from "../paths";
import { skillFile, skillTarget } from "../skills/install";
import { SETUP_SKILL } from "../skills/registry";
import { SKILL_MARKER } from "../skills/template";
import { escapedText } from "./escape";
import { isLinkedWorktree } from "./git-directories";

type Source = "project" | "user" | "configured";
type Candidate = { source: Source; file: string; shown: string };

const CLAUDE = "claude";
const CONFIG_DIRECTORY_VARIABLE = "CLAUDE_CONFIG_DIR";
const CONFIGURED_SKILLS = "skills";
const INSTALL_COMMAND = `ari skills install --agent ${CLAUDE} --skill ${SETUP_SKILL.name}`;

export async function requireSetupSkill(root: string, environment: PathEnvironment = process.env): Promise<void> {
  for (const candidate of candidates(root, environment)) {
    if (entryAt(candidate.file) === null) continue;
    const text = readText(candidate.file);
    if (text === SETUP_SKILL.text) return;
    throw staleCopy(candidate, text);
  }
  const target = skillTarget(CLAUDE);
  if ((await isLinkedWorktree(root)) && !existsSync(join(root, target.project))) {
    throw new Exit(
      "This is a linked worktree without its own .claude/skills, so Claude Code may load the ariadne-setup skill of the main checkout, which ari cannot check",
      `Run '${INSTALL_COMMAND}' here, so that this worktree has a copy that ari can check`,
      FAILURE_EXIT_CODE,
      { tag: "SetupSkillUnverifiable" },
    );
  }
  throw new Exit(
    `The ${SETUP_SKILL.name} skill is not installed for Claude Code in this repository`,
    `Run '${INSTALL_COMMAND}'`,
    FAILURE_EXIT_CODE,
    { tag: "SetupSkillMissing" },
  );
}

function candidates(root: string, environment: PathEnvironment): Candidate[] {
  const target = skillTarget(CLAUDE);
  const configured = environment[CONFIG_DIRECTORY_VARIABLE];
  const project: Candidate = {
    file: join(root, skillFile(target, "project", SETUP_SKILL.name)),
    shown: skillFile(target, "project", SETUP_SKILL.name),
    source: "project",
  };
  if (configured !== undefined && configured !== "") {
    const file = resolve(root, configured, CONFIGURED_SKILLS, SETUP_SKILL.name, "SKILL.md");
    return [{ file, shown: escapedText(file), source: "configured" }, project];
  }
  const user = skillFile(target, "user", SETUP_SKILL.name);
  return [{ file: join(homedir(), user), shown: displayPath("user", user), source: "user" }, project];
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function staleCopy({ shown, source }: Candidate, text: string | null): Exit {
  const foreign = text === null || !text.includes(SKILL_MARKER);
  const what = foreign
    ? `${shown} is not a skill that ari wrote, and Claude Code would run it for /${SETUP_SKILL.name}`
    : `${shown} differs from the ${SETUP_SKILL.name} skill that this ari installs, and Claude Code would run it`;
  return new Exit(what, refreshHint(source, foreign), FAILURE_EXIT_CODE, { tag: "SetupSkillStale" });
}

function refreshHint(source: Source, foreign: boolean): string {
  if (source === "configured") {
    return `Move or remove it, or unset ${CONFIG_DIRECTORY_VARIABLE}, then start the setup again`;
  }
  const command = source === "user" ? `${INSTALL_COMMAND} --scope user` : INSTALL_COMMAND;
  return foreign ? `Move or remove it, then run '${command}'` : `Run '${command}'`;
}
