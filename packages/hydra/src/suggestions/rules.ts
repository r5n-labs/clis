import type { Suggestion } from "@r5n/cli-core";
import type { SinkName } from "../config/alerts";
import type { DesiredState } from "../types";

export type RunnerSnapshot = {
  alive?: boolean;
  desired?: DesiredState;
  id: string;
  profile: string;
  registered?: boolean;
};

export type ProfileSnapshot = { name: string; numberOfMachines: number };

export type HomeSnapshot = {
  broken: boolean;
  configured?: boolean;
  defaultProfile?: string;
  home: string;
  otherHome?: string;
  profiles?: ProfileSnapshot[];
  runners?: RunnerSnapshot[];
  serviceDefined?: boolean;
  serviceSupported: boolean;
  sinks?: SinkName[];
  stoppedSinks?: SinkName[];
  supervisorAlive?: boolean;
  supervisorSeen?: boolean;
};

type Rule = (home: HomeSnapshot) => Suggestion | undefined;

const MAX_SUGGESTIONS = 3;

const broken: Rule = ({ broken }) =>
  broken
    ? { command: "hydra doctor", reason: "config.json cannot be read; doctor names the problem and the other homes" }
    : undefined;

const otherHome: Rule = ({ otherHome }) =>
  otherHome === undefined
    ? undefined
    : { command: `hydra --home ${otherHome} status`, reason: "this directory holds another Hydra home" };

const noProfile: Rule = ({ configured, home, profiles }) =>
  configured === false || profiles?.length === 0
    ? { command: "hydra init <url>", reason: `no runner profile in ${home} yet` }
    : undefined;

const shortProfile: Rule = (home) => {
  if (home.runners === undefined) return undefined;
  const short = home.profiles
    ?.map((profile) => ({ ...profile, count: ownRunners(home, profile.name).length }))
    .find(({ count, numberOfMachines }) => count < numberOfMachines);
  if (!short) return undefined;
  return {
    command: `${startCommand(home, short.name)} --create`,
    reason: `profile ${short.name} has ${short.count} of ${short.numberOfMachines} runners`,
  };
};

const missingRunner: Rule = ({ runners }) => {
  const missing = runners?.find((runner) => runner.registered === false);
  if (!missing) return undefined;
  return {
    command: `hydra remove ${missing.profile} ${missing.id}`,
    reason: `${missing.id} is recorded but its directory holds no runner`,
  };
};

const neverStarted: Rule = (home) => {
  const idle = home.runners?.filter((runner) => runner.desired === undefined && runner.alive === false) ?? [];
  const [first] = idle;
  if (!first) return undefined;
  const count = idle.filter((runner) => runner.profile === first.profile).length;
  return {
    command: startCommand(home, first.profile),
    reason: `${count} runner(s) of ${first.profile} were never started`,
  };
};

const noSupervisor: Rule = ({ runners, serviceDefined, serviceSupported, supervisorSeen }) =>
  serviceSupported &&
  serviceDefined === false &&
  supervisorSeen === false &&
  runners?.some((runner) => runner.desired === "running")
    ? { command: "hydra service install --dry-run", reason: "nothing restarts runners after a reboot or crash" }
    : undefined;

const supervisorDown: Rule = ({ home, serviceDefined, supervisorAlive }) =>
  serviceDefined === true && supervisorAlive === false
    ? {
        command: "hydra service",
        reason: `the service is installed but no supervisor runs; see ${home}/supervisor/supervisor.log`,
      }
    : undefined;

const stoppedSink: Rule = ({ stoppedSinks }) => {
  const [sink] = stoppedSinks ?? [];
  return sink === undefined
    ? undefined
    : { command: `hydra alerts --test --sink ${sink}`, reason: `the ${sink} sink stopped and alerts are queued` };
};

const silentSupervisor: Rule = ({ serviceDefined, sinks, supervisorSeen }) =>
  (serviceDefined === true || supervisorSeen === true) && sinks?.length === 0
    ? { command: "hydra alerts discord --webhook-file <path>", reason: "nobody hears about restarts or crash loops" }
    : undefined;

const HEALTH_RULES: readonly Rule[] = [
  noProfile,
  shortProfile,
  missingRunner,
  neverStarted,
  noSupervisor,
  supervisorDown,
  stoppedSink,
  silentSupervisor,
];

export function homeSuggestions(home: HomeSnapshot): Suggestion[] {
  const rules = home.broken ? [broken, otherHome] : [otherHome, ...HEALTH_RULES];
  const fired = rules.flatMap((rule) => rule(home) ?? []);
  const fallback = !home.broken && fired.length === 0 && (home.runners?.length ?? 0) > 0;
  return fallback ? [{ command: "hydra status", reason: "see the fleet" }] : fired.slice(0, MAX_SUGGESTIONS);
}

function ownRunners(home: HomeSnapshot, profile: string): RunnerSnapshot[] {
  return home.runners?.filter((runner) => runner.profile === profile) ?? [];
}

function startCommand(home: HomeSnapshot, profile: string): string {
  return profile === home.defaultProfile ? "hydra start" : `hydra start ${profile}`;
}
