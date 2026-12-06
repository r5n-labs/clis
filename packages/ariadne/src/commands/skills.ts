import { args, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { INSTALL_SCOPES, requireScope, scopeBase } from "../services/integrations/scope";
import {
  installSkills,
  refusalHint,
  SKILL_TARGETS,
  type SkillChange,
  skillTarget,
  uninstallSkills,
} from "../services/skills/install";
import { requireSkills, SKILLS } from "../services/skills/registry";
import { type SkillAgentSummary, type SkillFileState, skillSummaries } from "../services/skills/status";
import { commaList, requireText } from "./shared";

type Verb = "install" | "uninstall";

const SKILL_NAMES = SKILLS.map((skill) => skill.name);
const AGENT_NAMES = SKILL_TARGETS.map((target) => target.agent);

const skillArgs = args({
  agent: { description: `Agent: ${AGENT_NAMES.join(", ")}`, type: "string" },
  scope: { description: `Where to write: ${INSTALL_SCOPES.join(" or ")} (default: project)`, type: "string" },
  skill: {
    description: `Skills, comma-separated (default: all that the agent gets): ${SKILL_NAMES.join(", ")}`,
    type: "string",
  },
});

const DESCRIPTIONS: Readonly<Record<Verb, string>> = {
  install: "Write ari's skills into an agent's skills directory, one directory for each skill",
  uninstall: "Remove the skills that ari installed, and nothing else",
};

function change(verb: Verb) {
  const usage = `ari skills ${verb} --agent`;
  return defineCommand({
    args: skillArgs,
    description: DESCRIPTIONS[verb],
    examples: [
      `${usage} claude`,
      `${usage} codex --scope user`,
      `${usage} claude --skill ariadne-design,ariadne-memory`,
    ],
    json: true,
    name: verb,
    run: async (ctx) => {
      const target = skillTarget(requireText(ctx.args.agent, "--agent", `${usage} <name>`));
      const scope = await scopeBase(requireScope(ctx.args.scope), process.cwd());
      const chosen = requireSkills(commaList(ctx.args.skill), target.agent);
      const changes =
        verb === "install" ? installSkills(target, scope, chosen) : uninstallSkills(target, scope, chosen);
      ctx.output.result(changes, (done) => renderChanges(done, target.agent));
      return changes.some((entry) => entry.action === "refused") ? FAILURE_EXIT_CODE : undefined;
    },
  });
}

const list = defineCommand({
  description: "List ari's skills, and for each agent which of them are installed and current",
  examples: ["ari skills list --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    const cwd = process.cwd();
    const agents = skillSummaries(await scopeBase("project", cwd), await scopeBase("user", cwd));
    const skills = SKILLS.map((skill) => ({
      agents: skill.agents ?? AGENT_NAMES,
      description: skill.description,
      name: skill.name,
    }));
    ctx.output.result({ skills, agents }, (listing) => renderListing(listing.skills, listing.agents));
  },
});

export const skills = defineCommand({
  description: "Install ari's skills, which teach an agent the task loop, designs, contracts, review and memory",
  name: "skills",
  subcommands: [change("install"), change("uninstall"), list],
});

function renderChanges(changes: readonly SkillChange[], agent: string): string {
  const lines = changes.map((done) =>
    done.action === "refused"
      ? `${done.agent} skill "${done.skill}" refused: ${done.reason ?? ""}`
      : `${done.agent} skill "${done.skill}" ${done.action} in ${done.file} (${done.scope} scope)`,
  );
  const refused = changes.filter((done) => done.action === "refused").length;
  return refused === 0 ? lines.join("\n") : [...lines, refusalHint(refused, agent)].join("\n");
}

function renderListing(
  skillList: readonly { name: string; description: string }[],
  agents: readonly SkillAgentSummary[],
): string {
  const skillLines = skillList.map((skill) => `${skill.name}  ${skill.description}`);
  const agentLines = agents.flatMap((summary) =>
    INSTALL_SCOPES.map(
      (scope) => `${summary.agent}  ${scope} ${scopeSummary(summary.files.filter((file) => file.scope === scope))}`,
    ),
  );
  return [...skillLines, "", ...agentLines].join("\n");
}

function scopeSummary(files: readonly SkillFileState[]): string {
  if (!files.some((file) => file.installed)) return "not installed";
  const current = files.filter((file) => file.current).length;
  const missing = files.filter((file) => !file.installed).map((file) => file.skill);
  const outdated = files.filter((file) => file.installed && !file.current).map((file) => file.skill);
  const parts = [
    `${current} of ${files.length} current`,
    ...(missing.length === 0 ? [] : [`missing ${missing.join(", ")}`]),
    ...(outdated.length === 0 ? [] : [`outdated ${outdated.join(", ")}`]),
  ];
  return parts.join("; ");
}
