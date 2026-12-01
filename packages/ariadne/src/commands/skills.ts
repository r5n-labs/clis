import { defineCommand } from "../define-command";
import { installSkill, SKILL_TARGETS, skillSummaries, skillTarget, uninstallSkill } from "../services/skills/install";
import { SKILL_NAME } from "../services/skills/template";
import { integrationCommands } from "./integrations";

export const skills = defineCommand({
  description: `Install the ${SKILL_NAME} skill, which teaches an agent the task loop`,
  name: "skills",
  subcommands: integrationCommands(
    {
      agents: SKILL_TARGETS.map((target) => target.agent),
      example: { project: "claude", user: "codex" },
      group: "skills",
      install: installSkill,
      noun: `skill "${SKILL_NAME}"`,
      summaries: skillSummaries,
      target: skillTarget,
      uninstall: uninstallSkill,
    },
    {
      install: `Write the ${SKILL_NAME} skill into an agent's skills directory`,
      list: `List the agents ari can install the ${SKILL_NAME} skill for, and where it is installed`,
      uninstall: `Remove the ${SKILL_NAME} skill that ari installed, and nothing else`,
    },
  ),
});
