import { Exit, log, positionals, select } from "@r5n/cli-core";
import { JSON_INDENT } from "../../constants";
import { defineCommand } from "../../define-command";
import type { ConfigActions } from "./ConfigActions";
import { preset } from "./preset";
import { requireTerminal } from "./prompt-values";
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

const configShow = defineCommand({
  name: "show",
  description: "Print the effective configuration as JSON",
  args: configArgs,
  json: true,
  run: async (ctx) => {
    ctx.output.result(configActions(ctx.args).config(), (config) => JSON.stringify(config, null, JSON_INDENT));
  },
});

const configSet = defineCommand({
  name: "set",
  description: "Edit a project setting",
  args: configArgs,
  positionals: positionals({
    key: {
      description:
        "root, model, include, exclude, maxQuestions, maxRequestBytes, keepRunReports or keepRequestPayloads",
    },
    value: { description: "New value; include/exclude take a quoted JSON array" },
  }),
  prompts: true,
  examples: ["argus config set maxQuestions 16", `argus config set include '["src/**"]'`],
  run: async (ctx) => {
    await configActions(ctx.args).set(ctx.positionals.key, ctx.positionals.value);
  },
});

async function perform(actions: ConfigActions, action: MenuAction): Promise<void> {
  switch (action) {
    case "show":
      console.log(JSON.stringify(actions.config(), null, JSON_INDENT));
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
      return actions.set();
  }
}

export const config = defineCommand({
  name: "config",
  description: "Manage project settings, presets and questions",
  args: configArgs,
  subcommands: [configShow, preset, question, configSet],
  prompts: true,
  run: async (ctx) => {
    configActions(ctx.args);
    requireTerminal();
    while (true) {
      const action = await select({ message: "Argus configuration", options: [...MENU_ACTIONS] });
      if (action === "done") return;
      try {
        await perform(configActions(ctx.args), action);
      } catch (error) {
        if (!(error instanceof Exit)) throw error;
        log.warn(error.message);
        if (error.hint) log.info(error.hint);
      }
    }
  },
});
