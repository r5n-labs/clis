import { existsSync } from "node:fs";
import { join } from "node:path";
import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { stableStringify } from "../../domain/json";
import { argusArgv, argusSteps, argusStepVariables, type ReviewArgus } from "../../domain/review-argus";
import type { AgentConfig, AriConfig } from "../../domain/types";
import { ARI_DIRECTORY, listProjectPacks } from "../store";

export type TrustedCommand = { source: string; command: string; environment: string | null };
export type TrustSubject = { sha256: string; commands: TrustedCommand[] };

type PackCommand = { pack: string; stage: string; run: string };

const FORMAT_VERSION = 1;
const PLAIN_WORD = /^[\w@%+=:,./{}-]+$/;
const BASE_ONLY = "the base set of variables only";
const EVERYTHING = "the whole environment, with every token in it";
const ARGUS_BASE_PLACEHOLDER = "{base}";
const ARGUS_ONLY_PLACEHOLDER = "{changed-files}";
const ARGUS_FILE_PLACEHOLDER = "{verdicts-file}";
const ARGUS_SENDS_SOURCE = "argus sends the source of the changed files to the model endpoint";

export function trustSubject(root: string, config: AriConfig): TrustSubject {
  const packCommands = projectPackCommands(root);
  const document = {
    agents: config.agents,
    packCommands,
    regressionSetup: config.regression.setup,
    reviewCommand: config.review.command,
    ...(config.review.argus === undefined ? {} : { reviewArgus: config.review.argus }),
    version: FORMAT_VERSION,
  };
  return { commands: describeCommands(config, packCommands), sha256: sha256Hex(stableStringify(document)) };
}

function projectPackCommands(root: string): PackCommand[] {
  if (!existsSync(join(root, ARI_DIRECTORY))) return [];
  return listProjectPacks(root)
    .sort((left, right) => compareStrings(left.name, right.name))
    .flatMap((pack) =>
      pack.stages.flatMap((stage) =>
        stage.gates.flatMap((gate) =>
          gate.kind === "command" ? [{ pack: pack.name, run: gate.run, stage: stage.name }] : [],
        ),
      ),
    );
}

function describeCommands(config: AriConfig, packCommands: readonly PackCommand[]): TrustedCommand[] {
  const agents = Object.entries(config.agents).flatMap(([name, agent]) => describeAgent(name, agent));
  const review = config.review.command === null ? [] : [line("review.command", config.review.command)];
  const argus = describeArgus(config.review.argus);
  const setup = config.regression.setup.map((command, index) => line(`regression.setup[${index}]`, command));
  const gates = packCommands.map(({ pack, run, stage }) =>
    line(`.ari/packs/${pack}: stage ${stage}, command gate`, run),
  );
  return [...agents, ...review, ...argus, ...setup, ...gates];
}

function describeAgent(name: string, agent: AgentConfig): TrustedCommand[] {
  const environment = environmentOf(agent);
  const review =
    agent.reviewCommand === undefined
      ? []
      : [line(`agents.${name}.reviewCommand`, shellLine(agent.reviewCommand), environment)];
  return [line(`agents.${name}.command`, shellLine(agent.command), environment), ...review];
}

function describeArgus(argus: ReviewArgus | undefined): TrustedCommand[] {
  if (argus === undefined) return [];
  const invocation = {
    base: ARGUS_BASE_PLACEHOLDER,
    configPath: argus.config,
    file: ARGUS_FILE_PLACEHOLDER,
    only: ARGUS_ONLY_PLACEHOLDER,
  };
  return argusSteps(argus).map((step) => {
    const variables = `${BASE_ONLY} and ${argusStepVariables(step).join(", ")}, when set`;
    const environment = step === "run" ? `${variables}; ${ARGUS_SENDS_SOURCE}` : variables;
    return line("review.argus.command", shellLine(argusArgv(argus, step, invocation)), environment);
  });
}

function environmentOf(agent: AgentConfig): string {
  if (agent.inheritEnv === true) return EVERYTHING;
  return agent.env === undefined || agent.env.length === 0 ? BASE_ONLY : `${BASE_ONLY} and ${agent.env.join(", ")}`;
}

function line(source: string, command: string, environment: string | null = null): TrustedCommand {
  return { command, environment, source };
}

function shellLine(argv: readonly string[]): string {
  return argv.map((word) => (PLAIN_WORD.test(word) ? word : JSON.stringify(word))).join(" ");
}
