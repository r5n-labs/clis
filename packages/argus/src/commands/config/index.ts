import { canPrompt, Exit, log, positionals, select } from "@r5n/cli-core";
import type { ArgusConfig } from "../../config/types";
import { JSON_INDENT } from "../../constants";
import { defineCommand } from "../../define-command";
import type { ConfigActions } from "./ConfigActions";
import { preset } from "./preset";
import { question } from "./question";
import { configActions, configArgs } from "./shared";

const MENU_ACTIONS = [
  { label: "Show configuration", value: "show" },
  { label: "Add presets", value: "preset" },
  { label: "Add question", value: "add" },
  { label: "Edit question", value: "edit" },
  { label: "Remove question", value: "remove" },
  { label: "Edit settings", value: "set" },
  { label: "Done", value: "done" },
] as const;
type MenuAction = Exclude<(typeof MENU_ACTIONS)[number]["value"], "done">;

function formatConfig(config: ArgusConfig): string {
  return JSON.stringify(config, null, JSON_INDENT);
}

const configSet = defineCommand({
  name: "set",
  description: "Save one project setting",
  args: configArgs,
  positionals: positionals({
    key: {
      required: true,
      description:
        "root, model, include, exclude, maxQuestions, maxRequestBytes, keepRunReports or keepRequestPayloads",
    },
    value: { required: true, description: "New value; include and exclude take a quoted JSON array" },
  }),
  examples: ["argus config set maxQuestions 16", `argus config set include '["src/**"]'`],
  run: async (ctx) => {
    configActions(ctx.args, false).setValue(ctx.positionals.key, ctx.positionals.value);
  },
});

async function perform(actions: ConfigActions, action: MenuAction): Promise<void> {
  switch (action) {
    case "show":
      console.log(formatConfig(actions.config()));
      return;
    case "preset":
      return actions.addPresets();
    case "add":
      return actions.addQuestion();
    case "edit":
      return actions.editQuestion();
    case "remove":
      return actions.removeQuestion();
    case "set":
      return actions.promptSetting();
  }
}

export const config = defineCommand({
  name: "config",
  description: "Print the effective configuration, or edit it from a menu in a terminal",
  tier: "advanced",
  args: configArgs,
  subcommands: [preset, question, configSet],
  json: true,
  prompts: true,
  examples: ["argus config", "argus config --json", "argus config set maxQuestions 16"],
  run: async (ctx) => {
    const interactive = canPrompt(ctx);
    const actions = configActions(ctx.args, interactive);
    if (!interactive) {
      ctx.output.result(actions.config(), formatConfig);
      return;
    }
    while (true) {
      const action = await select({ message: "Argus configuration", options: [...MENU_ACTIONS] });
      if (action === "done") return;
      try {
        await perform(configActions(ctx.args, interactive), action);
      } catch (error) {
        if (!(error instanceof Exit)) throw error;
        log.warn(error.message);
        if (error.hint) log.info(error.hint);
      }
    }
  },
});
