import {
  agentRoles,
  checkAgentReferences,
  DEFAULT_ROUTING,
  readAgents,
  readEnvNames,
  readRouting,
} from "./agents-config";
import { deepFreeze } from "./freeze";
import { readModelName } from "./model-name";
import { readReviewArgus } from "./review-argus";
import { type AriConfig, type RunNotify, type RunSettings, SIGNING_POLICIES } from "./types";
import { USAGE_PARSERS, type UsageParserName } from "./usage-parsers";
import {
  childPath,
  readBoolean,
  readEnum,
  readFileGlobList,
  readList,
  readMap,
  readName,
  readNonEmptyString,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readOptional,
  readPositiveInteger,
  readPositiveNumber,
  readRatio,
  readString,
  requireRecord,
  type UnknownRecord,
  ValidationError,
  withValidation,
} from "./validate";

const DEFAULT_PACK = "basic";
const DEFAULT_CHECK_TIMEOUT_SECONDS = 300;
const DEFAULT_CONTEXT_BUDGET_TOKENS = 6000;
const DEFAULT_JOURNAL_TAIL = 20;
const DEFAULT_BRIEF_BYTES = 2000;
const DEFAULT_HOOKS_BRIEF = true;
const DEFAULT_MAX_ENTRY_BYTES = 1200;
const DEFAULT_MAX_KNOWLEDGE_BYTES = 60_000;
const DEFAULT_DECAY_AFTER_TASKS = 25;
const DEFAULT_DUPLICATE_SIMILARITY = 0.95;
const DEFAULT_MERGE_SIMILARITY = 0.75;
const DEFAULT_REHEARSAL_TASKS = 10;
const DEFAULT_SLEEP_ON_STOP = false;
const DEFAULT_SNAPSHOTS_AUTO = true;
const DEFAULT_SNAPSHOTS_KEEP = 25;
const DEFAULT_TURN_TIMEOUT_SECONDS = 3600;
const DEFAULT_RUN_RETRIES = 2;
const DEFAULT_RETRY_DELAY_SECONDS = 60;
const MAX_RUN_RETRIES = 10;
const DEFAULT_RUN_WORKERS = 1;
const DEFAULT_NOTIFY_TIMEOUT_SECONDS = 10;
const MAX_NOTIFY_TIMEOUT_SECONDS = 60;
export const MAX_RUN_WORKERS = 8;
export const MIN_WATCH_INTERVAL_SECONDS = 5;
export const MAX_WATCH_INTERVAL_SECONDS = 3600;
const DEFAULT_WATCH_INTERVAL_SECONDS = 60;
export const DEFAULT_RUN_BRANCH = "ari/integration";
export const DEFAULT_RUN_WORKTREES = ".ari-worktrees";
export const TASK_BRANCH_PREFIX = "ari/task/";
const DEFAULT_TEST_GLOBS = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/*_test.*",
  "**/*-test.{js,cjs,mjs,ts,cts,mts}",
  "**/test-*.{js,cjs,mjs,ts,cts,mts}",
  "**/test.{js,cjs,mjs,ts,cts,mts}",
  "**/test_*.py",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
];

const LOCK_SUFFIX = ".lock";
const INVALID_BRANCH_TEXT = /\.\.|@\{|[ ~^:?*[\\]/;
const LAST_CONTROL_CODE = 0x1f;
const DELETE_CODE = 0x7f;

const CONFIG_HINT = "Fix the reported value in .ari/config.json";
const ROOT_KEYS = [
  "$schema",
  "pack",
  "requireTask",
  "checkTimeoutSeconds",
  "testGlobs",
  "regression",
  "review",
  "context",
  "knowledge",
  "snapshots",
  "hooks",
  "run",
  "agents",
  "routing",
  "decisions",
];
const DECISIONS_KEYS = ["signing"];
const RUN_KEYS = [
  "turnTimeoutSeconds",
  "retries",
  "retryDelaySeconds",
  "branch",
  "worktrees",
  "copy",
  "setup",
  "usage",
  "workers",
  "watchIntervalSeconds",
  "notify",
];
const NOTIFY_KEYS = ["command", "env", "timeoutSeconds"];
const RESERVED_NOTIFY_VARIABLES = [
  "ARI_RUN",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_PREFIX",
  "GIT_WORK_TREE",
];
const KNOWLEDGE_KEYS = [
  "maxEntryBytes",
  "maxBytes",
  "decayAfterTasks",
  "duplicateSimilarity",
  "mergeSimilarity",
  "rehearsalTasks",
  "sleepOnStop",
];

export type DefaultConfig = Omit<AriConfig, "run">;
export type VerifyPolicy = Pick<AriConfig, "requireTask" | "decisions">;

export const RUN_DEFAULTS: RunSettings = deepFreeze({
  branch: DEFAULT_RUN_BRANCH,
  copy: [],
  retries: DEFAULT_RUN_RETRIES,
  retryDelaySeconds: DEFAULT_RETRY_DELAY_SECONDS,
  setup: [],
  turnTimeoutSeconds: DEFAULT_TURN_TIMEOUT_SECONDS,
  usage: {},
  watchIntervalSeconds: DEFAULT_WATCH_INTERVAL_SECONDS,
  workers: DEFAULT_RUN_WORKERS,
  worktrees: DEFAULT_RUN_WORKTREES,
});

export const DEFAULT_CONFIG: DefaultConfig = deepFreeze({
  agents: {},
  checkTimeoutSeconds: DEFAULT_CHECK_TIMEOUT_SECONDS,
  context: {
    briefBytes: DEFAULT_BRIEF_BYTES,
    budget: DEFAULT_CONTEXT_BUDGET_TOKENS,
    journalTail: DEFAULT_JOURNAL_TAIL,
  },
  hooks: { brief: DEFAULT_HOOKS_BRIEF },
  knowledge: {
    decayAfterTasks: DEFAULT_DECAY_AFTER_TASKS,
    duplicateSimilarity: DEFAULT_DUPLICATE_SIMILARITY,
    maxBytes: DEFAULT_MAX_KNOWLEDGE_BYTES,
    maxEntryBytes: DEFAULT_MAX_ENTRY_BYTES,
    mergeSimilarity: DEFAULT_MERGE_SIMILARITY,
    rehearsalTasks: DEFAULT_REHEARSAL_TASKS,
    sleepOnStop: DEFAULT_SLEEP_ON_STOP,
  },
  pack: DEFAULT_PACK,
  regression: { setup: [] },
  requireTask: false,
  review: { command: null },
  routing: DEFAULT_ROUTING,
  snapshots: { auto: DEFAULT_SNAPSHOTS_AUTO, keep: DEFAULT_SNAPSHOTS_KEEP },
  testGlobs: DEFAULT_TEST_GLOBS,
});

export function parseConfig(value: unknown): AriConfig {
  return structuredClone(withValidation("config", CONFIG_HINT, () => readConfig(value)));
}

export function parseVerifyPolicy(value: unknown): VerifyPolicy {
  return withValidation("config", CONFIG_HINT, () => {
    const raw = requireRecord(value, "config");
    return {
      requireTask: readOptional(raw.requireTask, DEFAULT_CONFIG.requireTask, (field) =>
        readBoolean(field, "requireTask"),
      ),
      ...(raw.decisions === undefined ? {} : { decisions: readDecisions(raw.decisions) }),
    };
  });
}

export function configProblem(value: unknown): string | null {
  try {
    readConfig(value);
    return null;
  } catch (error) {
    if (error instanceof ValidationError) return error.message;
    throw error;
  }
}

function readConfig(value: unknown): AriConfig {
  const raw = readObject(value, "config", ROOT_KEYS);
  if (raw.$schema !== undefined) readString(raw.$schema, "$schema");
  const field = fieldsOf(raw, "", DEFAULT_CONFIG);
  const config: AriConfig = {
    agents: field("agents", readAgents),
    checkTimeoutSeconds: field("checkTimeoutSeconds", readPositiveNumber),
    context: field("context", readContext),
    hooks: field("hooks", readHooks),
    knowledge: field("knowledge", readKnowledge),
    pack: field("pack", readName),
    regression: field("regression", readRegression),
    requireTask: field("requireTask", readBoolean),
    review: field("review", readReview),
    routing: field("routing", readRouting),
    run: readOptional(raw.run, structuredClone(RUN_DEFAULTS) as RunSettings, readRun),
    snapshots: field("snapshots", readSnapshotSettings),
    testGlobs: field("testGlobs", readFileGlobList),
    ...(raw.decisions === undefined ? {} : { decisions: readDecisions(raw.decisions) }),
  };
  checkAgentReferences(config);
  checkUsageAgents(config);
  return config;
}

function fieldsOf<S extends object>(raw: UnknownRecord, section: string, defaults: S) {
  return <K extends keyof S & string>(key: K, read: (value: unknown, path: string) => S[K]): S[K] =>
    readOptional(raw[key], defaults[key], (value) => read(value, childPath(section, key)));
}

function readContext(value: unknown): AriConfig["context"] {
  const raw = readObject(value, "context", ["budget", "journalTail", "briefBytes"]);
  const field = fieldsOf(raw, "context", DEFAULT_CONFIG.context);
  return {
    briefBytes: field("briefBytes", readPositiveInteger),
    budget: field("budget", readPositiveInteger),
    journalTail: field("journalTail", readNonNegativeInteger),
  };
}

function readHooks(value: unknown): AriConfig["hooks"] {
  const raw = readObject(value, "hooks", ["brief"]);
  return { brief: fieldsOf(raw, "hooks", DEFAULT_CONFIG.hooks)("brief", readBoolean) };
}

function readKnowledge(value: unknown): AriConfig["knowledge"] {
  const raw = readObject(value, "knowledge", KNOWLEDGE_KEYS);
  const field = fieldsOf(raw, "knowledge", DEFAULT_CONFIG.knowledge);
  const knowledge = {
    decayAfterTasks: field("decayAfterTasks", readPositiveInteger),
    duplicateSimilarity: field("duplicateSimilarity", readRatio),
    maxBytes: field("maxBytes", readPositiveInteger),
    maxEntryBytes: field("maxEntryBytes", readPositiveInteger),
    mergeSimilarity: field("mergeSimilarity", readRatio),
    rehearsalTasks: field("rehearsalTasks", readNonNegativeInteger),
    sleepOnStop: field("sleepOnStop", readBoolean),
  };
  if (knowledge.mergeSimilarity > knowledge.duplicateSimilarity) {
    throw new ValidationError("knowledge.mergeSimilarity must not exceed knowledge.duplicateSimilarity");
  }
  if (knowledge.maxEntryBytes > knowledge.maxBytes) {
    throw new ValidationError("knowledge.maxEntryBytes must not exceed knowledge.maxBytes");
  }
  return knowledge;
}

function readSnapshotSettings(value: unknown): AriConfig["snapshots"] {
  const raw = readObject(value, "snapshots", ["auto", "keep"]);
  const field = fieldsOf(raw, "snapshots", DEFAULT_CONFIG.snapshots);
  return { auto: field("auto", readBoolean), keep: field("keep", readPositiveInteger) };
}

function readRun(value: unknown): RunSettings {
  const raw = readObject(value, "run", RUN_KEYS);
  const field = fieldsOf(raw, "run", RUN_DEFAULTS);
  const retries = field("retries", readNonNegativeInteger);
  if (retries > MAX_RUN_RETRIES) throw new ValidationError(`run.retries must be at most ${MAX_RUN_RETRIES}`);
  return {
    branch: field("branch", readBranchName),
    copy: field("copy", readFileGlobList),
    retries,
    retryDelaySeconds: field("retryDelaySeconds", readNonNegativeInteger),
    setup: field("setup", (value, path) => readList(value, path, readArgv)),
    turnTimeoutSeconds: field("turnTimeoutSeconds", readPositiveInteger),
    usage: field("usage", readUsage),
    watchIntervalSeconds: field("watchIntervalSeconds", readWatchInterval),
    workers: field("workers", readWorkers),
    worktrees: field("worktrees", readNonEmptyString),
    ...(raw.notify === undefined ? {} : { notify: readNotify(raw.notify) }),
  };
}

export function watchIntervalInRange(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= MIN_WATCH_INTERVAL_SECONDS && seconds <= MAX_WATCH_INTERVAL_SECONDS;
}

function readWatchInterval(value: unknown, path: string): number {
  const seconds = readPositiveInteger(value, path);
  if (!watchIntervalInRange(seconds)) {
    throw new ValidationError(
      `${path} must be from ${MIN_WATCH_INTERVAL_SECONDS} to ${MAX_WATCH_INTERVAL_SECONDS} seconds`,
    );
  }
  return seconds;
}

function readNotify(value: unknown): RunNotify {
  const path = "run.notify";
  const raw = readObject(value, path, NOTIFY_KEYS);
  const command = readArgv(raw.command, childPath(path, "command"));
  const env = readOptional(raw.env, [], (field) => readEnvNames(field, childPath(path, "env")));
  const reserved = env.find((name) => RESERVED_NOTIFY_VARIABLES.includes(name));
  if (reserved !== undefined) {
    throw new ValidationError(
      `${childPath(path, "env")} must not name ${reserved}, which ari clears for every command`,
    );
  }
  const timeoutSeconds = readOptional(raw.timeoutSeconds, DEFAULT_NOTIFY_TIMEOUT_SECONDS, (field) =>
    readPositiveInteger(field, childPath(path, "timeoutSeconds")),
  );
  if (timeoutSeconds > MAX_NOTIFY_TIMEOUT_SECONDS) {
    throw new ValidationError(`${childPath(path, "timeoutSeconds")} must be at most ${MAX_NOTIFY_TIMEOUT_SECONDS}`);
  }
  return { command, env, timeoutSeconds };
}

function readWorkers(value: unknown, path: string): number {
  const workers = readPositiveInteger(value, path);
  if (workers > MAX_RUN_WORKERS) throw new ValidationError(`${path} must be at most ${MAX_RUN_WORKERS}`);
  return workers;
}

function readUsage(value: unknown, path: string): Record<string, UsageParserName> {
  return Object.fromEntries(
    readMap(value, path, (item, itemPath) => readEnum(USAGE_PARSERS, item, itemPath)),
  ) as Record<string, UsageParserName>;
}

function checkUsageAgents(config: AriConfig): void {
  for (const name of Object.keys(config.run.usage)) {
    const path = childPath("run.usage", name);
    const agent = config.agents[name];
    if (agent === undefined) throw new ValidationError(`${path} names no agent in agents`);
    if (!agentRoles(agent).includes("task")) {
      throw new ValidationError(`${path} names an agent that is not a task agent; usage is read from task turns only`);
    }
  }
}

function readArgv(value: unknown, path: string): string[] {
  const argv = readList(value, path, readNonEmptyString);
  if (argv.length === 0) throw new ValidationError(`${path} must name a program and its arguments`);
  return argv;
}

function readBranchName(value: unknown, path: string): string {
  const name = readNonEmptyString(value, path);
  const problem = branchNameProblem(name);
  if (problem !== null) throw new ValidationError(`${path} ${JSON.stringify(name)} ${problem}`);
  return name;
}

export function branchNameProblem(name: string): string | null {
  const taskBranch = TASK_BRANCH_PREFIX.slice(0, -1);
  if (name === taskBranch || name.startsWith(TASK_BRANCH_PREFIX)) {
    return `must not be ${taskBranch} or lie under ${TASK_BRANCH_PREFIX}, where ari keeps its task branches`;
  }
  const components = name.split("/");
  const invalid =
    INVALID_BRANCH_TEXT.test(name) ||
    [...name].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code <= LAST_CONTROL_CODE || code === DELETE_CODE;
    }) ||
    name === "@" ||
    name.startsWith("-") ||
    name.endsWith(".") ||
    components.some(
      (component) => component.length === 0 || component.startsWith(".") || component.endsWith(LOCK_SUFFIX),
    );
  return invalid ? "is not a valid branch name ('git check-ref-format --branch' refuses it)" : null;
}

function readDecisions(value: unknown): NonNullable<AriConfig["decisions"]> {
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value);
  const keys = isObject ? Object.keys(value) : [];
  if (!isObject || keys.some((key) => !DECISIONS_KEYS.includes(key))) {
    throw new ValidationError(
      `decisions must be an object that holds only decisions.signing, one of ${SIGNING_POLICIES.join(", ")}`,
    );
  }
  return { signing: readEnum(SIGNING_POLICIES, (value as UnknownRecord).signing, "decisions.signing") };
}

function readRegression(value: unknown): AriConfig["regression"] {
  const raw = readObject(value, "regression", ["setup"]);
  return {
    setup: fieldsOf(
      raw,
      "regression",
      DEFAULT_CONFIG.regression,
    )("setup", (value, path) => readList(value, path, readNonEmptyString)),
  };
}

function readReview(value: unknown): AriConfig["review"] {
  const raw = readObject(value, "review", ["command", "agent", "model", "argus", "timeoutSeconds"]);
  const command = fieldsOf(raw, "review", DEFAULT_CONFIG.review)("command", readNullableString);
  if (command !== null && command.trim().length === 0) {
    throw new ValidationError("review.command must be a command or null");
  }
  const agent = readOptional(raw.agent, null, (field) => (field === null ? null : readName(field, "review.agent")));
  const model = readOptional(raw.model, null, (field) =>
    field === null ? null : readModelName(field, "review.model"),
  );
  if (command !== null && agent !== null) {
    throw new ValidationError("review.command and review.agent are alternatives; set only one of them");
  }
  if (model !== null && agent === null) throw new ValidationError("review.model needs review.agent");
  const argus = raw.argus === undefined ? null : readReviewArgus(raw.argus);
  const timeoutSeconds =
    raw.timeoutSeconds === undefined ? null : readPositiveNumber(raw.timeoutSeconds, "review.timeoutSeconds");
  return {
    command,
    ...(agent === null ? {} : { agent }),
    ...(model === null ? {} : { model }),
    ...(argus === null ? {} : { argus }),
    ...(timeoutSeconds === null ? {} : { timeoutSeconds }),
  };
}
