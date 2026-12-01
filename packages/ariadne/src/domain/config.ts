import { deepFreeze } from "./freeze";
import type { AgentConfig, AriConfig } from "./types";
import {
  childPath,
  readBoolean,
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
  type UnknownRecord,
  ValidationError,
  withValidation,
} from "./validate";

const DEFAULT_PACK = "basic";
const DEFAULT_CHECK_TIMEOUT_SECONDS = 300;
const DEFAULT_CONTEXT_BUDGET_TOKENS = 6000;
const DEFAULT_JOURNAL_TAIL = 20;
const DEFAULT_MAX_ENTRY_BYTES = 1200;
const DEFAULT_MAX_KNOWLEDGE_BYTES = 60_000;
const DEFAULT_DECAY_AFTER_TASKS = 25;
const DEFAULT_DUPLICATE_SIMILARITY = 0.95;
const DEFAULT_MERGE_SIMILARITY = 0.75;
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
  "agents",
];
const KNOWLEDGE_KEYS = ["maxEntryBytes", "maxBytes", "decayAfterTasks", "duplicateSimilarity", "mergeSimilarity"];

export const DEFAULT_CONFIG: AriConfig = deepFreeze({
  agents: {},
  checkTimeoutSeconds: DEFAULT_CHECK_TIMEOUT_SECONDS,
  context: { budget: DEFAULT_CONTEXT_BUDGET_TOKENS, journalTail: DEFAULT_JOURNAL_TAIL },
  knowledge: {
    decayAfterTasks: DEFAULT_DECAY_AFTER_TASKS,
    duplicateSimilarity: DEFAULT_DUPLICATE_SIMILARITY,
    maxBytes: DEFAULT_MAX_KNOWLEDGE_BYTES,
    maxEntryBytes: DEFAULT_MAX_ENTRY_BYTES,
    mergeSimilarity: DEFAULT_MERGE_SIMILARITY,
  },
  pack: DEFAULT_PACK,
  regression: { setup: [] },
  requireTask: false,
  review: { command: null },
  testGlobs: DEFAULT_TEST_GLOBS,
});

export function parseConfig(value: unknown): AriConfig {
  return structuredClone(withValidation("config", CONFIG_HINT, () => readConfig(value)));
}

function readConfig(value: unknown): AriConfig {
  const raw = readObject(value, "config", ROOT_KEYS);
  if (raw.$schema !== undefined) readString(raw.$schema, "$schema");
  return {
    agents: readOptional(raw.agents, DEFAULT_CONFIG.agents, readAgents),
    checkTimeoutSeconds: readOptional(raw.checkTimeoutSeconds, DEFAULT_CONFIG.checkTimeoutSeconds, (field) =>
      readPositiveNumber(field, "checkTimeoutSeconds"),
    ),
    context: readOptional(raw.context, DEFAULT_CONFIG.context, readContext),
    knowledge: readOptional(raw.knowledge, DEFAULT_CONFIG.knowledge, readKnowledge),
    pack: readOptional(raw.pack, DEFAULT_CONFIG.pack, (field) => readName(field, "pack")),
    regression: readOptional(raw.regression, DEFAULT_CONFIG.regression, readRegression),
    requireTask: readOptional(raw.requireTask, DEFAULT_CONFIG.requireTask, (field) =>
      readBoolean(field, "requireTask"),
    ),
    review: readOptional(raw.review, DEFAULT_CONFIG.review, readReview),
    testGlobs: readOptional(raw.testGlobs, DEFAULT_CONFIG.testGlobs, (field) => readFileGlobList(field, "testGlobs")),
  };
}

function readContext(value: unknown): AriConfig["context"] {
  const raw = readObject(value, "context", ["budget", "journalTail"]);
  const defaults = DEFAULT_CONFIG.context;
  return {
    budget: readOptional(raw.budget, defaults.budget, (field) => readPositiveInteger(field, "context.budget")),
    journalTail: readOptional(raw.journalTail, defaults.journalTail, (field) =>
      readNonNegativeInteger(field, "context.journalTail"),
    ),
  };
}

function readKnowledge(value: unknown): AriConfig["knowledge"] {
  const raw = readObject(value, "knowledge", KNOWLEDGE_KEYS);
  const knowledge = {
    decayAfterTasks: readKnowledgeField(raw, "decayAfterTasks", readPositiveInteger),
    duplicateSimilarity: readKnowledgeField(raw, "duplicateSimilarity", readRatio),
    maxBytes: readKnowledgeField(raw, "maxBytes", readPositiveInteger),
    maxEntryBytes: readKnowledgeField(raw, "maxEntryBytes", readPositiveInteger),
    mergeSimilarity: readKnowledgeField(raw, "mergeSimilarity", readRatio),
  };
  if (knowledge.mergeSimilarity > knowledge.duplicateSimilarity) {
    throw new ValidationError("knowledge.mergeSimilarity must not exceed knowledge.duplicateSimilarity");
  }
  if (knowledge.maxEntryBytes > knowledge.maxBytes) {
    throw new ValidationError("knowledge.maxEntryBytes must not exceed knowledge.maxBytes");
  }
  return knowledge;
}

function readKnowledgeField(
  raw: UnknownRecord,
  key: keyof AriConfig["knowledge"],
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
  const raw = readObject(value, "review", ["command"]);
  const command = readOptional(raw.command, DEFAULT_CONFIG.review.command, (field) =>
    readNullableString(field, "review.command"),
  );
  if (command !== null && command.trim().length === 0) {
    throw new ValidationError("review.command must be a command or null");
  }
  return { command };
}

function readAgents(value: unknown): Record<string, AgentConfig> {
  const entries = readMap(value, "agents", readAgent);
  for (const [name] of entries) readName(name, "agent name");
  return Object.fromEntries(entries);
}

function readAgent(value: unknown, path: string): AgentConfig {
  const raw = readObject(value, path, ["command"]);
  const command = readList(raw.command, childPath(path, "command"), readNonEmptyString);
  if (command.length === 0) throw new ValidationError(`${childPath(path, "command")} must not be empty`);
  return { command };
}
