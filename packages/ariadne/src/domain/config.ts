import { checkAgentReferences, DEFAULT_ROUTING, readAgents, readRouting } from "./agents-config";
import { deepFreeze } from "./freeze";
import { readReviewArgus } from "./review-argus";
import type { AriConfig } from "./types";
import {
  readBoolean,
  readFileGlobList,
  readList,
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
  "agents",
  "routing",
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

type NumericKnowledgeKey = Exclude<keyof AriConfig["knowledge"], "sleepOnStop">;

export const DEFAULT_CONFIG: AriConfig = deepFreeze({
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
  const config: AriConfig = {
    agents: readOptional(raw.agents, DEFAULT_CONFIG.agents, readAgents),
    checkTimeoutSeconds: readOptional(raw.checkTimeoutSeconds, DEFAULT_CONFIG.checkTimeoutSeconds, (field) =>
      readPositiveNumber(field, "checkTimeoutSeconds"),
    ),
    context: readOptional(raw.context, DEFAULT_CONFIG.context, readContext),
    hooks: readOptional(raw.hooks, DEFAULT_CONFIG.hooks, readHooks),
    knowledge: readOptional(raw.knowledge, DEFAULT_CONFIG.knowledge, readKnowledge),
    pack: readOptional(raw.pack, DEFAULT_CONFIG.pack, (field) => readName(field, "pack")),
    regression: readOptional(raw.regression, DEFAULT_CONFIG.regression, readRegression),
    requireTask: readOptional(raw.requireTask, DEFAULT_CONFIG.requireTask, (field) =>
      readBoolean(field, "requireTask"),
    ),
    review: readOptional(raw.review, DEFAULT_CONFIG.review, readReview),
    routing: readOptional(raw.routing, DEFAULT_CONFIG.routing, readRouting),
    snapshots: readOptional(raw.snapshots, DEFAULT_CONFIG.snapshots, readSnapshotSettings),
    testGlobs: readOptional(raw.testGlobs, DEFAULT_CONFIG.testGlobs, (field) => readFileGlobList(field, "testGlobs")),
  };
  checkAgentReferences(config);
  return config;
}

function readContext(value: unknown): AriConfig["context"] {
  const raw = readObject(value, "context", ["budget", "journalTail", "briefBytes"]);
  const defaults = DEFAULT_CONFIG.context;
  return {
    briefBytes: readOptional(raw.briefBytes, defaults.briefBytes, (field) =>
      readPositiveInteger(field, "context.briefBytes"),
    ),
    budget: readOptional(raw.budget, defaults.budget, (field) => readPositiveInteger(field, "context.budget")),
    journalTail: readOptional(raw.journalTail, defaults.journalTail, (field) =>
      readNonNegativeInteger(field, "context.journalTail"),
    ),
  };
}

function readHooks(value: unknown): AriConfig["hooks"] {
  const raw = readObject(value, "hooks", ["brief"]);
  return { brief: readOptional(raw.brief, DEFAULT_CONFIG.hooks.brief, (field) => readBoolean(field, "hooks.brief")) };
}

function readKnowledge(value: unknown): AriConfig["knowledge"] {
  const raw = readObject(value, "knowledge", KNOWLEDGE_KEYS);
  const knowledge = {
    decayAfterTasks: readKnowledgeField(raw, "decayAfterTasks", readPositiveInteger),
    duplicateSimilarity: readKnowledgeField(raw, "duplicateSimilarity", readRatio),
    maxBytes: readKnowledgeField(raw, "maxBytes", readPositiveInteger),
    maxEntryBytes: readKnowledgeField(raw, "maxEntryBytes", readPositiveInteger),
    mergeSimilarity: readKnowledgeField(raw, "mergeSimilarity", readRatio),
    rehearsalTasks: readKnowledgeField(raw, "rehearsalTasks", readNonNegativeInteger),
    sleepOnStop: readOptional(raw.sleepOnStop, DEFAULT_CONFIG.knowledge.sleepOnStop, (field) =>
      readBoolean(field, "knowledge.sleepOnStop"),
    ),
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
  const defaults = DEFAULT_CONFIG.snapshots;
  return {
    auto: readOptional(raw.auto, defaults.auto, (field) => readBoolean(field, "snapshots.auto")),
    keep: readOptional(raw.keep, defaults.keep, (field) => readPositiveInteger(field, "snapshots.keep")),
  };
}

function readKnowledgeField(
  raw: UnknownRecord,
  key: NumericKnowledgeKey,
  read: (value: unknown, path: string) => number,
): number {
  return readOptional(raw[key], DEFAULT_CONFIG.knowledge[key], (field) => read(field, `knowledge.${key}`));
}

function readRegression(value: unknown): AriConfig["regression"] {
  const raw = readObject(value, "regression", ["setup"]);
  return {
    setup: readOptional(raw.setup, DEFAULT_CONFIG.regression.setup, (field) =>
      readList(field, "regression.setup", readNonEmptyString),
    ),
  };
}

function readReview(value: unknown): AriConfig["review"] {
  const raw = readObject(value, "review", ["command", "agent", "model", "argus"]);
  const command = readOptional(raw.command, DEFAULT_CONFIG.review.command, (field) =>
    readNullableString(field, "review.command"),
  );
  if (command !== null && command.trim().length === 0) {
    throw new ValidationError("review.command must be a command or null");
  }
  const agent = readOptional(raw.agent, null, (field) => (field === null ? null : readName(field, "review.agent")));
  const model = readOptional(raw.model, null, (field) =>
    field === null ? null : readNonEmptyString(field, "review.model"),
  );
  if (command !== null && agent !== null) {
    throw new ValidationError("review.command and review.agent are alternatives; set only one of them");
  }
  if (model !== null && agent === null) throw new ValidationError("review.model needs review.agent");
  const argus = raw.argus === undefined ? null : readReviewArgus(raw.argus);
  return {
    command,
    ...(agent === null ? {} : { agent }),
    ...(model === null ? {} : { model }),
    ...(argus === null ? {} : { argus }),
  };
}
