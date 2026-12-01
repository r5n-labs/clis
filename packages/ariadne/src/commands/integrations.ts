import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import type { InstallAction } from "../services/hooks/settings-file";
import {
  INSTALL_SCOPES,
  type InstallScope,
  requireScope,
  type ScopeBase,
  type ScopedFile,
  scopeBase,
} from "../services/integrations/scope";
import { requireText } from "./shared";

export type IntegrationChange = { agent: string; scope: InstallScope; file: string; action: InstallAction };
export type IntegrationSummary = { agent: string; label: string; files: ScopedFile[] };
export type Integration<Target, Change extends IntegrationChange> = {
  group: string;
  noun: string;
  agents: readonly string[];
  example: { project: string; user: string };
  target(name: string): Target;
  install(target: Target, scope: ScopeBase): Change;
  uninstall(target: Target, scope: ScopeBase): Change;
  summaries(project: ScopeBase, user: ScopeBase): IntegrationSummary[];
};

export function integrationCommands<Target, Change extends IntegrationChange>(
  integration: Integration<Target, Change>,
  descriptions: { install: string; uninstall: string; list: string },
) {
  const { agents, example, group, noun } = integration;
  const change = (name: "install" | "uninstall", apply: (target: Target, scope: ScopeBase) => Change) => {
    const usage = `ari ${group} ${name} --agent`;
    return defineCommand({
      args: args({
        agent: { description: `Agent: ${agents.join(", ")}`, type: "string" },
        scope: { description: `Where to write: ${INSTALL_SCOPES.join(" or ")} (default: project)`, type: "string" },
      }),
      description: descriptions[name],
      examples: [`${usage} ${example.project}`, `${usage} ${example.user} --scope user`],
      json: true,
      name,
      run: async (ctx) => {
        const target = integration.target(requireText(ctx.args.agent, "--agent", `${usage} <name>`));
        const scope = await scopeBase(requireScope(ctx.args.scope), process.cwd());
        const result = apply(target, scope);
        ctx.output.result(
          result,
          (done) => `${done.agent} ${noun} ${done.action} in ${done.file} (${done.scope} scope)`,
        );
      },
    });
  };
  const list = defineCommand({
    description: descriptions.list,
    examples: [`ari ${group} list --json`],
    json: true,
    name: "list",
    run: async (ctx) => {
      const cwd = process.cwd();
      const rows = integration.summaries(await scopeBase("project", cwd), await scopeBase("user", cwd));
      ctx.output.result({ agents: rows }, ({ agents: summaries }) => summaries.map(renderSummary).join("\n"));
    },
  });
  return [change("install", integration.install), change("uninstall", integration.uninstall), list];
}

function renderSummary(summary: IntegrationSummary): string {
  const files = summary.files.map(
    (file) => `${file.scope} ${file.installed ? "installed" : "not installed"} ${file.file}`,
  );
  return `${summary.agent}  ${files.join("; ")}`;
}
