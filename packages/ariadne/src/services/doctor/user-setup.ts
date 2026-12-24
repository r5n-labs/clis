import { existsSync } from "node:fs";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { readSeen } from "../hooks/user-scope";
import { readUserManifest, userManifestPath } from "../install/user-manifest";
import { runSetupProbes, USER_SETUP } from "../setup-check/check";
import { type DoctorCheck, pass, warn } from "./result";

type Ran = { agent: string; elapsed: number | null };

const NAME = "user setup";
const IN_PLACE = "everything ~/.ari/user-install.json lists is in place";
const UNREADABLE_HINT = "Fix or remove the file, then run 'ari doctor' again";
const RAN_NAME = "user hooks ran";
const RAN_WITHIN_DAYS = 14;
const DAY_MILLISECONDS = 86_400_000;
const NEVER = "never in a repository with .ari/";
const RAN_HINT =
  "Start a session of each agent in a repository with .ari/; Codex runs a new or changed hook only after you review it in /hooks";

export function checkUserSetup(environment: NodeJS.ProcessEnv, now: number = Date.now()): DoctorCheck[] {
  return [...setupCheck(environment), ...ranCheck(environment, now)];
}

function setupCheck(environment: NodeJS.ProcessEnv): DoctorCheck[] {
  const listed = existsSync(userManifestPath(environment));
  const { findings, unreadable } = runSetupProbes({ agent: null, env: environment, workspace: null }, USER_SETUP);
  if (findings.length === 0 && unreadable.length === 0) return listed ? [pass(NAME, IN_PLACE)] : [];
  const problems = [
    ...findings.map(({ problem }) => problem),
    ...unreadable.map(({ file, reason }) => `${file} ${reason}`),
  ];
  const commands = [...new Set(findings.map(({ command }) => `'${command}'`))];
  const hint = commands.length === 0 ? UNREADABLE_HINT : `Run ${commands.join(" and ")}`;
  return [warn(NAME, problems.join("; "), hint)];
}

function ranCheck(environment: NodeJS.ProcessEnv, now: number): DoctorCheck[] {
  const manifest = readUserManifest(environment);
  if (manifest === null || manifest.agents.length === 0) return [];
  const seen = readSeen(environment);
  const ran: Ran[] = manifest.agents.map((agent) => {
    const at = Date.parse(seen[agent] ?? "");
    return { agent, elapsed: Number.isNaN(at) ? null : Math.max(0, now - at) };
  });
  const detail = ran.map(({ agent, elapsed }) => `${labelOf(agent)} ${ranText(elapsed)}`).join("; ");
  const stale = ran.some(({ elapsed }) => elapsed === null || elapsed > RAN_WITHIN_DAYS * DAY_MILLISECONDS);
  return [stale ? warn(RAN_NAME, detail, RAN_HINT) : pass(RAN_NAME, detail)];
}

function ranText(elapsed: number | null): string {
  if (elapsed === null) return NEVER;
  const days = Math.floor(elapsed / DAY_MILLISECONDS);
  if (days === 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function labelOf(agent: string): string {
  return HOOK_ADAPTERS.find((adapter) => adapter.name === agent)?.label ?? agent;
}
