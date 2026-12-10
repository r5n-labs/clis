import { confirm, Exit, FAILURE_EXIT_CODE, select } from "@r5n/cli-core";
import type { ArgusConfig } from "../../config/types";
import { positiveInteger, runReportLimit, SETTINGS, type Setting, setting } from "../../config/validation";
import { promptList, promptNumber, promptText } from "./prompt-values";

export function settingName(value: string): Setting {
  const setting = SETTINGS.find((key) => key === value);
  if (!setting) throw new Exit(`Unknown setting: ${value}`, `Choose ${SETTINGS.join(", ")}`);
  return setting;
}

export function parseSettingValue(key: Setting, value: string): unknown {
  switch (key) {
    case "include":
    case "exclude":
      return globList(key, value);
    case "maxQuestions":
    case "maxRequestBytes":
      return setting(key, () => positiveInteger(Number(value)));
    case "keepRunReports":
      return runReportLimit(Number(value));
    case "keepRequestPayloads":
      return booleanSetting(key, value);
    case "root":
    case "model":
      return value;
  }
}

function globList(key: Setting, value: string): unknown {
  try {
    return JSON.parse(value);
  } catch (cause) {
    throw new Exit(
      `${key} must be a JSON array of glob patterns`,
      `Example: argus config set ${key} '["src/**"]'`,
      FAILURE_EXIT_CODE,
      { cause },
    );
  }
}

function booleanSetting(key: Setting, value: string): boolean {
  if (value === "true" || value === "false") return value === "true";
  throw new Exit(`${key} must be true or false`, `Example: argus config set ${key} true`);
}

export async function promptSetting(config: ArgusConfig): Promise<{ key: Setting; value: unknown }> {
  const field = await select({ message: "Setting", options: SETTINGS.map((value) => ({ label: value, value })) });
  switch (field) {
    case "root":
      return { key: field, value: await promptText("Project root (relative to the config file)", config.root) };
    case "model":
      return { key: field, value: await promptText("Review model (jev-1.13.0, clef or clef-flash)", config.model) };
    case "include":
    case "exclude":
      return { key: field, value: await promptList(`${field} file patterns`, config[field]) };
    case "maxQuestions":
    case "maxRequestBytes":
      return { key: field, value: await promptNumber(field, config[field], positiveInteger) };
    case "keepRunReports":
      return { key: field, value: await promptNumber(field, config[field], runReportLimit) };
    case "keepRequestPayloads":
      return {
        key: field,
        value: await confirm({
          message: "Keep raw request payloads after answers are saved?",
          initialValue: config[field],
        }),
      };
  }
}
