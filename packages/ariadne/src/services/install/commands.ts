import type { TargetKind } from "./types";

export type TargetLocation = { kind: TargetKind; agent: string | null };

type Verb = "install" | "uninstall";

const GIT_AGENT = "git";
const INIT_COMMAND = "ari init";

export function installCommand(target: TargetLocation): string | null {
  return target.kind === "config" ? INIT_COMMAND : layerCommand("install", target);
}

export function undoCommand(target: TargetLocation): string | null {
  return layerCommand("uninstall", target);
}

function layerCommand(verb: Verb, { agent, kind }: TargetLocation): string | null {
  switch (kind) {
    case "hooks":
      return agent === null ? null : `ari hooks ${verb} --agent ${agent}`;
    case "git":
      return `ari hooks ${verb} --agent ${GIT_AGENT}`;
    case "memory":
    case "config":
    case "routing":
      return null;
  }
}
