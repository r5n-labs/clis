import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { fail, number, object } from "banditypes";
import { DEFAULT_EXCLUDE, DEFAULT_INCLUDE } from "../composition/scan-profile";
import { CONFIG_VERSION, CONTEXT_MODES, DEFAULT_MODEL, GROUPS, MAX_QUESTIONS, MAX_REQUEST_BYTES } from "../constants";
import type { ContextMode, Question } from "../domain/question";
import { REVIEW_QUEUES, type ReviewQueue } from "../domain/review-queue";
import { withReviewQueues } from "../presets/review-queues";
import { upgradeBundledQuestion } from "../presets/upgrades";
import { resolveModel } from "../providers/models";
import type { ArgusConfig } from "./types";

const DEFAULT_KEEP_RUN_REPORTS = 20;
const MAX_KEEP_RUN_REPORTS = 1000;
const MIN_KEEP_RUN_REPORTS = 1;

export const SETTINGS = [
  "root",
  "model",
  "include",
  "exclude",
  "maxQuestions",
  "maxRequestBytes",
  "keepRunReports",
  "keepRequestPayloads",
] as const;
export type Setting = (typeof SETTINGS)[number];

export function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Exit(`${label} must be an object`);
  return value as Record<string, unknown>;
}

export function closed(value: unknown, label: string, keys: readonly string[]): Record<string, unknown> {
  const parsed = record(value, label);
  for (const key of Object.keys(parsed)) {
    if (!keys.includes(key)) throw new Exit(`Unknown ${label} field: ${key}`);
    if (parsed[key] === null) throw new Exit(`${label}.${key} cannot be null`);
  }
  return parsed;
}

export function textValue(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Exit("Expected a non-empty string");
  return value;
}

export function strings(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Exit("Expected an array of strings");
  return value.map(textValue);
}

export function positiveInteger(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
    throw new Exit("Expected a positive integer");
  return value;
}

function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Exit("Expected true or false");
  return value;
}

export function labelled<T>(label: string, parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (!(error instanceof Exit))
      throw new Exit(`${label}: Invalid value`, undefined, FAILURE_EXIT_CODE, { cause: error });
    throw new Exit(`${label}: ${error.message}`, error.hint, FAILURE_EXIT_CODE, { tag: error._tag });
  }
}

export function setting<T>(name: Setting, parse: () => T): T {
  return labelled(name, parse);
}

const runReportLimitSchema = number().map((value) =>
  Number.isSafeInteger(value) && value >= MIN_KEEP_RUN_REPORTS && value <= MAX_KEEP_RUN_REPORTS ? value : fail(),
);

export function runReportLimit(value: unknown): number {
  try {
    return runReportLimitSchema(value);
  } catch {
    throw new Exit(`keepRunReports must be an integer between ${MIN_KEEP_RUN_REPORTS} and ${MAX_KEEP_RUN_REPORTS}`);
  }
}

export function probability(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1)
    throw new Exit("Expected a probability between 0 and 1");
  return value;
}

export function parseQuestion(value: unknown): Question {
  const raw = closed(value, "question", [
    "id",
    "type",
    "instructions",
    "criteria",
    "context",
    "contextFiles",
    "include",
    "hasComments",
    "flag",
    "minConfidence",
    "minConcernProbability",
    "reviewQueues",
  ]);
  const question = object<Question>({
    id: (v) => labelled("id", () => textValue(v)),
    type: (v) => {
      if (v !== "choice") throw new Exit("Question type must be choice");
      return v;
    },
    instructions: (v) => labelled("instructions", () => textValue(v)),
    criteria: (v) =>
      labelled("criteria", () =>
        Object.fromEntries(
          Object.entries(record(v, "criteria")).map(([key, description]) => [textValue(key), textValue(description)]),
        ),
      ),
    context: (v) =>
      labelled("context", () => {
        const mode = v ?? "class";
        if (!CONTEXT_MODES.some((item) => item === mode)) throw new Exit(`Unknown context mode: ${String(mode)}`);
        return mode as ContextMode;
      }),
    contextFiles: (v) => labelled("contextFiles", () => strings(v ?? [])),
    include: (v) => labelled("include", () => strings(v ?? ["**"])),
    hasComments: (v) => labelled("hasComments", () => flag(v ?? false)),
    flag: (v) => labelled("flag", () => strings(v ?? [])),
    minConfidence: (v) => labelled("minConfidence", () => probability(v ?? 0)),
    minConcernProbability: (v) =>
      v === undefined ? undefined : labelled("minConcernProbability", () => probability(v)),
    reviewQueues: (v) =>
      v === undefined
        ? undefined
        : labelled("reviewQueues", () =>
            Object.fromEntries(
              Object.entries(record(v, "review queues")).map(([choice, queue]) => [choice, parseReviewQueue(queue)]),
            ),
          ),
  })(raw);
  if (question.minConcernProbability === undefined) delete question.minConcernProbability;
  if (question.reviewQueues === undefined) delete question.reviewQueues;
  for (const choice of Object.keys(question.reviewQueues ?? {}))
    if (!Object.hasOwn(question.criteria, choice))
      throw new Exit(`Unknown review queue choice ${choice} in ${question.id}`);
  const MIN_CHOICES = 2;
  if (Object.keys(question.criteria).length < MIN_CHOICES)
    throw new Exit(`Question ${question.id} needs at least two choices`);
  for (const choice of question.flag)
    if (!Object.hasOwn(question.criteria, choice)) throw new Exit(`Unknown flagged choice ${choice} in ${question.id}`);
  return question;
}

export function parseReviewQueue(value: unknown): ReviewQueue {
  const queue = REVIEW_QUEUES.find((entry) => entry === value);
  if (!queue) throw new Exit(`Unknown review queue: ${String(value)}`, `Choose ${REVIEW_QUEUES.join(", ")}`);
  return queue;
}

export function parseConfig(value: unknown): ArgusConfig {
  const raw = closed(value, "config", ["$schema", "version", ...SETTINGS, "questions"]);
  const questions = closed(raw.questions, "questions", GROUPS);
  if (raw.$schema !== undefined) textValue(raw.$schema);
  const config = object<ArgusConfig>({
    version: (v) => {
      if (v !== CONFIG_VERSION) throw new Exit(`Expected config version ${CONFIG_VERSION}`);
      return v;
    },
    root: (v) => setting("root", () => textValue(v)),
    model: (v) => setting("model", () => resolveModel(textValue(v ?? DEFAULT_MODEL)).id),
    include: (v) => setting("include", () => strings(v ?? DEFAULT_INCLUDE)),
    exclude: (v) => setting("exclude", () => strings(v ?? DEFAULT_EXCLUDE)),
    maxQuestions: (v) => setting("maxQuestions", () => positiveInteger(v ?? MAX_QUESTIONS)),
    maxRequestBytes: (v) => setting("maxRequestBytes", () => positiveInteger(v ?? MAX_REQUEST_BYTES)),
    keepRunReports: (v) => runReportLimit(v ?? DEFAULT_KEEP_RUN_REPORTS),
    keepRequestPayloads: (v) => setting("keepRequestPayloads", () => flag(v ?? false)),
    questions: () =>
      Object.fromEntries(
        GROUPS.map((group) => {
          const entries = questions[group] ?? [];
          if (!Array.isArray(entries)) throw new Exit(`questions.${group} must be an array`);
          const parsed = entries
            .map((entry, index) => labelled(`questions.${group}[${index}]`, () => parseQuestion(entry)))
            .map(upgradeBundledQuestion)
            .map(withReviewQueues);
          if (new Set(parsed.map((q) => q.id)).size !== parsed.length)
            throw new Exit(`Duplicate question ID in ${group}`);
          return [group, parsed];
        }),
      ) as ArgusConfig["questions"],
  })(raw);
  const model = resolveModel(config.model);
  for (const question of Object.values(config.questions).flat())
    if (Object.keys(question.criteria).length > model.maxChoices)
      throw new Exit(`Question ${question.id} exceeds ${model.id}'s limit of ${model.maxChoices} choices`);
  return config;
}
