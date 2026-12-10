import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Exit, FAILURE_EXIT_CODE, writeFileAtomically } from "@r5n/cli-core";
import { JSON_INDENT } from "../constants";
import type { Question, TargetGroup } from "../domain/question";
import { presetQuestions } from "../presets";
import { loadConfigDocument } from "./loader";
import type { ArgusConfig } from "./types";
import { labelled, parseConfig, parseQuestion, record, type Setting } from "./validation";

const CHANGE_HINT = "Check the field types named below";
const ROOT_HINT = "Use a root relative to the configuration file";

export class ConfigEditor {
  readonly path: string;
  private source: string;
  private document: Record<string, unknown>;

  constructor(configPath?: string) {
    const { path, source, document } = loadConfigDocument(configPath);
    this.path = path;
    this.source = source;
    this.document = document;
  }

  get config(): ArgusConfig {
    return parseConfig(structuredClone(this.document));
  }

  question(group: TargetGroup, id: string): Question {
    const question = this.config.questions[group].find((entry) => entry.id === id);
    if (!question) throw new Exit(`No question '${id}' in ${group}`);
    return question;
  }

  addPresets(names: string[]): boolean {
    const questions = this.config.questions;
    let changed = false;
    for (const { group, question } of presetQuestions(names)) {
      const existing = questions[group].find((entry) => entry.id === question.id);
      if (existing && !isDeepStrictEqual(existing, question))
        throw new Exit(
          `Preset conflicts with customised question '${question.id}' in ${group}`,
          "Edit or remove that question explicitly before adding this preset",
        );
      if (existing) continue;
      questions[group].push(question);
      changed = true;
    }
    if (changed) this.save({ ...this.document, questions });
    return changed;
  }

  addQuestion(group: TargetGroup, value: unknown, source?: string): void {
    const question = fromSource(source, () => parseQuestion(value));
    const questions = this.config.questions;
    if (questions[group].some((entry) => entry.id === question.id))
      throw new Exit(
        `Question '${question.id}' already exists in ${group}`,
        "Use 'argus config question <group> <id> --file <patch.json>' to change it",
      );
    questions[group].push(question);
    this.save({ ...this.document, questions });
  }

  editQuestion(group: TargetGroup, id: string, value: unknown, source?: string): void {
    const patch = fromSource(source, () => record(value, "question"));
    const merged = { ...this.question(group, id), ...patch };
    if (patch.minConcernProbability === null) delete merged.minConcernProbability;
    this.replaceQuestion(group, id, merged, source);
  }

  replaceQuestion(group: TargetGroup, id: string, value: unknown, source?: string): void {
    this.question(group, id);
    const question = fromSource(source, () => parseQuestion(value));
    const questions = this.config.questions;
    questions[group] = questions[group].map((entry) => (entry.id === id ? question : entry));
    this.save({ ...this.document, questions });
  }

  removeQuestion(group: TargetGroup, id: string): void {
    this.question(group, id);
    const questions = this.config.questions;
    questions[group] = questions[group].filter((entry) => entry.id !== id);
    this.save({ ...this.document, questions });
  }

  set(key: Setting, value: unknown): void {
    this.save({ ...this.document, [key]: value });
  }

  private validate(document: Record<string, unknown>): void {
    let config: ArgusConfig;
    try {
      config = parseConfig(document);
    } catch (cause) {
      throw new Exit("Invalid configuration change", CHANGE_HINT, FAILURE_EXIT_CODE, { cause });
    }
    const root = resolve(dirname(this.path), config.root);
    let directory: boolean;
    try {
      directory = statSync(root).isDirectory();
    } catch (cause) {
      throw new Exit(`Project root must be an existing directory: ${root}`, ROOT_HINT, FAILURE_EXIT_CODE, { cause });
    }
    if (!directory) throw new Exit(`Project root must be an existing directory: ${root}`, ROOT_HINT);
  }

  private save(document: Record<string, unknown>): void {
    this.validate(document);
    if (readFileSync(this.path, "utf8") !== this.source)
      throw new Exit("Configuration changed while editing", "Run the command again to load the latest configuration");
    const savePath = realpathSync(this.path);
    const source = `${JSON.stringify(document, null, JSON_INDENT)}\n`;
    try {
      writeFileAtomically(savePath, source, { mode: statSync(savePath).mode });
    } catch (cause) {
      throw new Exit(
        `Cannot save configuration: ${this.path}`,
        "Check file and directory permissions",
        FAILURE_EXIT_CODE,
        { cause },
      );
    }
    this.document = document;
    this.source = source;
  }
}

function fromSource<T>(source: string | undefined, parse: () => T): T {
  return source === undefined ? parse() : labelled(source, parse);
}
