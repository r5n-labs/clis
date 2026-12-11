import { existsSync } from "node:fs";
import { join } from "node:path";
import { MODEL_PLACEHOLDER } from "../../domain/agents-config";
import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { stableStringify } from "../../domain/json";
import { argusArgv, argusSteps, argusStepVariables, type ReviewArgus } from "../../domain/review-argus";
import type { AgentConfig, AriConfig } from "../../domain/types";
import { ARI_DIRECTORY, listProjectPacks } from "../store";

export type TrustedCommand = { source: string; command: string; model?: string; environment: string | null };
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
    ...(config.run.notify === undefined ? {} : { runNotify: config.run.notify }),
    ...(config.run.setup.length === 0 ? {} : { runSetup: config.run.setup }),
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
  const runSetup = config.run.setup.map((argv, index) => line(`run.setup[${index}]`, shellLine(argv)));
  const notify = config.run.notify;
  const runNotify =
    notify === undefined ? [] : [line("run.notify", shellLine(notify.command), namedEnvironment(notify.env))];
  const gates = packCommands.map(({ pack, run, stage }) =>
    line(`.ari/packs/${pack}: stage ${stage}, command gate`, run),
  );
  return [...agents, ...review, ...argus, ...setup, ...runSetup, ...runNotify, ...gates];
}

function describeAgent(name: string, agent: AgentConfig): TrustedCommand[] {
  const environment = environmentOf(agent);
  const described = (key: "command" | "reviewCommand", argv: readonly string[]): TrustedCommand => {
    const model = modelOf(agent, argv);
    const entry = line(`agents.${name}.${key}`, shellLine(argv), environment);
    return model === undefined ? entry : { ...entry, model };
  };
  const review = agent.reviewCommand === undefined ? [] : [described("reviewCommand", agent.reviewCommand)];
  return [described("command", agent.command), ...review];
}

function modelOf(agent: AgentConfig, argv: readonly string[]): string | undefined {
  const model = agent.model === undefined ? undefined : shellLine([agent.model]);
  if (argv.some((part) => part.includes(MODEL_PLACEHOLDER))) {
    return model === undefined
      ? `fills ${MODEL_PLACEHOLDER} when a model is named`
      : `fills ${MODEL_PLACEHOLDER} with ${model} by default`;
  }
  if (agent.modelFlag === undefined) return undefined;
  const flag = shellLine([agent.modelFlag]);
  return model === undefined
    ? `appends ${flag} ${MODEL_PLACEHOLDER} when a model is named`
    : `appends ${flag} ${model} by default`;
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
  return namedEnvironment(agent.env ?? []);
}

function namedEnvironment(names: readonly string[]): string {
  return names.length === 0 ? BASE_ONLY : `${BASE_ONLY} and ${names.join(", ")}`;
}

function line(source: string, command: string, environment: string | null = null): TrustedCommand {
  return { command, environment, source };
}

function shellLine(argv: readonly string[]): string {
  return argv.map((word) => (PLAIN_WORD.test(word) ? word : JSON.stringify(word))).join(" ");
}
