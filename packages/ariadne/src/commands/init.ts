import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { type InitResult, initialiseProject } from "../services/agents-md";
import { SETUP_SKILL } from "../services/skills/registry";
import { carryTrust } from "../services/trust/carry";
import { commaList, projectRoot } from "./shared";

export const init = defineCommand({
  args: args({
    agents: {
      description: "Install agent hooks, comma-separated (claude,codex,gemini,cursor,copilot,git)",
      type: "string",
    },
    gitHooks: { default: false, description: "Install the pre-commit and pre-push git hooks", type: "boolean" },
    mcp: { description: "Register ari's MCP server, comma-separated (claude,codex,gemini,cursor)", type: "string" },
    pack: { description: "Default methodology pack for new tasks", type: "string" },
    skills: { description: "Install ari's skills, comma-separated (claude,codex,gemini,cursor)", type: "string" },
  }),
  description: "Create .ari/ and the AGENTS.md block, and optionally install hooks, MCP servers and skills",
  examples: [
    "ari init",
    "ari init --pack tdd --agents claude,codex --git-hooks",
    "ari init --agents claude --mcp claude --skills claude",
  ],
  json: true,
  name: "init",
  run: async (ctx) => {
    const root = await projectRoot();
    const result = await carryTrust(root, () =>
      initialiseProject(root, {
        agents: commaList(ctx.args.agents),
        gitHooks: ctx.args.gitHooks,
        mcp: commaList(ctx.args.mcp),
        pack: ctx.args.pack,
        skills: commaList(ctx.args.skills),
      }),
    );
    ctx.output.result(result, renderInit);
  },
});

function renderInit(result: InitResult): string {
  const setupFirst = result.skills.some((skill) => skill.agent === "claude" && skill.skill === SETUP_SKILL.name);
  const hooks = result.hooks.flatMap((installed) =>
    "files" in installed
      ? installed.files.map((file) => `git ${file.hook}: ${file.action} (${file.path})`)
      : [`${installed.agent} hooks: ${installed.action} (${installed.file})`],
  );
  return [
    `.ari/config.json: ${result.config} (pack ${result.pack})`,
    `${result.agentsMd.path}: ${result.agentsMd.action}`,
    ...hooks,
    ...result.mcp.map((server) => `${server.agent} MCP server: ${server.action} (${server.file})`),
    ...result.skills.map((skill) => `${skill.agent} skill ${skill.skill}: ${skill.action} (${skill.file})`),
    `Next: ${setupFirst ? "ari setup, then " : ""}ari new "<title>"`,
  ].join("\n");
}
