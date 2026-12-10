import { compareStrings } from "../../domain/compare";
import type { AgentConfig, AriConfig } from "../../domain/types";
import { type DoctorCheck, fail, pass, warn } from "./result";

const AGENTS = "agent binaries";
const DETECT_COMMAND = "ari install --dry-run";

export function checkAgentBinaries(config: AriConfig): DoctorCheck[] {
  const names = Object.keys(config.agents).sort(compareStrings);
  if (names.length === 0) {
    return [pass(AGENTS, "none configured; 'ari agents add <preset>' adds one for ari run and ari review")];
  }
  const used = routedAgents(config);
  return names.map((name) => checkAgent(name, config.agents[name], used.has(name)));
}

function checkAgent(name: string, agent: AgentConfig | undefined, routed: boolean): DoctorCheck {
  const label = `agent ${name}`;
  const binaries = [
    ...new Set([agent?.command[0], agent?.reviewCommand?.[0]].filter((binary) => binary !== undefined)),
  ];
  const found = binaries.map((binary) => ({ binary, path: Bun.which(binary) }));
  const missing = found.filter((entry) => entry.path === null).map((entry) => entry.binary);
  if (missing.length === 0) return pass(label, found.map((entry) => `${entry.binary} at ${entry.path}`).join("; "));
  const detail = `${missing.join(", ")} not found on PATH${routed ? ", and the routing or review gate uses this agent" : ""}`;
  const hint = `Install ${missing.join(" and ")} and put it on PATH, then run '${DETECT_COMMAND}'`;
  return routed ? fail(label, detail, hint) : warn(label, detail, hint);
}

function routedAgents(config: AriConfig): Set<string> {
  const { review, routing } = config;
  const refs = [routing.default, routing.review, ...Object.values(routing.stages)];
  const names = refs.flatMap((ref) => (ref === null ? [] : [ref.agent]));
  return new Set([...names, ...(review.agent === undefined ? [] : [review.agent])]);
}
