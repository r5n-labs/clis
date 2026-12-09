import { Exit } from "@r5n/cli-core";
import type { ArgusConfig } from "../config/types";
import { parseConfig, parseQuestion } from "../config/validation";
import { CONFIG_VERSION } from "../constants";
import type { Question, TargetGroup } from "../domain/question";
import { PRESETS, type PresetName } from "./catalog";

export { PRESETS, type PresetName } from "./catalog";

const REPLACED_PRESETS = ["comments", "tests"];
const FOCUSED_PRESETS = "comment-contradictions, contract-explanations, test-meaningfulness and test-promises";

function isPresetName(name: string): name is PresetName {
  return Object.hasOwn(PRESETS, name);
}

function unknownPreset(name: string): Exit {
  const hint = REPLACED_PRESETS.includes(name)
    ? `The broad comments and tests presets were replaced by ${FOCUSED_PRESETS}`
    : `Choose ${Object.keys(PRESETS).join(", ")} or all`;
  return new Exit(`Unknown preset: ${name}`, hint);
}

export function presetQuestions(names: readonly string[]): { group: TargetGroup; question: Question }[] {
  const expanded = names.flatMap((name) => (name === "all" ? Object.keys(PRESETS) : [name]));
  return expanded.map((name) => {
    if (!isPresetName(name)) throw unknownPreset(name);
    const preset = PRESETS[name];
    return { group: preset.group, question: parseQuestion(preset.question) };
  });
}

export function defaultConfig(root: string, preset: "naming" | "all"): ArgusConfig {
  const questions: Partial<Record<TargetGroup, Question[]>> = {};
  for (const { group, question } of presetQuestions([preset])) {
    questions[group] ??= [];
    questions[group].push(question);
  }
  return parseConfig({ version: CONFIG_VERSION, root, questions });
}
