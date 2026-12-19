import { SIGNING_COMMAND } from "./signing";
import type { TargetKind } from "./types";

export type TargetLocation = { kind: TargetKind; agent: string | null };

type Verb = "install" | "uninstall";

const SETUP_COMMAND = "ari install";

export function installCommand(target: TargetLocation): string | null {
  return target.kind === "config" ? SETUP_COMMAND : layerCommand("install", target);
}

export function undoCommand(target: TargetLocation): string | null {
  return layerCommand("uninstall", target);
}

function layerCommand(verb: Verb, { agent, kind }: TargetLocation): string | null {
  switch (kind) {
    case "hooks":
      return agent === null ? null : `ari ${verb} --agent ${agent} --hooks`;
    case "git":
      return `ari ${verb} --git-hooks`;
    case "signing":
      return verb === "install" ? SIGNING_COMMAND : null;
    case "memory":
    case "config":
    case "routing":
      return null;
  }
}
