import {
  readBoolean,
  readEnum,
  readList,
  readNonEmptyString,
  readObject,
  readOptional,
  readPositiveInteger,
  readPositiveNumber,
  readRequired,
  ValidationError,
} from "./validate";

const ARGUS_MODES = ["cached", "run"] as const;

export type ArgusMode = (typeof ARGUS_MODES)[number];
export type ReviewArgus = {
  config: string;
  command: string[];
  mode: ArgusMode;
  limit: number;
  maxBytes: number;
  timeoutSeconds?: number;
  verdicts?: true;
};
export type ArgusStep = "check" | "run" | "snapshot" | "import";
export type ArgusInvocation = { configPath: string; base: string; only: string | null; file?: string };

const ARGUS_URL_VARIABLES: readonly string[] = ["TYPESAFE_API_URL", "CLEF_API_URL", "CLEF_FLASH_API_URL"];
const ARGUS_CREDENTIAL_VARIABLES: readonly string[] = [
  "TYPESAFE_API_KEY",
  "CLEF_API_KEY",
  "CLEF_FLASH_API_KEY",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_AUTH_TOKEN",
];
const DEFAULT_ARGUS_COMMAND: readonly string[] = ["argus"];
const DEFAULT_ARGUS_MODE: ArgusMode = "cached";
const DEFAULT_ARGUS_LIMIT = 25;
const DEFAULT_ARGUS_BYTES = 6000;
const MAX_ARGUS_LIMIT = 1000;
const MAX_ARGUS_BYTES = 20_000;

const ARGUS_KEYS = ["config", "command", "mode", "limit", "maxBytes", "timeoutSeconds", "verdicts"];

export function readReviewArgus(value: unknown): ReviewArgus {
  const raw = readObject(value, "review.argus", ARGUS_KEYS);
  const timeoutSeconds = readOptional(raw.timeoutSeconds, null, (field) =>
    readPositiveNumber(field, "review.argus.timeoutSeconds"),
  );
  const verdicts = readOptional(raw.verdicts, false, (field) => readBoolean(field, "review.argus.verdicts"));
  return {
    command: readOptional(raw.command, [...DEFAULT_ARGUS_COMMAND], readCommand),
    config: readRequired(raw.config, "review.argus.config", readNonEmptyString),
    limit: readOptional(raw.limit, DEFAULT_ARGUS_LIMIT, (field) => readBounded(field, "limit", MAX_ARGUS_LIMIT)),
    maxBytes: readOptional(raw.maxBytes, DEFAULT_ARGUS_BYTES, (field) =>
      readBounded(field, "maxBytes", MAX_ARGUS_BYTES),
    ),
    mode: readOptional(raw.mode, DEFAULT_ARGUS_MODE, (field) => readEnum(ARGUS_MODES, field, "review.argus.mode")),
    ...(timeoutSeconds === null ? {} : { timeoutSeconds }),
    ...(verdicts ? { verdicts } : {}),
  };
}

function argusVariables(mode: ArgusMode): string[] {
  return mode === "run" ? [...ARGUS_URL_VARIABLES, ...ARGUS_CREDENTIAL_VARIABLES] : [...ARGUS_URL_VARIABLES];
}

export function argusSteps(argus: ReviewArgus): ArgusStep[] {
  const running = argus.mode === "run";
  if (argus.verdicts !== true) return [running ? "run" : "check"];
  return running ? ["run", "snapshot", "import"] : ["snapshot", "import"];
}

export function argusStepVariables(step: ArgusStep): string[] {
  return argusVariables(step === "run" ? "run" : "cached");
}

export function argusArgv(argus: ReviewArgus, step: ArgusStep, invocation: ArgusInvocation): string[] {
  const { base, configPath, file, only } = invocation;
  const scope = ["--config", configPath, "--base", base];
  const filter = only === null ? [] : ["--only", only];
  const head = argus.command;
  switch (step) {
    case "check":
      return [...head, "run", "--dry-run", ...scope, "--json"];
    case "run":
      return [...head, "run", ...scope, "--limit", String(argus.limit), ...filter, "--json"];
    case "snapshot":
      return [...head, "report", "create", ...scope, ...filter, "--json"];
    case "import":
      return [...head, "report", "verify", file ?? "", ...scope, "--json"];
  }
}

function readCommand(value: unknown): string[] {
  const command = readList(value, "review.argus.command", readNonEmptyString);
  if (command.length === 0) throw new ValidationError("review.argus.command must list at least the program to start");
  return command;
}

function readBounded(value: unknown, key: string, maximum: number): number {
  const path = `review.argus.${key}`;
  const parsed = readPositiveInteger(value, path);
  if (parsed > maximum) throw new ValidationError(`${path} must be at most ${maximum}`);
  return parsed;
}
