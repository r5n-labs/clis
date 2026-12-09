import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { type InitResult, initialiseProject } from "../services/agents-md";
import { carryTrust } from "../services/trust/carry";
import { commaList, projectRoot } from "./shared";

export const init = defineCommand({
  args: args({
    agents: {
      description: "Install agent hooks, comma-separated (claude,codex,gemini,cursor,copilot,git)",
      type: "string",
    },
    gitHooks: { default: false, description: "Install the pre-commit and pre-push git hooks", type: "boolean" },
    pack: { description: "Default methodology pack for new tasks", type: "string" },
  }),
  description: "Create .ari/ and the AGENTS.md block, and optionally install agent and git hooks",
  examples: ["ari init", "ari init --pack tdd --agents claude,codex --git-hooks"],
  json: true,
  name: "init",
  run: async (ctx) => {
    const root = await projectRoot();
    const result = await carryTrust(root, () =>
      initialiseProject(root, { agents: commaList(ctx.args.agents), gitHooks: ctx.args.gitHooks, pack: ctx.args.pack }),
    );
    ctx.output.result(result, renderInit);
  },
});

function renderInit(result: InitResult): string {
  const hooks = result.hooks.flatMap((installed) =>
    "files" in installed
      ? installed.files.map((file) => `git ${file.hook}: ${file.action} (${file.path})`)
      : [
          `${installed.agent} hooks: ${installed.action} (${installed.file})`,
          ...installed.settings.map(
            (change) => `${installed.agent} ${change.key}: ${change.action} (${installed.file})`,
          ),
        ],
  );
  return [
    `.ari/config.json: ${result.config} (pack ${result.pack})`,
    `${result.agentsMd.path}: ${result.agentsMd.action}`,
    ...hooks,
    'Next: ari new "<title>"',
  ].join("\n");
}
