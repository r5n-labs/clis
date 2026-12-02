import type { InstallScope } from "../integrations/scope";
import type { TargetKind } from "./types";

export type TargetLocation = { kind: TargetKind; agent: string | null; scope: InstallScope };

type Verb = "install" | "uninstall";

const GIT_AGENT = "git";
const INIT_COMMAND = "ari init";

export function installCommand(target: TargetLocation): string | null {
  return target.kind === "config" ? INIT_COMMAND : layerCommand("install", target);
}

export function undoCommand(target: TargetLocation): string | null {
  return layerCommand("uninstall", target);
}

function layerCommand(verb: Verb, { agent, kind, scope }: TargetLocation): string | null {
  switch (kind) {
    case "hooks":
      return agent === null ? null : `ari hooks ${verb} --agent ${agent}`;
    case "git":
      return `ari hooks ${verb} --agent ${GIT_AGENT}`;
    case "mcp":
      return agent === null ? null : `ari mcp ${verb} --agent ${agent}${scopeFlag(scope)}`;
    case "skill":
      return agent === null ? null : `ari skills ${verb} --agent ${agent}${scopeFlag(scope)}`;
    case "config":
    case "routing":
      return null;
  }
}

function scopeFlag(scope: InstallScope): string {
  return scope === "user" ? " --scope user" : "";
}
